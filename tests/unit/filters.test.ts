import { describe, expect, it } from "vitest";
import { bulkCriteriaSchema } from "@/lib/filters/bulk";
import { formatEpisodeList, parseEpisodeList } from "@/lib/filters/episodes";
import { catalogOnly, filterFromSearchParams } from "@/lib/filters/workout-filter";

describe("parseEpisodeList", () => {
  const episodes = (text: string) => parseEpisodeList(text).episodes;

  it("accepts numbers and ranges in any separator", () => {
    expect(episodes("104, 154 296")).toEqual([104, 154, 296]);
    expect(episodes("150-152;104")).toEqual([104, 150, 151, 152]);
    expect(episodes("  ")).toEqual([]);
    expect(episodes("5, 5, 5")).toEqual([5]);
  });

  it("accepts any dash, with or without spaces around it", () => {
    // As Stats prints missing episodes.
    expect(episodes("101–103, 150")).toEqual([101, 102, 103, 150]);
    expect(episodes("101 - 103, 150 — 151 7")).toEqual([7, 101, 102, 103, 150, 151]);
  });

  it.each(["104, abc", "10-5", "-5", "290-", "104, -5", "1-2-3", "1234567"])("explains the format for %j", (text) => {
    expect(parseEpisodeList(text)).toEqual({ episodes: null, error: expect.stringContaining("like 104, 154") });
  });

  it("says when the list is too long instead of blaming the format", () => {
    expect(episodes("1-500")).toHaveLength(500);
    for (const text of ["1-501", "1-100000", "1-300, 400-700"])
      expect(parseEpisodeList(text)).toEqual({ episodes: null, error: expect.stringContaining("more than 500") });
  });
});

describe("formatEpisodeList", () => {
  it("joins neighbours into ranges that parse back", () => {
    expect(formatEpisodeList([152, 104, 150, 151])).toBe("104, 150–152");
    expect(parseEpisodeList(formatEpisodeList([1, 2, 5])).episodes).toEqual([1, 2, 5]);
    expect(formatEpisodeList([])).toBe("");
  });
});

describe("filterFromSearchParams", () => {
  it("drops release dates the database would reject", () => {
    expect(filterFromSearchParams({ released_from: "0000-01-01", released_to: "2024-02-30" })).toEqual({});
    expect(filterFromSearchParams({ released_from: "2024-02-29" })).toEqual({ released_from: "2024-02-29" });
  });

  it("parses valid params and drops invalid ones", () => {
    expect(
      filterFromSearchParams({
        modality: "strength",
        people: "kyle,gregg",
        ep_from: "100",
        ep_to: "abc",
        status: "done",
        "tag.theme": "holiday",
        q: "  squats ",
        released_from: "2026-02-30",
        thumb: "1",
        after: "2026-01-01_x",
      }),
    ).toEqual({
      modality: "strength",
      people: ["kyle", "gregg"],
      ep_from: 100,
      status: "done",
      tags: { theme: ["holiday"] },
      q: "squats",
      thumb: 1,
    });
  });

  it("rejects slugs that are not slugs", () => {
    expect(filterFromSearchParams({ modality: "Strength'; drop", people: ["ok", "Not OK"] })).toEqual({});
  });

  it("ignores text with a NUL character, which Postgres can't store", () => {
    expect(filterFromSearchParams({ q: "a\u0000b", music: "a\u0000b" })).toEqual({});
    expect(filterFromSearchParams({ q: "ab", music: "Pop" })).toEqual({ q: "ab", music: ["Pop"] });
  });

  it("skips the empty value a form sends beside a carried one, and repeated values", () => {
    expect(filterFromSearchParams({ modality: ["", "yoga"], people: ["", "kyle", "kyle"] })).toEqual({
      modality: "yoga",
      people: ["kyle"],
    });
  });

  it("is empty for no params", () => {
    expect(filterFromSearchParams({})).toEqual({});
  });

  // filter_workouts defaults release_kind to 'all' for a program; a client-side default would mask that.
  it("passes a program through without adding a release_kind", () => {
    expect(filterFromSearchParams({ program: "3-perfect-weeks-of-strength" })).toEqual({
      program: "3-perfect-weeks-of-strength",
    });
    expect(filterFromSearchParams({ program: "3-perfect-weeks-of-strength", release_kind: "nope" })).toEqual({
      program: "3-perfect-weeks-of-strength",
    });
    expect(filterFromSearchParams({ program: "x", release_kind: "weekly" })).toEqual({
      program: "x",
      release_kind: "weekly",
    });
  });
});

describe("bulkCriteriaSchema", () => {
  it("strips view-only keys", () => {
    expect(bulkCriteriaSchema.parse({ modality: "strength", ep_from: 1, status: "done", q: "x", thumb: 1 })).toEqual({
      modality: "strength",
      ep_from: 1,
    });
  });

  it("keeps a program without forcing a release_kind", () => {
    expect(bulkCriteriaSchema.parse({ program: "perfect-weeks", released_from: "2025-01-01" })).toEqual({
      program: "perfect-weeks",
      released_from: "2025-01-01",
    });
  });
});

describe("catalogOnly", () => {
  it("drops the filters on a viewer's own log", () => {
    const filter = filterFromSearchParams({ modality: "yoga", status: "done", difficulty: "hard", thumb: "1" });
    expect(catalogOnly(filter)).toEqual({ modality: "yoga" });
  });
});
