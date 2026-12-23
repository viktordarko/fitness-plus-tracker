import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseLocalLog, saveLocal, withEntry } from "@/lib/local-log";
import type { WorkoutFacts } from "@/lib/workout-facts";

const facts: WorkoutFacts = {
  modality: { slug: "yoga", name: "Yoga" },
  person: { slug: "jessica", name: "Jessica" },
  weekly: true,
  releaseDate: "2026-12-14",
  episode: 300,
  durationMin: 20,
  music: null,
};

describe("withEntry", () => {
  it("changes only what it is given", () => {
    const ticked = withEntry({}, "a", facts, { done: true, doneOn: "2026-12-20" });
    const noted = withEntry(ticked, "a", facts, { note: "tight hips" });
    expect(noted.a).toEqual({
      done: true,
      doneOn: "2026-12-20",
      difficulty: null,
      thumb: null,
      note: "tight hips",
      facts,
    });
    expect(ticked.a?.note).toBe("");
  });

  it("drops an entry with nothing left in it", () => {
    const log = withEntry({}, "a", facts, { thumb: 1 });
    expect(withEntry(log, "a", facts, { thumb: null, note: "" })).toEqual({});
  });
});

describe("parseLocalLog", () => {
  it.each([null, "", "nonsense", "null", "[]", "3"])("starts empty from %j", (json) => {
    expect(parseLocalLog(json)).toEqual({});
  });

  it("skips entries it can't read", () => {
    const { a } = withEntry({}, "a", facts, { done: true });
    expect(parseLocalLog(JSON.stringify({ a, b: null, c: { done: true } }))).toEqual({ a });
  });
});

describe("saveLocal", () => {
  const stored = new Map<string, string>();
  const setItem = vi.fn<(key: string, value: string) => void>();

  beforeEach(() => {
    stored.clear();
    setItem.mockImplementation((key, value) => void stored.set(key, value));
    vi.stubGlobal("window", { localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem } });
  });
  afterEach(() => vi.unstubAllGlobals());

  const log = () => parseLocalLog([...stored.values()][0] ?? null);

  it("keeps what another tab stored", () => {
    expect(saveLocal("a", facts, { done: true })).toBe(true);
    const key = [...stored.keys()][0]!;
    stored.set(key, JSON.stringify(withEntry(log(), "b", facts, { done: true })));
    saveLocal("c", facts, { done: true });
    expect(Object.keys(log())).toEqual(["a", "b", "c"]);
  });

  it("reports storage that is full or blocked", () => {
    setItem.mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(saveLocal("a", facts, { done: true })).toBe(false);
    expect(log()).toEqual({});
  });
});
