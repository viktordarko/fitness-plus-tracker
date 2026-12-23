/**
 * Decides what a sync will do, without touching the database. Each parsed row takes the first match: its source key,
 * then a synced row whose key vanished (re-keyed, to keep user history), then a manual row (adopted), else an insert.
 * The middle two match by apple_id, then natural key. Synced rows that nothing matched are soft-deleted.
 */

import { createHash } from "node:crypto";
import { checkGuard } from "./guard";
import { changedFields, conflictingOverrides, mergeWorkout } from "./merge";
import { stableStringify } from "./normalize";
import { naturalKey, sourceKeyString } from "./parse";
import type { Overrides, ParsedWorkout, WorkoutFields } from "./types";

export interface ExistingWorkout {
  id: string;
  source: "seatable" | "manual" | "apple";
  source_base: string | null;
  source_table: string | null;
  source_row_id: string | null;
  synced_hash: string | null;
  synced: Partial<WorkoutFields> | null;
  overrides: Overrides;
  source_missing_at: string | null;
  apple_id: string | null;
  /** Effective natural-key columns, for manual rows, which have no `synced`. */
  modality_slug: string;
  person_slug: string | null;
  episode: number | null;
  release_date: string | null;
  release_kind: "weekly" | "program";
}

export type PlannedKind = "insert" | "update" | "rekey" | "adopt";

export interface PlannedWrite {
  kind: PlannedKind;
  id: string;
  parsed: ParsedWorkout;
  hash: string;
  expectedOverrides: Overrides;
  restore: boolean;
  previousKey?: string;
  changed: string[];
}

export interface OverrideConflict {
  id: string;
  title: string;
  key: string;
  previous: unknown;
  next: unknown;
  override: unknown;
}

export interface GuardResult {
  tripped: boolean;
  reasons: string[];
}

/** Another live row holds this row's effective apple_id, so it stays without one and isn't written. */
export interface AppleIdConflict {
  id: string;
  key: string;
  title: string;
  appleId: string;
  owner: string;
}

export interface SyncPlan {
  writes: PlannedWrite[];
  /** By source key, for every parsed row, unchanged ones included. */
  idByKey: Map<string, string>;
  unchanged: number;
  softDeletes: Array<{ id: string; key: string; title: string | null }>;
  overrideConflicts: OverrideConflict[];
  appleIdConflicts: AppleIdConflict[];
  guard: GuardResult;
  counts: {
    parsed: number;
    inserts: number;
    updates: number;
    rekeys: number;
    adoptions: number;
    restores: number;
    unchanged: number;
    softDeletes: number;
    overrideConflicts: number;
  };
}

export interface PlanOptions {
  /** Only existing rows of these bases can be soft-deleted. */
  bases: Array<"weekly" | "programs">;
  tables: Array<{ base: "weekly" | "programs"; id: string; name: string; parsed: number; fields: string[] }>;
  newId: () => string;
  /** The guard allows whichever is larger: `absolute`, or `fraction` of the live rows. */
  maxSoftDeletes?: { absolute: number; fraction: number };
}

export function hashFields(fields: WorkoutFields): string {
  return createHash("sha256").update(stableStringify(fields)).digest("hex");
}

function existingNaturalKey(e: ExistingWorkout): string | null {
  const s = e.synced;
  const fields = {
    modality_slug: s?.modality_slug ?? e.modality_slug,
    person_slug: s && "person_slug" in s ? (s.person_slug ?? null) : e.person_slug,
    episode: s && "episode" in s ? (s.episode ?? null) : e.episode,
    release_date: s && "release_date" in s ? (s.release_date ?? null) : e.release_date,
    release_kind: s?.release_kind ?? e.release_kind,
  };
  return naturalKey(fields, e.source_base && e.source_table ? { base: e.source_base, table: e.source_table } : null);
}

function existingKey(e: ExistingWorkout): string | null {
  if (!e.source_base || !e.source_table || !e.source_row_id) return null;
  return sourceKeyString({ base: e.source_base, table: e.source_table, rowId: e.source_row_id });
}

