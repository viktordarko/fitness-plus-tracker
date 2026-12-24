/** One catalog sync, for the admin route, the weekly cron and the CLI. Callers handle auth and cache revalidation. */

import { randomUUID } from "node:crypto";
import type { Json } from "../database.types";
import { dbError } from "../db-error";
import {
  applyPlan,
  describeRejected,
  ensureReferenceData,
  loadAliases,
  loadExisting,
  type ApplyResult,
  type Db,
} from "./apply";
import type { SourceBase } from "./config";
import { createTagResolver, parseProgramsBase, parseWeeklyBase } from "./parse";
import { planSync, type PlannedKind, type SyncPlan } from "./plan";
import { readDtable, type SourceFetcher, type SourceInfo } from "./source";
import type { ParseResult, ParseWarning } from "./types";

export type SyncTrigger = "manual" | "cron" | "cli";
export type SyncMode = "preview" | "apply";

export interface RunOptions {
  trigger: SyncTrigger;
  mode: SyncMode;
  /** Apply even when the guard trips. Ignored for the cron. */
  force?: boolean;
  startedBy?: string | null;
  bases?: SourceBase[];
}

export interface RunResult {
  runId: number;
  status: "previewed" | "succeeded" | "needs_review" | "failed";
  counts: SyncPlan["counts"] & Partial<Omit<ApplyResult, "problems" | "rejected">>;
  guard: SyncPlan["guard"];
  warnings: WarningSummary;
  diffSample: DiffSample;
  error?: string;
}

export class SyncLockedError extends Error {
  constructor() {
    super("Another sync is already running.");
    this.name = "SyncLockedError";
  }
}

/** A run still marked running after this is assumed dead (function timeout, crash). */
const STALE_LOCK_MS = 15 * 60 * 1000;
const MAX_WARNING_ITEMS = 200;
const MAX_SAMPLE = 50;

/** Kept outside execute(), so a run that fails still saves what it worked out. */
interface Report {
  sourceInfo?: SourceInfo[];
  counts?: RunResult["counts"];
  guard?: SyncPlan["guard"];
  warnings?: WarningSummary;
  diffSample?: DiffSample;
}

type Outcome = Pick<RunResult, "status" | "error">;

