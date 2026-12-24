import { describe, expect, it } from "vitest";
import { APPLY_CHUNK, MAX_REJECTED } from "@/lib/sync/apply";
import { hashFields } from "@/lib/sync/plan";
import type { WorkoutFields } from "@/lib/sync/types";
import { FakeDb, row } from "./fake-db";
import { fields, parsed } from "./helpers";

const source = (id: string, f: Partial<WorkoutFields>) => parsed(id.toLowerCase(), f);

describe("applyPlan apple_id moves", () => {
  it("swaps apple_ids between two rows (the batch used to fail with workouts_apple_id_key)", async () => {
    const db = new FakeDb([row("A", { apple_id: "111", episode: 1 }), row("B", { apple_id: "222", episode: 2 })]);
    const { plan, result } = await db.sync([
      source("A", { apple_id: "222", episode: 1 }),
      source("B", { apple_id: "111", episode: 2 }),
    ]);
    expect(plan.counts.updates).toBe(2);
    expect(result).toMatchObject({ written: 2, appleIdsReleased: 2, problems: [] });
    expect([db.apple("A"), db.apple("B")]).toEqual(["222", "111"]);
    expect(db.calls).toEqual(["sync_release_apple_ids", "sync_apply_workouts"]);

    expect(
      db.plan([source("A", { apple_id: "222", episode: 1 }), source("B", { apple_id: "111", episode: 2 })]).writes,
    ).toEqual([]);
  });

  it("can't write the same swap without the release step (the fake enforces uniqueness like Postgres)", async () => {
    const db = new FakeDb([row("A", { apple_id: "111", episode: 1 }), row("B", { apple_id: "222", episode: 2 })]);
    db.releaseDisabled = true;
    const { result } = await db.sync([
      source("A", { apple_id: "222", episode: 1 }),
      source("B", { apple_id: "111", episode: 2 }),
    ]);
    expect(result.written).toBe(0);
    expect(result.rejected.map((r) => r.error).join()).toMatch(/workouts_apple_id_key/);
  });

  it("swaps across batches, whatever the batch order", async () => {
    const db = new FakeDb([row("A", { apple_id: "111", episode: 1 }), row("B", { apple_id: "222", episode: 2 })]);
    const filler = Array.from({ length: APPLY_CHUNK + 10 }, (_, i) => source(`F${i}`, { episode: 1000 + i }));
    const { result } = await db.sync([
      source("B", { apple_id: "111", episode: 2 }),
      ...filler,
      source("A", { apple_id: "222", episode: 1 }),
    ]);
    expect(db.calls.filter((c) => c === "sync_apply_workouts")).toHaveLength(2);
    expect(result.problems).toEqual([]);
    expect([db.apple("A"), db.apple("B")]).toEqual(["222", "111"]);
  });

  it.each([
    ["the old holder first", ["A", "B"]],
    ["the new holder first", ["B", "A"]],
  ])("moves an apple_id to another row, writing %s", async (_label, order) => {
    const db = new FakeDb([row("A", { apple_id: "111", episode: 1 }), row("B", { episode: 2 })]);
    const next = { A: source("A", { apple_id: null, episode: 1 }), B: source("B", { apple_id: "111", episode: 2 }) };
    const { result } = await db.sync(order.map((id) => next[id as "A" | "B"]));
    expect(result).toMatchObject({ written: 2, appleIdsReleased: 1, problems: [] });
    expect([db.apple("A"), db.apple("B")]).toEqual([null, "111"]);
  });

  it("does not release anything when no apple_id changes", async () => {
    const db = new FakeDb([row("A", { apple_id: "111", episode: 1 })]);
    const { result } = await db.sync([source("A", { apple_id: "111", episode: 1, description: "New text" })]);
    expect(result).toMatchObject({ written: 1, appleIdsReleased: 0, problems: [] });
    expect(db.calls).toEqual(["sync_apply_workouts"]);
    expect(db.apple("A")).toBe("111");
  });
});

