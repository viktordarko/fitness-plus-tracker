import { describe, expect, it } from "vitest";
import { hashFields, planSync, type ExistingWorkout, type PlanOptions } from "@/lib/sync/plan";
import type { ParsedWorkout, WorkoutFields } from "@/lib/sync/types";
import { fields, parsed, strengthTable } from "./helpers";

let counter = 0;
const options = (over: Partial<PlanOptions> = {}): PlanOptions => ({
  bases: ["weekly"],
  tables: [strengthTable()],
  newId: () => `new-${++counter}`,
  ...over,
});

function existing(
  id: string,
  rowId: string | null,
  f: Partial<WorkoutFields> = {},
  over: Partial<ExistingWorkout> = {},
): ExistingWorkout {
  const synced = fields(f);
  return {
    id,
    source: "seatable",
    source_base: rowId ? "weekly" : null,
    source_table: rowId ? "t_strength" : null,
    source_row_id: rowId,
    synced_hash: hashFields(synced),
    synced,
    overrides: {},
    source_missing_at: null,
    apple_id: synced.apple_id,
    modality_slug: synced.modality_slug,
    person_slug: synced.person_slug,
    episode: synced.episode,
    release_date: synced.release_date,
    release_kind: synced.release_kind,
    ...over,
  };
}

