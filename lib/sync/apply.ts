/** Database side of the sync. Needs a service-role client. */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "../database.types";
import { dbError } from "../db-error";
import { PEOPLE_DEFAULTS, WEEKLY_TABLES } from "./config";
import { mergeWorkout } from "./merge";
import type { AliasRow } from "./parse";
import type { ExistingWorkout, PlannedWrite, SyncPlan } from "./plan";
import { tagKey, toColumns, type RefMaps, type WorkoutColumns } from "./rows";
import type { Overrides, ParsedProgram, PersonRef, TagLabel, WorkoutFields } from "./types";

export type Db = SupabaseClient<Database>;

const PAGE = 1000;
export const APPLY_CHUNK = 250;
const ID_CHUNK = 200;
/** Past this many refused rows, the run stops instead of trying thousands one by one. */
export const MAX_REJECTED = 50;
/** SQLSTATE classes one row's values can cause: cardinality, data exception, integrity constraint, size limit. */
const ROW_ERROR = /^(21|22|23|54)/;

function check<T>(result: { data: T; error: { message: string } | null }, what: string): T {
  if (result.error) throw dbError(result.error, what);
  return result.data;
}

async function paged<T>(
  what: string,
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = check(await page(from, from + PAGE - 1), what) ?? [];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

export async function loadAliases(db: Db): Promise<AliasRow[]> {
  const rows = await paged("load tag aliases", (from, to) =>
    db
      .from("tag_aliases")
      .select("kind, source_value, tags!inner(slug, label)")
      .order("kind")
      .order("source_value")
      .range(from, to),
  );
  return rows.map((r) => ({ kind: r.kind, source_value: r.source_value, slug: r.tags.slug, label: r.tags.label }));
}

export async function loadExisting(db: Db): Promise<ExistingWorkout[]> {
  const rows = await paged("load workouts", (from, to) =>
    db
      .from("workouts")
      .select(
        "id, source, source_base, source_table, source_row_id, synced_hash, synced, overrides, source_missing_at, apple_id, episode, release_date, release_kind, modalities!inner(slug), people(slug)",
      )
      .order("id")
      .range(from, to),
  );
  return rows.map((r) => {
    const synced = r.synced as Partial<WorkoutFields>;
    return {
      id: r.id,
      source: r.source,
      source_base: r.source_base,
      source_table: r.source_table,
      source_row_id: r.source_row_id,
      synced_hash: r.synced_hash,
      synced: synced && Object.keys(synced).length > 0 ? synced : null,
      overrides: (r.overrides ?? {}) as Overrides,
      source_missing_at: r.source_missing_at,
      apple_id: r.apple_id,
      modality_slug: r.modalities.slug,
      person_slug: r.people?.slug ?? null,
      episode: r.episode,
      release_date: r.release_date,
      release_kind: r.release_kind,
    };
  });
}

/** Inserts the modalities, people and tags the database lacks. Never changes existing ones. */
export async function ensureReferenceData(db: Db, input: { people: PersonRef[]; tags: TagLabel[] }): Promise<RefMaps> {
  const modalityRows = Object.entries(WEEKLY_TABLES).map(([table, m]) => ({
    slug: m.slug,
    name: m.name,
    kind: m.kind,
    healthkit_activity_type: m.healthkitActivityType,
    has_trainer: m.hasTrainer,
    sort: m.sort,
    seatable_table: table,
  }));
  check(
    await db.from("modalities").upsert(modalityRows, { onConflict: "slug", ignoreDuplicates: true }),
    "insert modalities",
  );

  const people = new Map<string, PersonRef>();
  for (const p of input.people) people.set(p.slug, p);
  if (people.size > 0) {
    const rows = [...people.values()].map((p) => ({
      slug: p.slug,
      display_name: p.name,
      role: p.role,
      status: PEOPLE_DEFAULTS[p.name]?.status ?? "active",
    }));
    for (let i = 0; i < rows.length; i += 500) {
      check(
        await db.from("people").upsert(rows.slice(i, i + 500), { onConflict: "slug", ignoreDuplicates: true }),
        "insert people",
      );
    }
  }

  const tags = new Map<string, TagLabel>();
  for (const t of input.tags) tags.set(tagKey(t.kind, t.slug), t);
  const tagRows = [...tags.values()].map((t) => ({ kind: t.kind, slug: t.slug, label: t.label }));
  for (let i = 0; i < tagRows.length; i += 500) {
    check(
      await db.from("tags").upsert(tagRows.slice(i, i + 500), { onConflict: "kind,slug", ignoreDuplicates: true }),
      "insert tags",
    );
  }

  return loadRefMaps(db);
}

export async function loadRefMaps(db: Db): Promise<RefMaps> {
  const [modalities, people, tags] = await Promise.all([
    paged("load modalities", (from, to) => db.from("modalities").select("id, slug, name").order("id").range(from, to)),
    paged("load people", (from, to) => db.from("people").select("id, slug, display_name").order("id").range(from, to)),
    paged("load tags", (from, to) => db.from("tags").select("id, kind, slug, label").order("id").range(from, to)),
  ]);
  return {
    modalities: new Map(modalities.map((m) => [m.slug, { id: m.id, name: m.name }])),
    people: new Map(people.map((p) => [p.slug, { id: p.id, name: p.display_name }])),
    tags: new Map(tags.map((t) => [tagKey(t.kind, t.slug), { id: t.id, label: t.label }])),
  };
}

export interface ApplyResult {
  written: number;
  skippedOverrideChanged: number;
  /** Rows whose apple_id was cleared before the writes (see resolveAppleIds). */
  appleIdsReleased: number;
  softDeleted: number;
  programs: { programs: number; episodes: number; marked_missing: number } | null;
  problems: Array<{ id: string; key: string; problem: string }>;
  rejected: RejectedRow[];
}

export interface RejectedRow {
  table: string;
  rowId: string;
  title: string;
  error: string;
}

interface PendingRow {
  write: PlannedWrite;
  key: string;
  columns: WorkoutColumns;
}

/**
 * Returns the rows whose apple_id must be released before any chunk is written: the column is unique and checked row by
 * row, so an id that moves between rows would fail the chunk. A claim takes the id from a row missing from the source;
 * one that another live row keeps stays there, and the claimer's `columns.apple_id` is set to null.
 */
function resolveAppleIds(
  pending: PendingRow[],
  existing: ExistingWorkout[],
  softDeletes: SyncPlan["softDeletes"],
  problems: ApplyResult["problems"],
): string[] {
  const written = new Set(pending.map((p) => p.write.id));
  const softDeleting = new Set(softDeletes.map((s) => s.id));
  const stored = new Map(existing.map((e) => [e.id, e.apple_id ?? null]));

  const owner = new Map<string, { id: string; releasable: boolean }>();
  for (const e of existing) {
    if (e.apple_id && !written.has(e.id)) {
      owner.set(e.apple_id, { id: e.id, releasable: e.source_missing_at !== null || softDeleting.has(e.id) });
    }
  }
  for (const p of pending) {
    const appleId = p.columns.apple_id;
    if (appleId && appleId === stored.get(p.write.id)) owner.set(appleId, { id: p.write.id, releasable: false });
  }

  const release = new Set<string>();
  for (const p of pending) {
    const appleId = p.columns.apple_id;
    if (!appleId) continue;
    const current = owner.get(appleId);
    if (current?.id === p.write.id) continue;
    if (current && !current.releasable) {
      problems.push({
        id: p.write.id,
        key: p.key,
        problem: `apple_id ${appleId} already belongs to workout ${current.id}`,
      });
      p.columns.apple_id = null;
      continue;
    }
    if (current) release.add(current.id);
    owner.set(appleId, { id: p.write.id, releasable: false });
  }
  for (const p of pending) {
    const was = stored.get(p.write.id) ?? null;
    if (was && was !== p.columns.apple_id) release.add(p.write.id);
  }
  return [...release];
}

/**
 * When a row's values fail the call, writes each half on its own, down to the bad rows. Any order is safe: moved
 * apple_ids were released first. A rejected row keeps its old synced_hash, so the next sync tries it again.
 */
async function writeRows(
  db: Db,
  runId: number,
  rows: Array<Record<string, unknown>>,
  what: string,
  reject: (row: Record<string, unknown>, error: string) => void,
): Promise<{ written: number; skipped: number }> {
  const { data, error } = await db.rpc("sync_apply_workouts", { p_run_id: runId, p_rows: rows as unknown as Json });
  if (!error) {
    const result = data as { written: number; skipped_override_changed: number };
    return { written: result.written, skipped: result.skipped_override_changed };
  }
  if (!ROW_ERROR.test(error.code)) throw dbError(error, what);
  if (rows.length === 1) {
    reject(rows[0]!, error.message);
    return { written: 0, skipped: 0 };
  }
  const half = Math.ceil(rows.length / 2);
  const first = await writeRows(db, runId, rows.slice(0, half), what, reject);
  const second = await writeRows(db, runId, rows.slice(half), what, reject);
  return { written: first.written + second.written, skipped: first.skipped + second.skipped };
}

export function describeRejected(rejected: RejectedRow[]): string {
  const named = rejected.slice(0, 10).map((r) => `${r.table} row ${r.rowId} "${r.title}" (${r.error})`);
  const more = rejected.length > named.length ? `; and ${rejected.length - named.length} more` : "";
  return `${rejected.length} workout${rejected.length === 1 ? "" : "s"} could not be saved: ${named.join("; ")}${more}`;
}

export async function applyPlan(
  db: Db,
  runId: number,
  plan: SyncPlan,
  context: { existing: ExistingWorkout[]; maps: RefMaps; programs: ParsedProgram[] | null; now?: string },
): Promise<ApplyResult> {
  const now = context.now ?? new Date().toISOString();
  const problems: ApplyResult["problems"] = [];

  const unwritable = new Set<string>();
  const pending: PendingRow[] = [];
  for (const w of plan.writes) {
    const effective = mergeWorkout(w.parsed.fields, w.expectedOverrides);
    const key = `${w.parsed.key.base}|${w.parsed.key.table}|${w.parsed.key.rowId}`;
    const { columns, problems: p } = toColumns(effective, context.maps);
    for (const problem of p) problems.push({ id: w.id, key, problem });
    if (!columns) {
      unwritable.add(w.id);
      continue;
    }
    pending.push({ write: w, key, columns });
  }

  const release = resolveAppleIds(pending, context.existing, plan.softDeletes, problems);
  let appleIdsReleased = 0;
  if (release.length > 0) {
    appleIdsReleased =
      check(await db.rpc("sync_release_apple_ids", { p_ids: release }), "release moved apple ids") ?? 0;
  }

  const rows: Array<Record<string, unknown>> = pending.map(({ write: w, columns }) => ({
    id: w.id,
    source: "seatable",
    source_base: w.parsed.key.base,
    source_table: w.parsed.key.table,
    source_row_id: w.parsed.key.rowId,
    ...columns,
    source_raw: w.parsed.raw,
    synced: w.parsed.fields,
    synced_hash: w.hash,
    expected_overrides: w.expectedOverrides,
    source_ctime: w.parsed.sourceCtime,
    source_mtime: w.parsed.sourceMtime,
  }));

  const writeById = new Map(pending.map((p) => [p.write.id, p.write]));
  const rejected: RejectedRow[] = [];
  const reject = (row: Record<string, unknown>, error: string) => {
    const { id, kind, parsed } = writeById.get(row.id as string)!;
    rejected.push({ table: parsed.tableName, rowId: parsed.key.rowId, title: parsed.fields.title, error });
    // A refused new workout doesn't exist, so its program can't list it.
    if (kind === "insert") unwritable.add(id);
    if (rejected.length > MAX_REJECTED) throw new Error(`Stopped early. ${describeRejected(rejected)}`);
  };

  let written = 0;
  let skipped = 0;
  for (let i = 0; i < rows.length; i += APPLY_CHUNK) {
    const chunk = rows.slice(i, i + APPLY_CHUNK);
    const result = await writeRows(db, runId, chunk, `apply workouts ${i + 1}-${i + chunk.length}`, reject);
    written += result.written;
    skipped += result.skipped;
  }

  let softDeleted = 0;
  const ids = plan.softDeletes.map((s) => s.id);
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const data = check(
      await db
        .from("workouts")
        .update({ source_missing_at: now, source_missing_reviewed_at: null, last_sync_run_id: runId })
        .in("id", ids.slice(i, i + ID_CHUNK))
        .is("source_missing_at", null)
        .select("id"),
      "mark missing workouts",
    );
    softDeleted += data?.length ?? 0;
  }

  let programs: ApplyResult["programs"] = null;
  if (context.programs) {
    const payload = context.programs.map((p) => ({
      source_table: p.sourceTable,
      slug: p.slug,
      name: p.name,
      modality_id: context.maps.modalities.get(p.modalitySlug)?.id ?? null,
      synced: { name: p.name, modality_slug: p.modalitySlug },
      episodes: p.episodes.flatMap((e) => {
        const workoutId = plan.idByKey.get(`${e.key.base}|${e.key.table}|${e.key.rowId}`);
        return workoutId && !unwritable.has(workoutId)
          ? [{ workout_id: workoutId, position: e.position, week: e.week, week_theme: e.weekTheme }]
          : [];
      }),
    }));
    programs = check(
      await db.rpc("sync_apply_programs", { p_run_id: runId, p_programs: payload as unknown as Json }),
      "apply programs",
    ) as unknown as ApplyResult["programs"];
  }

  return { written, skippedOverrideChanged: skipped, appleIdsReleased, softDeleted, programs, problems, rejected };
}