describe("applyPlan apple_id conflicts", () => {
  it("takes the id from a row soft-deleted earlier (hiit/jamie-ray/41)", async () => {
    // RA was deleted in the source but still holds the id; RN was stored without it.
    const db = new FakeDb([
      row("RA", { apple_id: "1583214354", episode: 41 }, { source_missing_at: "2026-11-01T00:00:00Z" }),
      row("RN", { apple_id: "1583214354", episode: 42 }, { apple_id: null }),
    ]);
    const next = [source("RN", { apple_id: "1583214354", episode: 42 })];
    const { plan, result } = await db.sync(next);
    expect(plan.writes).toMatchObject([{ id: "RN", changed: ["apple_id"] }]);
    expect(result).toMatchObject({ written: 1, appleIdsReleased: 1, problems: [] });
    expect([db.apple("RA"), db.apple("RN")]).toEqual([null, "1583214354"]);
    expect(db.rows.get("RA")!.source_missing_at).not.toBeNull();

    const again = db.plan(next);
    expect(again.writes).toEqual([]);
    expect(again.counts.unchanged).toBe(1);
  });

  it("takes the id from a row soft-deleted by the same plan", async () => {
    const db = new FakeDb([row("RA", { apple_id: "1583214354", episode: 41 }), row("RN", { episode: 42 })]);
    const { plan, result } = await db.sync([source("RN", { apple_id: "1583214354", episode: 42 })]);
    expect(plan.softDeletes.map((s) => s.id)).toEqual(["RA"]);
    expect(result).toMatchObject({ written: 1, softDeleted: 1, appleIdsReleased: 1, problems: [] });
    expect([db.apple("RA"), db.apple("RN")]).toEqual([null, "1583214354"]);
    expect(db.calls).toEqual(["sync_release_apple_ids", "sync_apply_workouts", "soft-delete"]);
  });

  it("asks for a new decision when a row that an admin kept leaves the source again", async () => {
    const kept = { source_missing_reviewed_at: "2026-11-02T00:00:00Z" };
    const db = new FakeDb([row("RA", { episode: 41 }, kept), row("RB", { episode: 42 })]);
    const { result } = await db.sync([source("RB", { episode: 42 })]);
    expect(result.softDeleted).toBe(1);
    expect(db.rows.get("RA")).toMatchObject({
      source_missing_at: expect.any(String),
      source_missing_reviewed_at: null,
    });
  });

  it("leaves the id with a live row, and later runs neither rewrite nor fail", async () => {
    const db = new FakeDb([row("RL", { apple_id: "555", episode: 1 }), row("RN", { episode: 2 })]);
    const next = [source("RL", { apple_id: "555", episode: 1 }), source("RN", { apple_id: "555", episode: 2 })];
    const { result } = await db.sync(next);
    expect(result.problems).toEqual([
      { id: "RN", key: "weekly|t_strength|rn", problem: "apple_id 555 already belongs to workout RL" },
    ]);
    expect(result.appleIdsReleased).toBe(0);
    expect([db.apple("RL"), db.apple("RN")]).toEqual(["555", null]);

    const again = await db.sync(next);
    expect(again.plan.writes).toEqual([]);
    expect(again.plan.appleIdConflicts).toMatchObject([{ id: "RN", owner: "RL", appleId: "555" }]);
    expect(again.result.written).toBe(0);
  });

  it("keeps the id with the row that already holds it when an earlier row claims it", async () => {
    const db = new FakeDb([row("A", { apple_id: "111", episode: 1 }), row("B", { episode: 2 })]);
    const { result } = await db.sync([
      source("B", { apple_id: "111", episode: 2 }),
      source("A", { apple_id: "111", episode: 1, description: "Edited" }),
    ]);
    expect(result.problems).toMatchObject([{ id: "B", problem: "apple_id 111 already belongs to workout A" }]);
    expect([db.apple("A"), db.apple("B")]).toEqual(["111", null]);
  });

  it("writes the id an admin override asks for", async () => {
    const db = new FakeDb([
      row("A", { apple_id: "111", episode: 1 }, { apple_id: null, overrides: { apple_id: "999" } }),
    ]);
    const { result } = await db.sync([source("A", { apple_id: "111", episode: 1 })]);
    expect(result).toMatchObject({ written: 1, problems: [] });
    expect(db.apple("A")).toBe("999");
    expect(db.plan([source("A", { apple_id: "111", episode: 1 })]).writes).toEqual([]);
  });

  it("rewrites released rows on the next run when their batch failed", async () => {
    const db = new FakeDb([row("A", { apple_id: "111", episode: 1 }), row("B", { apple_id: "222", episode: 2 })]);
    const next = [source("A", { apple_id: "222", episode: 1 }), source("B", { apple_id: "111", episode: 2 })];
    db.failNextApply = true;
    await expect(db.sync(next)).rejects.toThrow(/statement timeout/);
    // synced_hash still describes the old values, so the next plan writes both rows again.
    expect([db.apple("A"), db.apple("B")]).toEqual([null, null]);
    expect(db.rows.get("A")!.synced_hash).toBe(hashFields(fields({ apple_id: "111", episode: 1 })));

    const { plan, result } = await db.sync(next);
    expect(plan.writes.map((w) => w.id)).toEqual(["A", "B"]);
    expect(result).toMatchObject({ written: 2, appleIdsReleased: 0, problems: [] });
    expect([db.apple("A"), db.apple("B")]).toEqual(["222", "111"]);
  });
});