export async function runSync(db: Db, fetcher: SourceFetcher, options: RunOptions): Promise<RunResult> {
  const runId = await acquireLock(db, options);
  const report: Report = {};
  let outcome: Outcome;
  try {
    outcome = await execute(db, fetcher, runId, options, report);
  } catch (error) {
    console.error("Sync failed", error);
    outcome = { status: "failed", error: errorMessage(error) };
  }
  try {
    await finish(db, runId, outcome, report);
  } catch (error) {
    console.error("Sync run not saved", error);
    // Retry without the details, in case they can't be stored: a run left running blocks the next one.
    outcome = { status: "failed", error: [outcome.error, errorMessage(error)].filter(Boolean).join(" ") };
    await finish(db, runId, outcome, {}).catch((retryError) => console.error("Sync run left running", retryError));
  }
  return {
    runId,
    ...outcome,
    counts: report.counts ?? emptyCounts(),
    guard: report.guard ?? { tripped: false, reasons: [] },
    warnings: report.warnings ?? { total: 0, byCode: {}, items: [] },
    diffSample: report.diffSample ?? { writes: [], softDeletes: [], overrideConflicts: [] },
  };
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function acquireLock(db: Db, options: RunOptions): Promise<number> {
  const staleBefore = new Date(Date.now() - STALE_LOCK_MS).toISOString();
  await db
    .from("sync_runs")
    .update({
      status: "failed",
      error: "Abandoned: still running after 15 minutes.",
      finished_at: new Date().toISOString(),
    })
    .eq("status", "running")
    .lt("started_at", staleBefore);

  const { data, error } = await db
    .from("sync_runs")
    .insert({
      trigger: options.trigger,
      mode: options.mode,
      forced: options.force ?? false,
      started_by: options.startedBy ?? null,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") throw new SyncLockedError();
    throw dbError(error, "start sync run");
  }
  return data.id;
}

async function finish(db: Db, runId: number, outcome: Outcome, report: Report) {
  const json = (value: unknown) => (value ?? null) as Json;
  const { error } = await db
    .from("sync_runs")
    .update({
      status: outcome.status,
      counts: json(report.counts),
      diff_sample: json(report.diffSample),
      warnings: json(report.warnings),
      source_info: json(report.sourceInfo),
      guard: json(report.guard),
      error: outcome.error?.slice(0, 4000) ?? null,
      finished_at: new Date().toISOString(),
    })
    .eq("id", runId);
  if (error) throw dbError(error, "finish sync run");
}

async function execute(
  db: Db,
  fetcher: SourceFetcher,
  runId: number,
  options: RunOptions,
  report: Report,
): Promise<Outcome> {
  const bases = options.bases ?? ["weekly", "programs"];
  const resolver = createTagResolver(await loadAliases(db));

  const parsed: ParseResult[] = [];
  const sourceInfo: SourceInfo[] = [];
  report.sourceInfo = sourceInfo;
  const warnings: ParseWarning[] = [];
  const warn = (more: ParseWarning[]) => {
    for (const w of more) warnings.push(w); // a broken export can give more than push(...more) accepts
    report.warnings = summarizeWarnings(warnings);
  };
  for (const base of bases) {
    const { bytes, info } = await fetcher.fetchBase(base);
    sourceInfo.push(info);
    const content = readDtable(bytes);
    const result = base === "weekly" ? parseWeeklyBase(content, resolver) : parseProgramsBase(content, resolver);
    parsed.push(result);
    warn(result.warnings);
  }

  const workouts = parsed.flatMap((p) => p.workouts);
  const existing = await loadExisting(db);
  const plan = planSync(workouts, existing, {
    bases,
    tables: parsed.flatMap((p) => p.tables.map((t) => ({ base: p.base, ...t }))),
    newId: randomUUID,
  });
  report.counts = plan.counts;
  report.guard = plan.guard;
  report.diffSample = buildDiffSample(plan);
  // Recurs every run until the other row lets go of the id or an admin overrides one.
  warn(
    plan.appleIdConflicts.map((c) => keyWarning(c.key, `apple_id ${c.appleId} already belongs to workout ${c.owner}`)),
  );

  if (options.mode === "preview") return { status: "previewed" };
  if (plan.guard.tripped && !(options.force && options.trigger !== "cron")) return { status: "needs_review" };

  const maps = await ensureReferenceData(db, {
    people: parsed.flatMap((p) => p.people),
    tags: parsed.flatMap((p) => p.tags),
  });
  const programsResult = parsed.find((p) => p.base === "programs");
  const { problems, rejected, ...appliedCounts } = await applyPlan(db, runId, plan, {
    existing,
    maps,
    programs: programsResult ? programsResult.programs : null,
  });
  report.counts = { ...plan.counts, ...appliedCounts };
  warn(problems.map((p) => keyWarning(p.key, p.problem)));

  return rejected.length > 0 ? { status: "failed", error: describeRejected(rejected) } : { status: "succeeded" };
}

function keyWarning(key: string, message: string): ParseWarning {
  const [, table = "", rowId] = key.split("|");
  return { code: "invalid_value", table, rowId, message };
}

export interface WarningSummary {
  total: number;
  byCode: Record<string, number>;
  items: ParseWarning[];
}

function summarizeWarnings(warnings: ParseWarning[]): WarningSummary {
  const byCode: Record<string, number> = {};
  for (const w of warnings) byCode[w.code] = (byCode[w.code] ?? 0) + 1;
  // Unknown structure first: it needs a config change.
  const order = [
    "unknown_table",
    "unknown_column",
    "skipped_table_has_rows",
    "invalid_value",
    "duplicate_natural_key",
    "skipped_row",
  ];
  const items = [...warnings].sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code)).slice(0, MAX_WARNING_ITEMS);
  return { total: warnings.length, byCode, items };
}

export interface DiffSample {
  writes: Array<{
    kind: string;
    id: string;
    key: string;
    title: string;
    restore: boolean;
    changed: string[];
    previousKey?: string;
  }>;
  softDeletes: SyncPlan["softDeletes"];
  overrideConflicts: SyncPlan["overrideConflicts"];
}

function buildDiffSample(plan: SyncPlan): DiffSample {
  const priority: Record<PlannedKind, number> = { rekey: 0, adopt: 1, update: 2, insert: 3 };
  const writes = [...plan.writes]
    .sort((a, b) => Number(b.restore) - Number(a.restore) || priority[a.kind] - priority[b.kind])
    .slice(0, MAX_SAMPLE)
    .map((w) => ({
      kind: w.kind,
      id: w.id,
      key: `${w.parsed.key.base}|${w.parsed.key.table}|${w.parsed.key.rowId}`,
      title: w.parsed.fields.title,
      restore: w.restore,
      changed: w.changed,
      previousKey: w.previousKey,
    }));
  return {
    writes,
    softDeletes: plan.softDeletes.slice(0, MAX_SAMPLE),
    overrideConflicts: plan.overrideConflicts.slice(0, MAX_SAMPLE),
  };
}

function emptyCounts(): SyncPlan["counts"] {
  return {
    parsed: 0,
    inserts: 0,
    updates: 0,
    rekeys: 0,
    adoptions: 0,
    restores: 0,
    unchanged: 0,
    softDeletes: 0,
    overrideConflicts: 0,
  };
}
