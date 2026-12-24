import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runSync, SyncLockedError, type RunOptions } from "@/lib/sync/run";
import type { SeaTableColumn, SeaTableContent, SeaTableRow } from "@/lib/sync/seatable-types";
import type { SourceFetcher } from "@/lib/sync/source";
import { FakeDb } from "./fake-db";
import { optionId, select, table } from "./helpers";

const trainer = select("tr", "Trainer", "single-select", ["Kyle"]);
const columns: SeaTableColumn[] = [
  { key: "da", name: "Date", type: "date" },
  { key: "ep", name: "Ep", type: "number" },
  trainer,
  { key: "de", name: "Description", type: "text" },
];
const workout = (i: number): SeaTableRow => ({
  _id: `r${i}`,
  da: "2026-11-30",
  ep: i,
  tr: optionId(trainer, "Kyle"),
});
const weekly = (rows: SeaTableRow[], cols = columns): SeaTableContent => ({ tables: [table("Strength", cols, rows)] });
const programs: SeaTableContent = { tables: [table("Three Weeks", columns, [{ _id: "p1", ep: 1 }])] };

/** Serves plain JSON, which readDtable accepts like a zip. */
const fetcher = (content: SeaTableContent): SourceFetcher => ({
  async fetchBase(base) {
    const bytes = new TextEncoder().encode(JSON.stringify(base === "weekly" ? content : programs));
    return { bytes, info: { base, origin: "file", bytes: bytes.byteLength, fetchedAt: "2026-12-02T12:00:00Z" } };
  },
});

const TWENTY = Array.from({ length: 20 }, (_, i) => workout(i));
const sync = (db: FakeDb, content: SeaTableContent, options: Partial<RunOptions> = {}) =>
  runSync(db.client, fetcher(content), { trigger: "cron", mode: "apply", ...options });

async function syncedDb() {
  const db = new FakeDb();
  const first = await sync(db, weekly(TWENTY));
  expect(first.status).toBe("succeeded");
  db.calls = [];
  return db;
}