describe("applyPlan rows the database refuses", () => {
  it("writes every other row of the batch and names the refused one", async () => {
    const db = new FakeDb([row("GONE", { episode: 900 })]);
    db.refused.add("f7");
    const rows = Array.from({ length: 40 }, (_, i) => source(`F${i}`, { episode: i }));
    const { result } = await db.sync(rows);
    expect(result).toMatchObject({ written: 39, softDeleted: 1 });
    expect(result.rejected).toEqual([
      {
        table: "Strength",
        rowId: "f7",
        title: "Strength with Kyle",
        error: 'violates check constraint "workouts_duration_min_check"',
      },
    ]);
    // Halving, not 40 single requests.
    expect(db.calls.filter((c) => c === "sync_apply_workouts").length).toBeLessThan(15);
  });

  it("still moves apple ids to the rows that can be written, and heals the refused row later", async () => {
    const db = new FakeDb([row("A", { apple_id: "111", episode: 1 }), row("B", { apple_id: "222", episode: 2 })]);
    const next = [source("A", { apple_id: "222", episode: 1 }), source("B", { apple_id: "111", episode: 2 })];
    db.refused.add("a");
    const { result } = await db.sync(next);
    expect(result.rejected.map((r) => r.rowId)).toEqual(["a"]);
    expect([db.apple("A"), db.apple("B")]).toEqual([null, "111"]);

    db.refused.clear();
    await db.sync(next);
    expect([db.apple("A"), db.apple("B")]).toEqual(["222", "111"]);
  });

  it("leaves a refused new workout out of its program", async () => {
    const db = new FakeDb([row("A", { episode: 1 })]);
    db.refused.add("a").add("b");
    const key = (rowId: string) => ({ base: "weekly" as const, table: "t_strength", rowId });
    const episode = (rowId: string, position: number) => ({ key: key(rowId), position, week: null, weekTheme: null });
    const { result } = await db.sync(
      [source("A", { episode: 1, description: "Edited" }), source("B", { episode: 2 }), source("C", { episode: 3 })],
      [
        {
          sourceTable: "t_prog",
          name: "Three Weeks",
          slug: "three-weeks",
          modalitySlug: "strength",
          episodes: [episode("a", 1), episode("b", 2), episode("c", 3)],
        },
      ],
    );
    expect(result.programs).toMatchObject({ programs: 1, episodes: 2 });
    // A already existed, so it stays listed.
    expect(db.programs[0]!.episodes.map((e) => e.position)).toEqual([1, 3]);
  });

  it("stops when many rows are refused: that is not a few bad cells", async () => {
    const db = new FakeDb();
    const rows = Array.from({ length: MAX_REJECTED + 20 }, (_, i) => source(`F${i}`, { episode: i }));
    for (const r of rows) db.refused.add(r.key.rowId);
    await expect(db.sync(rows)).rejects.toThrow(/Stopped early\. 51 workouts could not be saved: Strength row f0/);
  });
});