describe("planSync", () => {
  it("inserts new rows, skips unchanged and updates changed ones", () => {
    const plan = planSync(
      [parsed("r1"), parsed("r2", { description: "Changed" }), parsed("r3", { episode: 102 })],
      [existing("w1", "r1"), existing("w2", "r2", { episode: 101 })],
      options(),
    );
    expect(plan.counts).toMatchObject({ parsed: 3, unchanged: 1, updates: 1, inserts: 1, softDeletes: 0 });
    const update = plan.writes.find((w) => w.kind === "update")!;
    expect(update.id).toBe("w2");
    expect(update.changed).toEqual(["description", "episode"]);
    expect(plan.idByKey.get("weekly|t_strength|r1")).toBe("w1");
    expect(plan.idByKey.get("weekly|t_strength|r3")).toMatch(/^new-/);
  });

  it("soft-deletes rows that vanished and restores them when they return", () => {
    const gone = planSync(
      [parsed("r1")],
      [existing("w1", "r1"), existing("w2", "r2", { episode: 50, release_date: "2025-01-06" })],
      options(),
    );
    expect(gone.softDeletes).toEqual([{ id: "w2", key: "weekly|t_strength|r2", title: "Strength with Kyle" }]);

    const back = planSync(
      [parsed("r2", { episode: 50, release_date: "2025-01-06" })],
      [
        existing(
          "w2",
          "r2",
          { episode: 50, release_date: "2025-01-06" },
          { source_missing_at: "2026-01-01T00:00:00Z" },
        ),
      ],
      options(),
    );
    expect(back.writes).toMatchObject([{ kind: "update", id: "w2", restore: true }]);
    expect(back.counts.restores).toBe(1);
    expect(back.counts.updates).toBe(0);
  });

  it("re-keys a recreated row by natural key instead of inserting a duplicate", () => {
    const plan = planSync([parsed("new-row-id")], [existing("w1", "old-row-id")], options());
    expect(plan.writes).toMatchObject([{ kind: "rekey", id: "w1", previousKey: "weekly|t_strength|old-row-id" }]);
    expect(plan.softDeletes).toEqual([]);
  });

  it("prefers apple_id over the natural key when re-keying", () => {
    const plan = planSync(
      [parsed("new", { apple_id: "555", release_date: "2026-12-01" })],
      [
        existing("w-natural", "a", { release_date: "2026-12-01" }),
        existing("w-apple", "b", { apple_id: "555", episode: 7 }),
      ],
      options(),
    );
    expect(plan.writes.find((w) => w.kind === "rekey")?.id).toBe("w-apple");
  });

  it("adopts a manual row instead of duplicating it, keeping its overrides", () => {
    const manual = existing(
      "m1",
      null,
      {},
      { source: "manual", synced: null, synced_hash: null, overrides: { title: "Mine" } },
    );
    const plan = planSync([parsed("r1")], [manual], options());
    expect(plan.writes).toMatchObject([{ kind: "adopt", id: "m1", expectedOverrides: { title: "Mine" } }]);
  });

  it("adopts an episode added by hand once the source lists its program", () => {
    const episode = { release_kind: "program", episode: 1, release_date: "2025-01-06" } as const;
    const manual = existing("m1", null, episode, {
      source: "manual",
      source_base: "programs",
      source_table: "t_prog",
      synced: null,
      synced_hash: null,
    });
    const listed = (table: string) => ({
      ...parsed("r1", episode),
      key: { base: "programs", table, rowId: "r1" } as const,
    });
    const over = options({ bases: ["programs"], tables: [] });
    expect(planSync([listed("t_prog")], [manual], over).writes).toMatchObject([{ kind: "adopt", id: "m1" }]);
    expect(planSync([listed("t_other")], [manual], over).writes).toMatchObject([{ kind: "insert" }]);
  });

  it("reports overrides whose source value changed", () => {
    const plan = planSync(
      [parsed("r1", { title: "Strength with Kyle!" })],
      [existing("w1", "r1", {}, { overrides: { title: "Edited" } })],
      options(),
    );
    expect(plan.overrideConflicts).toEqual([
      {
        id: "w1",
        title: "Strength with Kyle!",
        key: "title",
        previous: "Strength with Kyle",
        next: "Strength with Kyle!",
        override: "Edited",
      },
    ]);
  });

  it("leaves other bases and manual rows alone", () => {
    const programRow = existing("p1", "r9", {}, { source_base: "programs", source_table: "t_prog" });
    const manual = existing("m1", null, { episode: 999 }, { source: "manual" });
    const plan = planSync([], [programRow, manual], options({ tables: [] }));
    expect(plan.softDeletes).toEqual([]);
  });

  it("trips the guard on mass deletes or a vanished table", () => {
    const many = Array.from({ length: 40 }, (_, i) => existing(`w${i}`, `r${i}`, { episode: i }));
    const massDelete = planSync([], many, options());
    expect(massDelete.guard.tripped).toBe(true);
    expect(massDelete.guard.reasons.join(" ")).toMatch(/40 workouts would be marked missing/);

    const vanished = planSync([parsed("r0", { episode: 0 })], many.slice(0, 1), options({ tables: [] }));
    expect(vanished.guard.reasons).toEqual([
      'Table "Strength" is missing from the export or was renamed: it has 1 synced workouts.',
    ]);

    const emptied = planSync([], many.slice(0, 1), options({ tables: [strengthTable({ parsed: 0 })] }));
    expect(emptied.guard.reasons.join(" ")).toMatch(/now has none/);

    const fine = planSync(
      many.slice(1).map((e) => parsed(e.source_row_id!, { episode: e.episode })),
      many,
      options(),
    );
    expect(fine.guard.tripped).toBe(false);
    expect(fine.counts.softDeletes).toBe(1);
  });

  describe("guard on values and rows that would disappear", () => {
    const rows = (n: number, f: Partial<WorkoutFields> = {}) =>
      Array.from({ length: n }, (_, i) => ({ id: `w${i}`, rowId: `r${i}`, f: { ...f, episode: i } }));
    const inDb = (list: ReturnType<typeof rows>) => list.map((r) => existing(r.id, r.rowId, r.f));
    const inSource = (list: ReturnType<typeof rows>, n: number, change: Partial<WorkoutFields>) =>
      list.map((r, i) => parsed(r.rowId, i < n ? { ...r.f, ...change } : r.f));

    it.each<[string, Partial<WorkoutFields>, Partial<WorkoutFields>, string]>([
      ["trainer", {}, { person_slug: null }, "trainer or guest"],
      ["Apple link", { link_url: "https://fitness.apple.com/x" }, { link_url: null }, "Apple link"],
      ["tags of one kind", {}, { tags: {} }, '"Body focus" tags'],
      ["details", { detail_sections: [{ label: "Moves", body: "Squat" }] }, { detail_sections: [] }, '"Moves" details'],
    ])("trips when a field empties on more than 5%% of a table: %s", (_name, before, after, label) => {
      const list = rows(400, before);
      const at = planSync(inSource(list, 20, after), inDb(list), options());
      expect(at.guard).toEqual({ tripped: false, reasons: [] });
      const over = planSync(inSource(list, 21, after), inDb(list), options());
      expect(over.guard.reasons).toEqual([
        `Table "Strength": 21 of 400 workouts would lose their ${label} (limit 20).`,
      ]);
    });

    it("allows 10 emptied values in a small table", () => {
      const list = rows(30);
      expect(planSync(inSource(list, 10, { duration_min: null }), inDb(list), options()).guard.tripped).toBe(false);
      expect(planSync(inSource(list, 11, { duration_min: null }), inDb(list), options()).guard.tripped).toBe(true);
    });

    it("never trips on changed values, however many", () => {
      const list = rows(400);
      const change = {
        person_slug: "gregg",
        duration_min: 20,
        tags: { body_focus: ["upper-body"] },
        description: "New",
      };
      const plan = planSync(inSource(list, 400, change), inDb(list), options());
      expect(plan.counts.updates).toBe(400);
      expect(plan.guard.tripped).toBe(false);
    });

    it("trips when a column that had data is gone, even in a table under the limit", () => {
      const list = rows(9);
      const table = strengthTable({ fields: strengthTable().fields.filter((f) => f !== "person_slug") });
      const gone = planSync(inSource(list, 9, { person_slug: null }), inDb(list), options({ tables: [table] }));
      expect(gone.guard.reasons).toEqual([
        'Table "Strength": 9 of 9 workouts would lose their trainer or guest, because its column is gone or was renamed.',
      ]);
    });

    it("does not guard columns that were never mapped", () => {
      const list = rows(100, { attrs: { mystery_column: 7 } });
      expect(planSync(inSource(list, 100, { attrs: {} }), inDb(list), options()).guard.tripped).toBe(false);
    });

    it("limits the rows one table can lose, not counting re-keyed ones", () => {
      const list = rows(92);
      const cut = planSync(inSource(list, 0, {}).slice(0, 73), inDb(list), options());
      expect(cut.guard.reasons).toEqual(['Table "Strength": 19 of 92 workouts would be marked missing (limit 18).']);

      const recreated = list.map((r) => parsed(`again-${r.rowId}`, r.f));
      const rekeyed = planSync(recreated, inDb(list), options());
      expect(rekeyed.counts).toMatchObject({ rekeys: 92, softDeletes: 0 });
      expect(rekeyed.guard.tripped).toBe(false);
    });

    it("does not trip on the first run into an empty catalog", () => {
      expect(planSync(inSource(rows(400), 400, { person_slug: null }), [], options()).guard.tripped).toBe(false);
    });
  });

  it("re-keys a recreated program row by (table, episode), like a weekly row", () => {
    const programFields = {
      release_kind: "program" as const,
      release_date: null,
      episode: 3,
      title: "Strength with Kyle • Three Weeks",
    };
    const programRow = (rowId: string, table = "t_prog"): ParsedWorkout => ({
      ...parsed(rowId, programFields),
      key: { base: "programs", table, rowId },
    });
    const old = existing("p-old", "old", programFields, { source_base: "programs", source_table: "t_prog" });
    const programOptions = options({
      bases: ["programs"],
      tables: [
        strengthTable({ base: "programs", id: "t_prog", name: "Three Weeks" }),
        strengthTable({ base: "programs", id: "t_other", name: "Other" }),
      ],
    });

    const plan = planSync([programRow("new")], [old], programOptions);
    expect(plan.writes).toMatchObject([{ kind: "rekey", id: "p-old", previousKey: "programs|t_prog|old" }]);
    expect(plan.idByKey.get("programs|t_prog|new")).toBe("p-old");
    expect(plan.softDeletes).toEqual([]);

    // The same number in another program is another episode.
    const elsewhere = planSync([programRow("new", "t_other")], [old], programOptions);
    expect(elsewhere.writes).toMatchObject([{ kind: "insert" }]);
    expect(elsewhere.softDeletes.map((s) => s.id)).toEqual(["p-old"]);
  });

  it("never matches a program row to a weekly row", () => {
    const weekly = existing("w1", "old", { release_kind: "weekly", episode: 3 });
    const program: ParsedWorkout = {
      ...parsed("new", { release_kind: "program", release_date: null, episode: 3 }),
      key: { base: "programs", table: "t_strength", rowId: "new" },
    };
    const plan = planSync(
      [program],
      [weekly],
      options({
        bases: ["weekly", "programs"],
        tables: [strengthTable({ base: "programs", name: "P" })],
      }),
    );
    expect(plan.writes).toMatchObject([{ kind: "insert" }]);
  });

  describe("stored apple_id that differs from the effective one", () => {
    it("rewrites an unchanged row whose apple_id was lost, once a missing row holds it", () => {
      // rA was deleted in the source but still holds the id; rN was stored without it.
      const missing = existing(
        "rA",
        "ra",
        { apple_id: "1583214354", episode: 41 },
        { source_missing_at: "2026-11-01T00:00:00Z" },
      );
      const claimer = existing("rN", "rn", { apple_id: "1583214354", episode: 42 }, { apple_id: null });
      const plan = planSync([parsed("rn", { apple_id: "1583214354", episode: 42 })], [missing, claimer], options());
      expect(plan.writes).toMatchObject([{ kind: "update", id: "rN", restore: false, changed: ["apple_id"] }]);
      expect(plan.counts).toMatchObject({ updates: 1, unchanged: 0, softDeletes: 0 });
      expect(plan.appleIdConflicts).toEqual([]);
    });

    it("lets an admin override win over the synced apple_id", () => {
      const overridden = existing("w1", "r1", { apple_id: "111" }, { apple_id: null, overrides: { apple_id: "999" } });
      expect(planSync([parsed("r1", { apple_id: "111" })], [overridden], options()).writes).toMatchObject([
        { id: "w1", changed: ["apple_id"] },
      ]);

      // Cleared by the admin: null is the effective value.
      const cleared = existing("w1", "r1", { apple_id: "111" }, { apple_id: null, overrides: { apple_id: null } });
      expect(planSync([parsed("r1", { apple_id: "111" })], [cleared], options()).writes).toEqual([]);

      const stale = existing("w1", "r1", { apple_id: "111" }, { overrides: { apple_id: null } });
      expect(planSync([parsed("r1", { apple_id: "111" })], [stale], options()).writes).toMatchObject([
        { id: "w1", changed: ["apple_id"] },
      ]);
    });

    it("does not rewrite a row whose apple_id is still held by another live row, and reports it", () => {
      const holder = existing("rL", "rl", { apple_id: "555", episode: 1 });
      const claimer = existing("rN", "rn", { apple_id: "555", episode: 2 }, { apple_id: null });
      const plan = planSync(
        [parsed("rl", { apple_id: "555", episode: 1 }), parsed("rn", { apple_id: "555", episode: 2 })],
        [holder, claimer],
        options(),
      );
      expect(plan.writes).toEqual([]);
      expect(plan.counts).toMatchObject({ unchanged: 2, updates: 0 });
      expect(plan.appleIdConflicts).toEqual([
        { id: "rN", key: "weekly|t_strength|rn", title: "Strength with Kyle", appleId: "555", owner: "rL" },
      ]);
    });

    it("rewrites it when the live holder lets go of the id in the same plan", () => {
      const claimer = existing("rN", "rn", { apple_id: "555", episode: 2 }, { apple_id: null });
      const moving = existing("rL", "rl", { apple_id: "555", episode: 1 });
      const moved = planSync(
        [parsed("rl", { apple_id: "777", episode: 1 }), parsed("rn", { apple_id: "555", episode: 2 })],
        [moving, claimer],
        options(),
      );
      expect(moved.writes.map((w) => w.id)).toEqual(["rL", "rN"]);
      expect(moved.appleIdConflicts).toEqual([]);
      const vanished = planSync([parsed("rn", { apple_id: "555", episode: 2 })], [moving, claimer], options());
      expect(vanished.writes.map((w) => w.id)).toEqual(["rN"]);
      expect(vanished.softDeletes.map((s) => s.id)).toEqual(["rL"]);
    });
  });

  it("hashes field values independent of key order", () => {
    const a = fields({ attrs: { a: 1, b: 2 } });
    const b = { ...fields(), attrs: { b: 2, a: 1 } };
    expect(hashFields(a)).toBe(hashFields(b));
  });
});
