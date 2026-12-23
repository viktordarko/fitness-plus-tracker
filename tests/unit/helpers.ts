import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PlanOptions } from "@/lib/sync/plan";
import type { SeaTableColumn, SeaTableContent, SeaTableRow, SeaTableTable } from "@/lib/sync/seatable-types";
import type { ParsedWorkout, WorkoutFields } from "@/lib/sync/types";

export function loadFixture(base: "weekly" | "programs"): SeaTableContent {
  return JSON.parse(
    readFileSync(join(__dirname, "..", "fixtures", "seatable", `${base}.json`), "utf8"),
  ) as SeaTableContent;
}

export function select(
  key: string,
  name: string,
  type: "single-select" | "multiple-select",
  names: string[],
): SeaTableColumn {
  return { key, name, type, data: { options: names.map((n, i) => ({ id: `o_${key}_${i}`, name: n })) } };
}

export function optionId(column: SeaTableColumn, name: string): string {
  const option = column.data?.options?.find((o) => o.name === name);
  if (!option) throw new Error(`No option ${name} in ${column.name}`);
  return option.id;
}

export function table(name: string, columns: SeaTableColumn[], rows: SeaTableRow[], id = `t_${name}`): SeaTableTable {
  return { _id: id, name, columns, rows };
}

export function fields(overrides: Partial<WorkoutFields> = {}): WorkoutFields {
  return {
    modality_slug: "strength",
    person_slug: "kyle",
    release_kind: "weekly",
    release_date: "2026-11-30",
    episode: 100,
    title: "Strength with Kyle",
    duration_min: 30,
    exact_duration_ms: null,
    music_genre: "Hip Hop/R&B",
    description: "Full body.",
    format_summary: null,
    detail_sections: [],
    dumbbell_count: 2,
    prenatal: false,
    playlist_url: null,
    link_url: null,
    apple_id: null,
    artwork_url: null,
    source_notes: null,
    attrs: {},
    tags: { body_focus: ["full-body"] },
    ...overrides,
  };
}

export function parsed(rowId: string, f: Partial<WorkoutFields> = {}, tableId = "t_strength"): ParsedWorkout {
  return {
    key: { base: "weekly", table: tableId, rowId },
    tableName: "Strength",
    fields: fields(f),
    person: null,
    sourceCtime: null,
    sourceMtime: null,
    raw: {},
  };
}

/** Lists every column that fields() fills, so the guard sees none missing. */
export function strengthTable(over: Partial<PlanOptions["tables"][number]> = {}): PlanOptions["tables"][number] {
  return {
    base: "weekly",
    id: "t_strength",
    name: "Strength",
    parsed: 1000,
    fields: [
      "person_slug",
      "release_date",
      "episode",
      "duration_min",
      "music_genre",
      "description",
      "link_url",
      "apple_id",
      "dumbbell_count",
      "tags.weight",
      "tags.body_focus",
      "details.Moves",
    ],
    ...over,
  };
}
