import { describe, expect, it } from "vitest";
import { withEntry, type LocalLog, type LocalState } from "@/lib/local-log";
import { idlePeriods, localCompletion, localMissing, localSummary, localWeeks, visibleLog } from "@/lib/local-stats";
import type { WorkoutFacts } from "@/lib/workout-facts";

const yoga: WorkoutFacts = {
  modality: { slug: "yoga", name: "Yoga" },
  person: { slug: "jessica", name: "Jessica" },
  weekly: true,
  releaseDate: "2026-12-16",
  episode: 102,
  durationMin: 20,
  music: "Chill",
};
const walk: WorkoutFacts = {
  ...yoga,
  modality: { slug: "time-to-walk", name: "Time to Walk" },
  person: null,
  episode: null,
  music: null,
};
const program: WorkoutFacts = { ...yoga, weekly: false, releaseDate: null, episode: 101 };

function logOf(...entries: Array<[WorkoutFacts, Partial<LocalState>]>): LocalLog {
  return entries.reduce<LocalLog>((log, [facts, state], i) => withEntry(log, `w${i}`, facts, state), {});
}
const done = { done: true };

describe("localSummary", () => {
  it("counts this month and year up to today", () => {
    const log = logOf(
      [yoga, { done: true, doneOn: "2026-12-20" }],
      [yoga, { done: true, doneOn: "2026-03-01" }],
      [yoga, { done: true, doneOn: "2025-12-20" }],
      [yoga, { done: true, doneOn: "2026-12-24" }],
      [walk, done],
      [walk, { note: "not done" }],
    );
    expect(localSummary(log, "2026-12-23")).toEqual({
      done: 5,
      done_this_month: 1,
      done_this_year: 2,
      last_done_on: "2026-12-20",
    });
  });
});

describe("visibleLog", () => {
  it("leaves out workouts the catalog has hidden", () => {
    expect(Object.keys(visibleLog(logOf([yoga, done], [walk, done]), ["w0"]))).toEqual(["w1"]);
  });
});

describe("localCompletion", () => {
  const log = logOf([yoga, done], [walk, done], [program, done]);

  it("fills the buckets the database names", () => {
    const rows = [
      { bucket: "Jessica", total: 9, done: 0 },
      { bucket: "(none)", total: 4, done: 0 },
    ];
    expect(localCompletion(rows, log, "person", {}).map((r) => r.done)).toEqual([2, 1]);
  });

  it("follows the page's filter", () => {
    const rows = [{ bucket: "20 min", total: 9, done: 0 }];
    expect(localCompletion(rows, log, "duration", { modality: "yoga" })[0]?.done).toBe(2);
    expect(localCompletion(rows, log, "duration", { people: ["kyle"] })[0]?.done).toBe(0);
    expect(localCompletion(rows, log, "duration", { exclude_modalities: ["yoga"] })[0]?.done).toBe(1);
  });
});

describe("localMissing", () => {
  const row = {
    modality: "Yoga",
    modality_slug: "yoga",
    person: "Jessica",
    person_slug: "jessica",
    total: 5,
    done: 0,
    missing: 5,
    missing_ranges: "101–104, 150",
    oldest_missing: "2026-01-05",
    newest_missing: "2026-12-14",
    repeated_episodes: [] as number[],
  };

  it("takes weekly episodes out of the ranges, not program ones", () => {
    const [result] = localMissing([row], logOf([yoga, done], [program, done]), {});
    expect(result).toMatchObject({ done: 1, missing: 4, missing_ranges: "101, 103–104, 150" });
  });

  it("keeps a number that two workouts share until both are done", () => {
    const shared = { ...row, repeated_episodes: [102] };
    const [one] = localMissing([shared], logOf([yoga, done]), {});
    expect(one).toMatchObject({ missing: 4, missing_ranges: "101–104, 150" });
    const [both] = localMissing([shared], logOf([yoga, done], [yoga, done]), {});
    expect(both).toMatchObject({ missing: 3, missing_ranges: "101, 103–104, 150" });
  });

  it("leaves other trainers' rows alone", () => {
    const other = { ...row, person: "Kyle", person_slug: "kyle" };
    expect(localMissing([other], logOf([yoga, done]), {})).toEqual([other]);
  });
});

describe("release weeks", () => {
  const weeks = ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"].map((week_start) => ({
    week_start,
    released: 20,
    done: 0,
  }));

  it("counts an entry in the week of its release", () => {
    expect(localWeeks(weeks, logOf([yoga, done], [program, done]), {}).map((w) => w.done)).toEqual([0, 0, 1, 0]);
  });

  it("ends an idle stretch at a week with something done", () => {
    expect(idlePeriods(localWeeks(weeks, logOf([yoga, done]), {}), 2)).toEqual([
      { from_week: "2026-11-30", to_week: "2026-12-07", weeks: 2, released: 40 },
    ]);
  });
});
