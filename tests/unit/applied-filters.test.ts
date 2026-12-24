import { describe, expect, it } from "vitest";
import { appliedFilters, hrefWithout, releaseRangeLabel } from "@/lib/filters/applied";
import { filterFromSearchParams } from "@/lib/filters/workout-filter";

describe("releaseRangeLabel", () => {
  it("names closed and open ranges", () => {
    expect(releaseRangeLabel("2026-11-16", "2026-11-22")).toBe("Released 16–22 Nov 2026");
    expect(releaseRangeLabel("2026-11-16", undefined)).toBe("Released since 16 Nov 2026");
    expect(releaseRangeLabel(undefined, "2026-11-22")).toBe("Released until 22 Nov 2026");
    expect(releaseRangeLabel(undefined, undefined)).toBeNull();
  });
});

describe("hrefWithout", () => {
  it("drops the given keys, the cursor and empty values, and keeps repeated keys", () => {
    expect(
      hrefWithout(
        "/workouts",
        {
          modality: "strength",
          people: ["kyle", "gregg"],
          status: "",
          released_from: "2026-11-16",
          after: "2026-11-20_x",
        },
        ["released_from", "released_to"],
      ),
    ).toBe("/workouts?modality=strength&people=kyle&people=gregg");
  });

  it("is the bare path when nothing is left", () => {
    expect(hrefWithout("/workouts", { q: "squats" }, ["q"])).toBe("/workouts");
  });
});

describe("appliedFilters", () => {
  it("gives a chip for a release range and one for the search, each clearing only itself", () => {
    const params = { modality: "yoga", released_from: "2026-11-16", released_to: "2026-11-22", q: "flow" };
    expect(appliedFilters(params, filterFromSearchParams(params))).toEqual([
      {
        key: "released_from released_to",
        label: "Released 16–22 Nov 2026",
        href: "/workouts?modality=yoga&q=flow",
        inputs: [
          { name: "released_from", value: "2026-11-16" },
          { name: "released_to", value: "2026-11-22" },
        ],
      },
      {
        key: "q",
        label: "Matching “flow”",
        href: "/workouts?modality=yoga&released_from=2026-11-16&released_to=2026-11-22",
        inputs: [],
      },
    ]);
  });

  it("gives no chip for filters the strip shows, or for dates the list ignores", () => {
    const params = { modality: "yoga", status: "done", released_from: "2026-02-30" };
    expect(appliedFilters(params, filterFromSearchParams(params))).toEqual([]);
  });

  const options = {
    modalities: [{ slug: "yoga", name: "Yoga" }],
    people: [
      { slug: "kyle", name: "Kyle", modalities: ["strength"] },
      { slug: "gregg", name: "Gregg", modalities: ["strength"] },
    ],
    programs: [{ slug: "perfect-weeks", name: "Perfect Weeks" }],
    tags: { equipment: [{ slug: "dumbbells", label: "Dumbbells" }] },
  };

  it("names every filter the strip has no cell for", () => {
    const params = {
      program: "perfect-weeks",
      release_kind: "all",
      durations: "10,20",
      music: "Pop",
      "tag.equipment": "dumbbells",
      ep_from: "100",
      exclude_eps: "104,150,151",
      released_to: "2026-11-22",
      difficulty: "easy",
      thumb: "-1",
      hide: "none",
    };
    const applied = appliedFilters(params, filterFromSearchParams(params), options);
    expect(applied.map((a) => a.label)).toEqual([
      "Program: Perfect Weeks",
      "Program episodes included",
      "10 or 20 min",
      "Music: Pop",
      "Equipment: Dumbbells",
      "From ep 100",
      "Except ep 104, 150–151",
      "Released until 22 Nov 2026",
      "Rated easy",
      "Thumbs down",
      "Hidden modalities shown",
    ]);
  });

  it("carries the same filters in the form, and each link drops only its own", () => {
    const params = { durations: "10,20", "tag.equipment": "dumbbells", ep_from: "0", ep_to: "9", thumb: "1" };
    const filter = filterFromSearchParams(params);
    const applied = appliedFilters(params, filter, options);
    const form: Record<string, string[]> = {};
    for (const { name, value } of applied.flatMap((a) => a.inputs)) (form[name] ??= []).push(value);
    expect(filterFromSearchParams(form)).toEqual(filter);

    for (const { href, inputs } of applied) {
      const left = Object.keys(Object.fromEntries(new URL(href, "https://x.test").searchParams));
      const own = new Set(inputs.map((i) => i.name));
      expect(left).toEqual(Object.keys(params).filter((key) => !own.has(key)));
    }
  });

  it("gives a chip to trainers and modalities the strip can't show", () => {
    const params = { modality: "rowing", people: "nobody,kyle,gregg" };
    const applied = appliedFilters(params, filterFromSearchParams(params), options);
    expect(applied.map(({ label, href }) => [label, href])).toEqual([
      ["Modality: rowing", "/workouts?people=nobody%2Ckyle%2Cgregg"],
      ["Trainer: nobody", "/workouts?modality=rowing&people=kyle&people=gregg"],
      ["Trainer: Gregg", "/workouts?modality=rowing&people=nobody&people=kyle"],
    ]);
  });
});
