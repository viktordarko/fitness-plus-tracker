/** In-memory stand-in for the sync's Supabase client. */

import { applyPlan, type Db } from "@/lib/sync/apply";
import { jsonEqual } from "@/lib/sync/normalize";
import { hashFields, planSync, type ExistingWorkout, type PlanOptions } from "@/lib/sync/plan";
import type { RefMaps } from "@/lib/sync/rows";
import type { Overrides, ParsedProgram, ParsedWorkout, WorkoutFields } from "@/lib/sync/types";
import { fields, strengthTable } from "./helpers";

export interface FakeRow {
  id: string;
  source_base: string;
  source_table: string;
  source_row_id: string;
  apple_id: string | null;
  synced: WorkoutFields;
  synced_hash: string;
  overrides: Overrides;
  source_missing_at: string | null;
  source_missing_reviewed_at?: string | null;
}

type Row = Record<string, unknown>;
type Result = { data: unknown; error: { code: string; message: string } | null };

const ok = (data: unknown): Result => ({ data, error: null });
const fail = (code: string, message: string): Result => ({ data: null, error: { code, message } });

/** Like Postgres: apple_id is checked row by row, a failed batch rolls back, and only one sync run can be running. */
export class FakeDb {
  rows = new Map<string, FakeRow>();
  tables: Record<string, Row[]> = { sync_runs: [], tag_aliases: [], modalities: [], people: [], tags: [] };
  programs: Array<{ slug: string; episodes: Array<{ workout_id: string; position: number }> }> = [];
  calls: string[] = [];
  releaseDisabled = false;
  failNextApply = false;
  /** Source row ids that break a CHECK constraint. */
  refused = new Set<string>();
  /** A sync_runs column whose updates fail, like a value jsonb can't hold. */
  unstorableRunColumn: string | null = null;
  private counter = 0;

  constructor(rows: FakeRow[] = []) {
    for (const r of rows) this.rows.set(r.id, { ...r });
  }

  get client() {
    return this as unknown as Db;
  }

  get runs() {
    return this.tables.sync_runs!;
  }

  existing(): ExistingWorkout[] {
    return [...this.rows.values()].map((r) => ({
      id: r.id,
      source: "seatable",
      source_base: r.source_base,
      source_table: r.source_table,
      source_row_id: r.source_row_id,
      synced_hash: r.synced_hash,
      synced: r.synced,
      overrides: r.overrides,
      source_missing_at: r.source_missing_at,
      apple_id: r.apple_id,
      modality_slug: r.synced.modality_slug,
      person_slug: r.synced.person_slug,
      episode: r.synced.episode,
      release_date: r.synced.release_date,
      release_kind: r.synced.release_kind,
    }));
  }

  apple(id: string) {
    return this.rows.get(id)?.apple_id;
  }

  plan(source: ParsedWorkout[]) {
    return planSync(source, this.existing(), this.planOptions());
  }

  async sync(source: ParsedWorkout[], programs: ParsedProgram[] | null = null) {
    const existing = this.existing();
    const plan = planSync(source, existing, this.planOptions());
    const result = await applyPlan(this.client, 1, plan, { existing, maps, programs, now: "2026-12-05T00:00:00Z" });
    return { plan, result };
  }

  private planOptions(): PlanOptions {
    return { bases: ["weekly"], tables: [strengthTable()], newId: () => `new-${++this.counter}` };
  }

  async rpc(fn: string, args: Record<string, unknown>): Promise<Result> {
    this.calls.push(fn);
    if (fn === "sync_release_apple_ids") {
      let released = 0;
      for (const id of args.p_ids as string[]) {
        const row = this.rows.get(id);
        if (row?.apple_id && !this.releaseDisabled) {
          row.apple_id = null;
          released += 1;
        }
      }
      return ok(released);
    }
    if (fn === "sync_apply_workouts") return this.applyWorkouts(args.p_rows as Row[]);
    if (fn === "sync_apply_programs") {
      const programs = args.p_programs as FakeDb["programs"];
      const episodes = programs.flatMap((p) => p.episodes);
      if (episodes.some((e) => !this.rows.has(e.workout_id))) {
        return fail("23503", 'violates foreign key constraint "program_episodes_workout_id_fkey"');
      }
      this.programs = programs;
      return ok({ programs: programs.length, episodes: episodes.length, marked_missing: 0 });
    }
    throw new Error(`unexpected rpc ${fn}`);
  }

  private applyWorkouts(rows: Row[]): Result {
    if (this.failNextApply) {
      this.failNextApply = false;
      return fail("57014", "statement timeout");
    }
    const next = new Map([...this.rows].map(([id, r]) => [id, { ...r }]));
    let written = 0;
    let skipped = 0;
    for (const r of rows) {
      const id = r.id as string;
      const previous = next.get(id);
      if (this.refused.has(r.source_row_id as string)) {
        return fail("23514", 'violates check constraint "workouts_duration_min_check"');
      }
      if (previous && !jsonEqual(previous.overrides, r.expected_overrides)) {
        skipped += 1;
        continue;
      }
      const appleId = (r.apple_id as string | null) ?? null;
      if (appleId && [...next.values()].some((o) => o.id !== id && o.apple_id === appleId)) {
        return fail("23505", 'duplicate key value violates unique constraint "workouts_apple_id_key"');
      }
      next.set(id, {
        id,
        source_base: r.source_base as string,
        source_table: r.source_table as string,
        source_row_id: r.source_row_id as string,
        apple_id: appleId,
        synced: r.synced as WorkoutFields,
        synced_hash: r.synced_hash as string,
        overrides: previous?.overrides ?? (r.expected_overrides as Overrides),
        source_missing_at: null,
      });
      written += 1;
    }
    this.rows = next;
    return ok({ written, skipped_override_changed: skipped });
  }