class CandidateIndex {
  private byApple = new Map<string, ExistingWorkout[]>();
  private byNatural = new Map<string, ExistingWorkout[]>();
  private used = new Set<string>();

  add(e: ExistingWorkout) {
    if (e.apple_id) push(this.byApple, e.apple_id, e);
    const nk = existingNaturalKey(e);
    if (nk) push(this.byNatural, nk, e);
  }

  take(appleId: string | null, nk: string | null): ExistingWorkout | null {
    const pick = (list: ExistingWorkout[] | undefined) => list?.find((e) => !this.used.has(e.id)) ?? null;
    const hit = (appleId ? pick(this.byApple.get(appleId)) : null) ?? (nk ? pick(this.byNatural.get(nk)) : null);
    if (hit) this.used.add(hit.id);
    return hit;
  }
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function planSync(parsed: ParsedWorkout[], existing: ExistingWorkout[], options: PlanOptions): SyncPlan {
  const bases = new Set(options.bases);
  const byKey = new Map<string, ExistingWorkout>();
  for (const e of existing) {
    const key = existingKey(e);
    if (key) byKey.set(key, e);
  }
  const parsedKeys = new Set(parsed.map((p) => sourceKeyString(p.key)));

  const orphans = new CandidateIndex();
  const manual = new CandidateIndex();
  for (const e of existing) {
    const key = existingKey(e);
    if (e.source === "seatable" && key && bases.has(e.source_base as "weekly" | "programs") && !parsedKeys.has(key)) {
      orphans.add(e);
    } else if (e.source === "manual") {
      manual.add(e);
    }
  }

  const writes: PlannedWrite[] = [];
  const overrideConflicts: OverrideConflict[] = [];
  const matched = new Set<string>();
  const idByKey = new Map<string, string>();
  // Unchanged rows whose stored apple_id isn't the effective one: an id lost to a conflict is claimed again once free.
  const appleRepairs: Array<{ current: ExistingWorkout; parsed: ParsedWorkout; hash: string; appleId: string | null }> =
    [];
  let unchanged = 0;

  for (const p of parsed) {
    const key = sourceKeyString(p.key);
    const hash = hashFields(p.fields);
    const current = byKey.get(key);
    if (current) {
      matched.add(current.id);
      idByKey.set(key, current.id);
      const restore = current.source_missing_at !== null;
      if (current.synced_hash === hash && !restore) {
        const appleId = mergeWorkout(p.fields, current.overrides).apple_id ?? null;
        if ((current.apple_id ?? null) !== appleId) appleRepairs.push({ current, parsed: p, hash, appleId });
        else unchanged += 1;
        continue;
      }
      const previous = (current.synced ?? null) as WorkoutFields | null;
      for (const c of conflictingOverrides(previous, p.fields, current.overrides)) {
        overrideConflicts.push({ id: current.id, title: p.fields.title, ...c });
      }
      writes.push({
        kind: "update",
        id: current.id,
        parsed: p,
        hash,
        expectedOverrides: current.overrides ?? {},
        restore,
        changed: changedFields(previous, p.fields),
      });
      continue;
    }

    const nk = naturalKey(p.fields, p.key);
    const orphan = orphans.take(p.fields.apple_id, nk);
    if (orphan) {
      matched.add(orphan.id);
      idByKey.set(key, orphan.id);
      const previous = (orphan.synced ?? null) as WorkoutFields | null;
      for (const c of conflictingOverrides(previous, p.fields, orphan.overrides)) {
        overrideConflicts.push({ id: orphan.id, title: p.fields.title, ...c });
      }
      writes.push({
        kind: "rekey",
        id: orphan.id,
        parsed: p,
        hash,
        expectedOverrides: orphan.overrides ?? {},
        restore: orphan.source_missing_at !== null,
        previousKey: existingKey(orphan) ?? undefined,
        changed: changedFields(previous, p.fields),
      });
      continue;
    }

    const adoptee = manual.take(p.fields.apple_id, nk);
    if (adoptee) {
      matched.add(adoptee.id);
      idByKey.set(key, adoptee.id);
      writes.push({
        kind: "adopt",
        id: adoptee.id,
        parsed: p,
        hash,
        expectedOverrides: adoptee.overrides ?? {},
        restore: false,
        changed: [],
      });
      continue;
    }

    const id = options.newId();
    idByKey.set(key, id);
    writes.push({ kind: "insert", id, parsed: p, hash, expectedOverrides: {}, restore: false, changed: [] });
  }

  const softDeletes: SyncPlan["softDeletes"] = [];
  for (const e of existing) {
    if (e.source !== "seatable" || matched.has(e.id) || e.source_missing_at !== null) continue;
    if (!bases.has(e.source_base as "weekly" | "programs")) continue;
    const key = existingKey(e);
    if (key && !parsedKeys.has(key)) {
      softDeletes.push({ id: e.id, key, title: e.synced?.title ?? null });
    }
  }

  const appleIdConflicts = planAppleRepairs(appleRepairs, existing, writes, softDeletes);
  unchanged += appleIdConflicts.length;

  const guard = checkGuard(existing, writes, softDeletes, options);

  const counts = {
    parsed: parsed.length,
    inserts: writes.filter((w) => w.kind === "insert").length,
    updates: writes.filter((w) => w.kind === "update" && !w.restore).length,
    rekeys: writes.filter((w) => w.kind === "rekey").length,
    adoptions: writes.filter((w) => w.kind === "adopt").length,
    restores: writes.filter((w) => w.restore).length,
    unchanged,
    softDeletes: softDeletes.length,
    overrideConflicts: overrideConflicts.length,
  };

  return { writes, idByKey, unchanged, softDeletes, overrideConflicts, appleIdConflicts, guard, counts };
}

/**
 * Schedules an update for each repair. When another live row keeps the id and this row has none stored, the write would
 * change nothing, so it is reported as a conflict instead. `keeps` follows the ownership rules of resolveAppleIds
 * (./apply): change both.
 */
function planAppleRepairs(
  repairs: Array<{ current: ExistingWorkout; parsed: ParsedWorkout; hash: string; appleId: string | null }>,
  existing: ExistingWorkout[],
  writes: PlannedWrite[],
  softDeletes: SyncPlan["softDeletes"],
): AppleIdConflict[] {
  const planned = new Map(
    writes.map((w) => [w.id, mergeWorkout(w.parsed.fields, w.expectedOverrides).apple_id ?? null]),
  );
  // Repairs of rows that hold an id now always run, so they count as written.
  for (const r of repairs) if (r.current.apple_id) planned.set(r.current.id, r.appleId);
  const softDeleting = new Set(softDeletes.map((s) => s.id));
  const holderOf = new Map<string, ExistingWorkout>();
  for (const e of existing) if (e.apple_id) holderOf.set(e.apple_id, e);

  const conflicts: AppleIdConflict[] = [];
  for (const r of repairs) {
    const holder = r.appleId ? holderOf.get(r.appleId) : undefined;
    const keeps =
      holder !== undefined &&
      holder.id !== r.current.id &&
      holder.source_missing_at === null &&
      !softDeleting.has(holder.id) &&
      (!planned.has(holder.id) || planned.get(holder.id) === r.appleId);
    if (keeps && !r.current.apple_id) {
      conflicts.push({
        id: r.current.id,
        key: sourceKeyString(r.parsed.key),
        title: r.parsed.fields.title,
        appleId: r.appleId!,
        owner: holder.id,
      });
      continue;
    }
    writes.push({
      kind: "update",
      id: r.current.id,
      parsed: r.parsed,
      hash: r.hash,
      expectedOverrides: r.current.overrides ?? {},
      restore: false,
      changed: ["apple_id"],
    });
  }
  return conflicts;
}
