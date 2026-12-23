import { describe, expect, it } from "vitest";
import { WEEKLY_TABLES } from "@/lib/sync/config";
import { createTagResolver, naturalKey, parseProgramsBase, parseWeeklyBase } from "@/lib/sync/parse";
import type { SeaTableColumn, SeaTableContent } from "@/lib/sync/seatable-types";
import { loadFixture, optionId, select, table } from "./helpers";

describe("weekly fixture (real export, trimmed)", () => {
  const result = parseWeeklyBase(loadFixture("weekly"));

  it("maps every modality table and skips the reference tables", () => {
    const names = result.tables.map((t) => t.name).sort();
    expect(names).toEqual(Object.keys(WEEKLY_TABLES).sort());
    expect(result.warnings.filter((w) => w.code === "unknown_table")).toEqual([]);
    for (const t of result.tables) expect(t.parsed, t.name).toBeGreaterThan(0);
  });

  it("has no unmapped columns (a new source column shows up here first)", () => {
    expect(result.warnings.filter((w) => w.code === "unknown_column")).toEqual([]);
  });

  it("produces complete weekly rows", () => {
    for (const w of result.workouts) {
      expect(w.fields.release_kind).toBe("weekly");
      expect(w.fields.release_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(w.fields.title.length).toBeGreaterThan(0);
      expect(w.fields.episode === null || Number.isInteger(w.fields.episode)).toBe(true);
      if (w.fields.apple_id) expect(w.fields.link_url).toContain(w.fields.apple_id);
      expect(w.fields.dumbbell_count === null || [0, 1, 2].includes(w.fields.dumbbell_count)).toBe(true);
      for (const slugs of Object.values(w.fields.tags)) {
        expect(slugs.length).toBeGreaterThan(0);
        expect([...slugs].sort()).toEqual(slugs);
      }
    }
  });

  it("resolves select option ids to names (no raw ids leak through)", () => {
    for (const w of result.workouts) {
      // SeaTable option ids are digit strings of varying length.
      for (const slugs of Object.values(w.fields.tags)) for (const slug of slugs) expect(slug).not.toMatch(/^\d+$/);
      if (w.person) expect(w.person.name).not.toMatch(/^\d+$/);
    }
    expect(result.people.length).toBeGreaterThan(5);
  });

  it("builds titles from modality and person", () => {
    const strength = result.workouts.find((w) => w.fields.modality_slug === "strength" && w.person);
    expect(strength?.fields.title).toBe(`Strength with ${strength?.person?.name}`);
    const cooldown = result.workouts.find((w) => w.fields.modality_slug === "mindful-cooldown" && w.person);
    if (cooldown) expect(cooldown.fields.title).toMatch(/^Cooldown with /);
  });
});

describe("programs fixture", () => {
  const result = parseProgramsBase(loadFixture("programs"));

  it("creates one program per table with ordered episodes", () => {
    expect(result.programs).toHaveLength(5);
    for (const p of result.programs) {
      expect(p.episodes.map((e) => e.position)).toEqual(p.episodes.map((_, i) => i + 1));
      for (const e of p.episodes) expect(e.week === null || e.week >= 1).toBe(true);
    }
    const populated = result.programs.filter((p) => p.episodes.length > 0);
    expect(populated.length).toBeGreaterThanOrEqual(2);
  });

  it("marks program workouts and suffixes titles with the program", () => {
    for (const w of result.workouts) {
      expect(w.fields.release_kind).toBe("program");
      expect(w.fields.release_date).toBeNull();
      expect(w.fields.title).toContain(" • ");
      // A program row is identified within its source table.
      expect(naturalKey(w.fields)).toBeNull();
      expect(naturalKey(w.fields, w.key)).toBe(`program|programs|${w.key.table}|${w.fields.episode}`);
    }
  });

  it("gives program and weekly rows natural keys that cannot collide", () => {
    const weekly = {
      modality_slug: "strength",
      person_slug: "kyle",
      episode: 3,
      release_date: "2026-11-30",
      release_kind: "weekly" as const,
    };
    expect(naturalKey(weekly)).toBe("strength|kyle|3|2026-11-30");
    expect(naturalKey(weekly, { base: "weekly", table: "t1" })).toBe("strength|kyle|3|2026-11-30");
    expect(
      naturalKey({ ...weekly, release_kind: "program", release_date: null }, { base: "programs", table: "t1" }),
    ).toBe("program|programs|t1|3");
    expect(
      naturalKey({ ...weekly, release_kind: "program", episode: null }, { base: "programs", table: "t1" }),
    ).toBeNull();
  });
});

describe("known oddities in the source", () => {
  const warningsOf = (...tables: SeaTableContent["tables"]) => parseWeeklyBase({ tables }).warnings;

  it("reports Gym Strength only once it lists episodes", () => {
    const exercise = select("ex", "Exercise Name", "single-select", ["Pushup", "High Pull"]);
    const rows = [
      { _id: "g1", ex: optionId(exercise, "Pushup") },
      { _id: "g2", ex: optionId(exercise, "High Pull"), ep: 1 },
    ];
    expect(warningsOf(table("Gym Strength", [exercise], rows))).toEqual([]);
    const withEpisodes = [exercise, { key: "ep", name: "Ep", type: "number" }];
    expect(warningsOf(table("Gym Strength", withEpisodes, rows))).toMatchObject([{ code: "skipped_table_has_rows" }]);
  });

  it("is quiet about the options known to be deleted, and reports any other", () => {
    const poses = select("po", "Notable Poses", "multiple-select", ["Wheel"]);
    const row = { _id: "y1", da: "2021-01-11", ep: 18, po: ["71892", "555", optionId(poses, "Wheel")] };
    const columns: SeaTableColumn[] = [
      { key: "da", name: "Date", type: "date" },
      { key: "ep", name: "Ep", type: "number" },
      poses,
    ];
    const { workouts, warnings } = parseWeeklyBase({ tables: [table("Yoga", columns, [row])] });
    expect(workouts[0]?.fields.tags.notable_pose).toEqual(["wheel"]);
    expect(warnings.map((w) => w.message)).toEqual(['Ignored option id "555": the column no longer has that option']);
  });
});

describe("synthetic edge cases", () => {
  const trainer = select("tr", "Trainer", "single-select", ["Kyle", "Season Highlights"]);
  const duration = select("du", "Duration", "single-select", ["30 min", "10 min"]);
  const dumbbells = select("db", "Dumbbells", "multiple-select", ["2 Heavy", "2h", "1 Light"]);
  const theme = select("th", "Theme", "multiple-select", [
    "Holidays",
    "Holiday",
    "https://junk.example",
    "Veteran's Day",
  ]);
  const columns: SeaTableColumn[] = [
    { key: "da", name: "Date", type: "date" },
    trainer,
    { key: "ep", name: "Ep", type: "number" },
    duration,
    dumbbells,
    theme,
    { key: "li", name: "Link", type: "url" },
    { key: "dm", name: "Detailed Moves", type: "long-text" },
    { key: "cp", name: "Trainer(copy)", type: "text" },
    { key: "zz", name: "Mystery Column", type: "number" },
  ];
  const content: SeaTableContent = {
    tables: [
      table("Strength", columns, [
        {
          _id: "r1",
          da: "2026-11-30",
          tr: optionId(trainer, "Kyle"),
          ep: 300,
          du: optionId(duration, "30 min"),
          db: [optionId(dumbbells, "2 Heavy"), optionId(dumbbells, "2h"), optionId(dumbbells, "1 Light")],
          th: [optionId(theme, "Holidays"), optionId(theme, "Holiday"), optionId(theme, "https://junk.example")],
          li: "https://fitness.apple.com/us/workout/strength-with-kyle/987654",
          dm: { text: "Squat\nDeadlift", preview: "Squat" },
          cp: "ignored",
          zz: 7,
        },
        { _id: "r2", da: "2026-11-30", tr: optionId(trainer, "Kyle"), ep: 300 }, // duplicate natural key
        { _id: "r3", da: "2026-12-07" }, // next week's placeholder
        { _id: "r4", ep: 12, tr: optionId(trainer, "Kyle") },
        {
          _id: "r5",
          da: "2026-11-23",
          tr: optionId(trainer, "Season Highlights"),
          th: [optionId(theme, "Veteran's Day")],
        },
      ]),
      table("Brand New Modality", [], [{ _id: "x" }]),
    ],
  };
  const result = parseWeeklyBase(content);
  const byId = new Map(result.workouts.map((w) => [w.key.rowId, w]));

  it("normalizes a full row", () => {
    const w = byId.get("r1")!;
    expect(w.fields).toMatchObject({
      person_slug: "kyle",
      episode: 300,
      duration_min: 30,
      dumbbell_count: 2,
      apple_id: "987654",
      detail_sections: [{ label: "Moves", body: "Squat\nDeadlift" }],
      attrs: { mystery_column: 7 },
      title: "Strength with Kyle",
    });
    expect(w.fields.tags.theme).toEqual(["holiday"]);
    expect(w.fields.tags.weight).toEqual(["heavy", "light"]);
    expect(w.raw).not.toHaveProperty("Trainer(copy)");
  });

  it("skips placeholders and undated rows, and flags duplicates and URL junk", () => {
    expect(byId.has("r3")).toBe(false);
    expect(byId.has("r4")).toBe(false);
    const codes = result.warnings.map((w) => `${w.code}:${w.rowId ?? w.table}`);
    expect(codes).toContain("duplicate_natural_key:r2");
    expect(codes).toContain("invalid_value:r1");
    expect(codes).toContain("unknown_column:Strength");
    expect(codes).toContain("unknown_table:Brand New Modality");
  });

  it("keeps non-person hosts out of people", () => {
    const w = byId.get("r5")!;
    expect(w.fields.person_slug).toBeNull();
    expect(w.fields.attrs.special_host).toBe("Season Highlights");
    expect(w.fields.tags.theme).toEqual(["veterans-day"]);
    expect(result.people.map((p) => p.slug)).toEqual(["kyle"]);
  });

  it("lets admin aliases win over defaults and slug fallback", () => {
    const resolver = createTagResolver([
      { kind: "theme", source_value: "holidays", slug: "festive", label: "Festive" },
    ]);
    expect(resolver.resolve("theme", " HOLIDAYS ")).toEqual({ slug: "festive", label: "Festive" });
    expect(resolver.resolve("theme", "Pride")).toEqual({ slug: "pride", label: "Pride" });
    expect(resolver.resolve("move", "Pushups")).toEqual({ slug: "push-up", label: "Push-Up" });
    expect(resolver.resolve("theme", "   ")).toBeNull();
  });

  it("keeps a merged tag merged for its built-in spellings", () => {
    // What admin_merge_tags records when Push-Up is merged into Press-Up.
    const resolver = createTagResolver([
      { kind: "move", source_value: "push-up", slug: "press-up", label: "Press-Up" },
    ]);
    for (const spelling of ["Pushup", "Pushups", "Push-Ups", "push ups", "Push-Up"]) {
      expect(resolver.resolve("move", spelling), spelling).toEqual({ slug: "press-up", label: "Press-Up" });
    }
    expect(resolver.resolve("move", "Burpees")).toEqual({ slug: "burpee", label: "Burpee" });
  });
});

describe("cells the catalog can't store", () => {
  const trainer = select("tr", "Trainer", "single-select", ["Kyle", "K".repeat(250)]);
  const duration = select("du", "Duration", "single-select", ["0 min", "1 min", "240 min", "300 min"]);
  const dumbbells = select("db", "Dumbbells", "multiple-select", ["3 Medium", "2 Heavy", "30 lb"]);
  const theme = select("th", "Theme", "multiple-select", ["Pride"]);
  const columns: SeaTableColumn[] = [
    { key: "da", name: "Date", type: "date" },
    { key: "ep", name: "Ep", type: "number" },
    trainer,
    duration,
    dumbbells,
    theme,
  ];
  const parse = (cells: Record<string, unknown>) => {
    const row = { _id: "r1", da: "2026-11-30", ep: 1, ...cells };
    const result = parseWeeklyBase({ tables: [table("Strength", columns, [row])] });
    return { ...result, fields: result.workouts[0]!.fields };
  };

  it.each([
    ["0 min", null],
    ["1 min", 1],
    ["240 min", 240],
    ["300 min", null],
  ])("reads the duration %s as %s", (name, minutes) => {
    const { fields, warnings } = parse({ du: optionId(duration, name) });
    expect(fields.duration_min).toBe(minutes);
    expect(warnings.map((w) => [w.code, w.column, w.rowId])).toEqual(
      minutes === null ? [["invalid_value", "Duration", "r1"]] : [],
    );
  });

  it("drops an impossible dumbbell count but keeps the weight", () => {
    const { fields, warnings } = parse({ db: [optionId(dumbbells, "3 Medium")] });
    expect(fields).toMatchObject({ dumbbell_count: null, tags: { weight: ["medium"] } });
    expect(warnings).toMatchObject([{ code: "invalid_value", column: "Dumbbells", rowId: "r1" }]);

    const both = parse({ db: [optionId(dumbbells, "3 Medium"), optionId(dumbbells, "2 Heavy")] });
    expect(both.fields).toMatchObject({ dumbbell_count: 2, tags: { weight: ["heavy", "medium"] } });
  });

  it("does not read a weight as a count", () => {
    const { fields, warnings } = parse({ db: [optionId(dumbbells, "30 lb")] });
    expect(fields).toMatchObject({ dumbbell_count: null, tags: { weight: ["30-lb"] } });
    expect(warnings).toEqual([]);
  });

  it("drops an episode number that doesn't fit the column", () => {
    const tr = optionId(trainer, "Kyle");
    expect(parse({ tr, ep: 2_147_483_647 }).fields.episode).toBe(2_147_483_647);
    const { fields, warnings } = parse({ tr, ep: 2_147_483_648 });
    expect(fields.episode).toBeNull();
    expect(warnings).toMatchObject([{ code: "invalid_value", column: "Ep", rowId: "r1" }]);
  });

  it("shortens a title that is too long, program name included", () => {
    const { fields, warnings } = parse({ tr: optionId(trainer, "K".repeat(250)) });
    expect(fields.title).toHaveLength(200);
    expect(warnings).toMatchObject([{ code: "invalid_value", rowId: "r1" }]);

    const program = parseProgramsBase({
      tables: [table("P".repeat(210), columns, [{ _id: "p1", ep: 1, tr: optionId(trainer, "Kyle") }])],
    });
    expect(program.workouts[0]!.fields.title).toMatch(/^Strength with Kyle • P+$/);
    expect(program.workouts[0]!.fields.title).toHaveLength(200);
  });

  it("drops select values whose option was deleted", () => {
    const { fields, people, tags, warnings } = parse({ tr: "71892", th: ["129890", optionId(theme, "Pride")] });
    expect(fields).toMatchObject({ person_slug: null, tags: { theme: ["pride"] } });
    expect(people).toEqual([]);
    expect(tags.map((t) => t.slug)).toEqual(["pride"]);
    expect(warnings.map((w) => [w.code, w.column])).toEqual([
      ["invalid_value", "Trainer"],
      ["invalid_value", "Theme"],
    ]);
  });

  it("keeps the first row when a row id repeats", () => {
    const rows = [1, 2, 3].map((ep) => ({ _id: ep === 3 ? "other" : "same", da: "2026-11-30", ep }));
    for (const result of [
      parseWeeklyBase({ tables: [table("Strength", columns, rows)] }),
      parseProgramsBase({ tables: [table("Three Weeks", columns, rows)] }),
    ]) {
      expect(result.workouts.map((w) => [w.key.rowId, w.fields.episode])).toEqual([
        ["same", 1],
        ["other", 3],
      ]);
      expect(result.warnings).toMatchObject([{ code: "invalid_value", rowId: "same" }]);
    }
  });

  it("imports a program without rows, but not a table without an Ep column", () => {
    const result = parseProgramsBase({
      tables: [
        table("Coming Soon", columns, []),
        table("Read me", [{ key: "no", name: "Note", type: "text" }], [{ _id: "n1", no: "Hello" }]),
      ],
    });
    expect(result.programs.map((p) => p.name)).toEqual(["Coming Soon"]);
    expect(result.tables.map((t) => t.name)).toEqual(["Coming Soon"]);
    expect(result.warnings).toMatchObject([{ code: "unknown_table", table: "Read me" }]);
  });

  it("lists the fields each table's columns fill", () => {
    expect(parse({}).tables[0]!.fields).toEqual([
      "release_date",
      "episode",
      "person_slug",
      "duration_min",
      "dumbbell_count",
      "tags.weight",
      "tags.theme",
    ]);
  });
});