  from(table: string) {
    return new Query(this, table);
  }

  /** Workouts come with the slugs the sync reads through joins. */
  read(table: string): Row[] {
    if (table === "workouts") {
      return this.existing().map((e) => ({
        ...e,
        modalities: { slug: e.modality_slug },
        people: e.person_slug ? { slug: e.person_slug } : null,
      }));
    }
    const rows = this.tables[table];
    if (!rows) throw new Error(`unexpected table ${table}`);
    return rows;
  }

  insert(table: string, values: Row): Result {
    const rows = this.read(table);
    if (table === "sync_runs" && rows.some((r) => r.status === "running")) {
      return fail("23505", 'duplicate key value violates unique constraint "sync_runs_single_running_idx"');
    }
    const row = { id: rows.length + 1, started_at: new Date().toISOString(), ...values };
    rows.push(table === "sync_runs" ? { status: "running", ...row } : row);
    return ok([row]);
  }

  update(table: string, hit: Row[], values: Row): Result {
    if (table === "sync_runs" && this.unstorableRunColumn && values[this.unstorableRunColumn] != null) {
      return fail("22P05", "unsupported Unicode escape sequence");
    }
    if (table === "workouts") this.calls.push("soft-delete");
    for (const r of hit) Object.assign(table === "workouts" ? this.rows.get(r.id as string)! : r, values);
    return ok(hit);
  }
}

/** Like supabase-js, a query runs only when awaited. */
class Query {
  private filters: Array<(r: Row) => boolean> = [];
  private bounds: [number, number] = [0, Infinity];
  private write: ((hit: () => Row[]) => Result) | null = null;

  constructor(
    private readonly db: FakeDb,
    private readonly table: string,
  ) {}

  select() {
    return this;
  }
  order() {
    return this;
  }
  range(from: number, to: number) {
    this.bounds = [from, to];
    return this;
  }
  eq(column: string, value: unknown) {
    return this.where((r) => r[column] === value);
  }
  is(column: string, value: unknown) {
    return this.eq(column, value);
  }
  lt(column: string, value: string) {
    return this.where((r) => (r[column] as string) < value);
  }
  in(column: string, values: unknown[]) {
    return this.where((r) => values.includes(r[column]));
  }
  update(values: Row) {
    this.write = (hit) => this.db.update(this.table, hit(), values);
    return this;
  }
  insert(values: Row) {
    this.write = () => this.db.insert(this.table, values);
    return this;
  }
  /** Always with ignoreDuplicates, as the sync uses it. */
  upsert(rows: Row[], { onConflict }: { onConflict: string }) {
    this.write = () => {
      const columns = onConflict.split(",");
      for (const row of rows) {
        if (!this.db.read(this.table).some((r) => columns.every((c) => r[c] === row[c]))) {
          this.db.insert(this.table, row);
        }
      }
      return ok(null);
    };
    return this;
  }
  async single(): Promise<Result> {
    const { data, error } = await this;
    return { data: (data as Row[] | null)?.[0] ?? null, error };
  }
  // oxlint-disable-next-line unicorn/no-thenable -- the Supabase query builder is a thenable too
  then<T>(resolve: (result: Result) => T, reject?: (reason: unknown) => T) {
    return Promise.resolve()
      .then(() => {
        const hit = () => this.db.read(this.table).filter((r) => this.filters.every((f) => f(r)));
        return this.write ? this.write(hit) : ok(hit().slice(this.bounds[0], this.bounds[1] + 1));
      })
      .then(resolve, reject);
  }

  private where(filter: (r: Row) => boolean) {
    this.filters.push(filter);
    return this;
  }
}

const maps: RefMaps = {
  modalities: new Map([["strength", { id: 1, name: "Strength" }]]),
  people: new Map([["kyle", { id: "p-kyle", name: "Kyle" }]]),
  tags: new Map([["body_focus|full-body", { id: "t-full-body", label: "Full Body" }]]),
};

/** `over.apple_id` sets the stored column, which defaults to the synced value. */
export function row(id: string, f: Partial<WorkoutFields>, over: Partial<FakeRow> = {}): FakeRow {
  const synced = fields(f);
  return {
    id,
    source_base: "weekly",
    source_table: "t_strength",
    source_row_id: id.toLowerCase(),
    apple_id: synced.apple_id,
    synced,
    synced_hash: hashFields(synced),
    overrides: {},
    source_missing_at: null,
    ...over,
  };
}