/** Without a Trainer column, every workout would lose its trainer. */
const renamed = weekly(
  TWENTY,
  columns.map((c) => (c.name === "Trainer" ? { ...c, name: "Coach" } : c)),
);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("runSync", () => {
  it("fills an empty catalog and records the run", async () => {
    const db = new FakeDb();
    const result = await sync(db, weekly(TWENTY));
    expect(result).toMatchObject({
      runId: 1,
      status: "succeeded",
      counts: { inserts: 21, written: 21, programs: { programs: 1, episodes: 1 } },
      guard: { tripped: false, reasons: [] },
    });
    expect(db.rows.size).toBe(21);
    expect(db.runs).toMatchObject([
      { status: "succeeded", error: null, counts: { written: 21 }, guard: { tripped: false, reasons: [] } },
    ]);
    expect(db.runs[0]!.source_info).toHaveLength(2);
    expect(db.runs[0]!.finished_at).toEqual(expect.any(String));
  });

  it("writes nothing when the guard trips, and saves why", async () => {
    const db = await syncedDb();
    const before = structuredClone([db.rows, db.tables.people, db.tables.tags]);
    const result = await sync(db, renamed);
    expect(result.status).toBe("needs_review");
    expect(db.calls).toEqual([]);
    expect([db.rows, db.tables.people, db.tables.tags]).toEqual(before);
    expect(db.runs.at(-1)).toMatchObject({
      status: "needs_review",
      counts: { updates: 20 },
      guard: {
        tripped: true,
        reasons: [
          'Table "Strength": 20 of 20 workouts would lose their trainer or guest, because its column is gone or was renamed.',
        ],
      },
    });
  });

  it("saves the guard on a preview too, and writes nothing", async () => {
    const db = await syncedDb();
    const result = await sync(db, renamed, { trigger: "manual", mode: "preview" });
    expect(result.status).toBe("previewed");
    expect(db.calls).toEqual([]);
    expect(db.runs.at(-1)).toMatchObject({ status: "previewed", guard: { tripped: true } });
  });

  it("lets an admin force past the guard, but never the cron", async () => {
    const db = await syncedDb();
    expect((await sync(db, renamed, { trigger: "cron", force: true })).status).toBe("needs_review");
    expect(db.calls).toEqual([]);
    expect((await sync(db, renamed, { trigger: "manual", force: true })).status).toBe("succeeded");
    expect(db.runs.at(-1)).toMatchObject({ status: "succeeded", forced: true, guard: { tripped: true } });
  });

  it("refuses to start while another run is running", async () => {
    const db = new FakeDb();
    const startedAt = new Date(Date.now() - 14 * 60_000).toISOString();
    db.runs.push({ id: 1, status: "running", started_at: startedAt });
    await expect(sync(db, weekly(TWENTY))).rejects.toThrow(SyncLockedError);
    expect(db.runs).toEqual([{ id: 1, status: "running", started_at: startedAt }]);
    expect(db.rows.size).toBe(0);
  });

  it("takes over the lock of a run that died", async () => {
    const db = new FakeDb();
    db.runs.push({ id: 1, status: "running", started_at: new Date(Date.now() - 16 * 60_000).toISOString() });
    expect((await sync(db, weekly(TWENTY))).status).toBe("succeeded");
    expect(db.runs).toMatchObject([
      { id: 1, status: "failed", error: expect.stringMatching(/^Abandoned/) },
      { id: 2, status: "succeeded" },
    ]);
  });

  it("records a failed download and lets the next run start", async () => {
    const db = new FakeDb();
    const down = new Error("HTTP 503");
    const offline: SourceFetcher = { fetchBase: () => Promise.reject(down) };
    const result = await runSync(db.client, offline, { trigger: "cron", mode: "apply" });
    expect(result).toMatchObject({ status: "failed", error: "HTTP 503", counts: { parsed: 0 } });
    expect(db.runs).toMatchObject([{ status: "failed", error: "HTTP 503", counts: null, guard: null }]);
    expect(console.error).toHaveBeenCalledWith(expect.any(String), down);
    expect((await sync(db, weekly(TWENTY))).status).toBe("succeeded");
  });

  it("saves what it had worked out when a batch fails", async () => {
    const db = await syncedDb();
    db.failNextApply = true;
    const result = await sync(db, weekly([...TWENTY, workout(20), { _id: "undated", ep: 1 }]));
    expect(result).toMatchObject({ status: "failed", counts: { inserts: 1, unchanged: 21 } });
    expect(db.runs.at(-1)).toMatchObject({
      status: "failed",
      error: "apply workouts 1-1: statement timeout",
      counts: { inserts: 1 },
      guard: { tripped: false },
      warnings: { byCode: { skipped_row: 1 } },
      diff_sample: { writes: [{ kind: "insert", title: "Strength with Kyle" }] },
    });
    // The log also gets the database error itself.
    expect(console.error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ cause: expect.objectContaining({ message: "statement timeout" }) }),
    );
  });

  it("writes the good rows and fails naming the bad one", async () => {
    const db = await syncedDb();
    db.refused.add("r21");
    const result = await sync(db, weekly([...TWENTY.slice(1), workout(20), workout(21), workout(22)]));
    expect(result).toMatchObject({ status: "failed", counts: { inserts: 3, written: 2, softDeleted: 1 } });
    expect(db.runs.at(-1)).toMatchObject({
      status: "failed",
      error:
        '1 workout could not be saved: Strength row r21 "Strength with Kyle" (violates check constraint "workouts_duration_min_check")',
      counts: { written: 2 },
    });
    expect([...db.rows.values()].map((r) => r.source_row_id)).toEqual(expect.arrayContaining(["r20", "r22"]));
  });

  it("still ends the run when its details can't be stored", async () => {
    const db = new FakeDb();
    db.unstorableRunColumn = "diff_sample";
    const result = await sync(db, weekly(TWENTY));
    expect(result).toMatchObject({ status: "failed", error: expect.stringMatching(/^finish sync run/) });
    expect(db.runs).toMatchObject([{ status: "failed", error: expect.stringMatching(/Unicode/), counts: null }]);
    expect(console.error).toHaveBeenCalledOnce();
  });
});
