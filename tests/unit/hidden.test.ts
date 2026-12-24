import { describe, expect, it } from "vitest";
import { hrefWithout } from "@/lib/filters/applied";
import { parseSlugs, showsAll, withoutHidden } from "@/lib/filters/hidden";
import { filterFromSearchParams } from "@/lib/filters/workout-filter";

describe("parseSlugs", () => {
  it("makes the same list from the same choice, however it was stored", () => {
    expect(parseSlugs("yoga,dance")).toEqual(["dance", "yoga"]);
    expect(parseSlugs(["dance", "yoga", "dance"])).toEqual(["dance", "yoga"]);
    expect(parseSlugs(undefined)).toEqual([]);
  });

  it("drops anything that isn't a slug, as cookies and URLs can hold it", () => {
    expect(parseSlugs("yoga,Not OK,a\u0000b,,none")).toEqual(["yoga"]);
    expect(parseSlugs(Array.from({ length: 60 }, (_, i) => `m${i}`))).toHaveLength(50);
  });
});

describe("withoutHidden", () => {
  const filter = (query: Record<string, string>) => withoutHidden(filterFromSearchParams(query), ["dance", "yoga"]);

  it("leaves the hidden modalities out of a list, a search and a trainer's workouts", () => {
    expect(filter({})).toEqual({ exclude_modalities: ["dance", "yoga"] });
    expect(filter({ q: "flow" })).toEqual({ q: "flow", exclude_modalities: ["dance", "yoga"] });
    expect(filter({ people: "ben" })).toEqual({ people: ["ben"], exclude_modalities: ["dance", "yoga"] });
  });

  it("shows a modality or program that is asked for by name", () => {
    expect(filter({ modality: "yoga" })).toEqual({ modality: "yoga" });
    expect(filter({ program: "yoga-for-runners" })).toEqual({ program: "yoga-for-runners" });
  });

  it("changes nothing when nothing is hidden", () => {
    expect(withoutHidden({ q: "flow" }, [])).toEqual({ q: "flow" });
  });
});

describe("showsAll", () => {
  it("reads the link that brings hidden modalities back, and the one that hides them again", () => {
    expect(showsAll({ hide: "none" })).toBe(true);
    expect(showsAll({ hide: "dance" })).toBe(false);
    expect(showsAll({})).toBe(false);
    expect(hrefWithout("/workouts", { hide: "none", q: "flow", after: "x" }, ["hide"])).toBe("/workouts?q=flow");
  });
});
