/** Everything specific to the SeaTable bases lives here, so a renamed column or a new table is only a config change. */

import type { SeaTableColumn } from "./seatable-types";
import type { TagKind } from "./types";

export const SEATABLE_SOURCES = {
  weekly: {
    label: "Weekly Workouts",
    token: "d08506897d274835bdab",
    url: "https://cloud.seatable.io/dtable/external-links/d08506897d274835bdab/",
  },
  programs: {
    label: "Fitness+ Programs",
    token: "94ac1051c96a470aacbd",
    url: "https://cloud.seatable.io/dtable/external-links/94ac1051c96a470aacbd/",
  },
} as const;

export type SourceBase = keyof typeof SEATABLE_SOURCES;

export function downloadUrl(base: SourceBase): string {
  return `https://cloud.seatable.io/dtable/external-links/${SEATABLE_SOURCES[base].token}/download-zip/`;
}

/** UI only, not stored in the database. Each family has a colour, --mod-<family> in app/globals.css. */
export type ModalityFamily = "strength" | "intensity" | "endurance" | "mind";

export interface ModalityConfig {
  slug: string;
  name: string;
  /** Used in titles: "Cooldown with Jonelle". */
  titleName: string;
  kind: "video" | "audio" | "meditation";
  healthkitActivityType: string | null;
  hasTrainer: boolean;
  sort: number;
  family: ModalityFamily;
}

/** By SeaTable table name. Unlisted tables are reported as warnings. */
export const WEEKLY_TABLES: Record<string, ModalityConfig> = {
  Strength: {
    slug: "strength",
    name: "Strength",
    titleName: "Strength",
    kind: "video",
    healthkitActivityType: "functionalStrengthTraining",
    hasTrainer: true,
    sort: 1,
    family: "strength",
  },
  Core: {
    slug: "core",
    name: "Core",
    titleName: "Core",
    kind: "video",
    healthkitActivityType: "coreTraining",
    hasTrainer: true,
    sort: 2,
    family: "strength",
  },
  HIIT: {
    slug: "hiit",
    name: "HIIT",
    titleName: "HIIT",
    kind: "video",
    healthkitActivityType: "highIntensityIntervalTraining",
    hasTrainer: true,
    sort: 3,
    family: "intensity",
  },
  Yoga: {
    slug: "yoga",
    name: "Yoga",
    titleName: "Yoga",
    kind: "video",
    healthkitActivityType: "yoga",
    hasTrainer: true,
    sort: 4,
    family: "mind",
  },
  Pilates: {
    slug: "pilates",
    name: "Pilates",
    titleName: "Pilates",
    kind: "video",
    healthkitActivityType: "pilates",
    hasTrainer: true,
    sort: 5,
    family: "mind",
  },
  Dance: {
    slug: "dance",
    name: "Dance",
    titleName: "Dance",
    kind: "video",
    healthkitActivityType: "cardioDance",
    hasTrainer: true,
    sort: 6,
    family: "intensity",
  },
  Kickboxing: {
    slug: "kickboxing",
    name: "Kickboxing",
    titleName: "Kickboxing",
    kind: "video",
    healthkitActivityType: "kickboxing",
    hasTrainer: true,
    sort: 7,
    family: "intensity",
  },
  Cycling: {
    slug: "cycling",
    name: "Cycling",
    titleName: "Cycling",
    kind: "video",
    healthkitActivityType: "cycling",
    hasTrainer: true,
    sort: 8,
    family: "endurance",
  },
  Treadmill: {
    slug: "treadmill",
    name: "Treadmill",
    titleName: "Treadmill",
    kind: "video",
    healthkitActivityType: "running",
    hasTrainer: true,
    sort: 9,
    family: "endurance",
  },
  Rowing: {
    slug: "rowing",
    name: "Rowing",
    titleName: "Rowing",
    kind: "video",
    healthkitActivityType: "rowing",
    hasTrainer: true,
    sort: 10,
    family: "endurance",
  },
  "Mindful Cooldown": {
    slug: "mindful-cooldown",
    name: "Mindful Cooldown",
    titleName: "Cooldown",
    kind: "video",
    healthkitActivityType: "cooldown",
    hasTrainer: true,
    sort: 11,
    family: "mind",
  },
  Meditation: {
    slug: "meditation",
    name: "Meditation",
    titleName: "Meditation",
    kind: "meditation",
    healthkitActivityType: null,
    hasTrainer: true,
    sort: 12,
    family: "mind",
  },
  "Time to Walk": {
    slug: "time-to-walk",
    name: "Time to Walk",
    titleName: "Time to Walk",
    kind: "audio",
    healthkitActivityType: "walking",
    hasTrainer: false,
    sort: 13,
    family: "endurance",
  },
  "Time to Run": {
    slug: "time-to-run",
    name: "Time to Run",
    titleName: "Time to Run",
    kind: "audio",
    healthkitActivityType: "running",
    hasTrainer: true,
    sort: 14,
    family: "endurance",
  },
};

/**
 * Deliberately not imported: not workouts, stale, or placeholders. Gym Strength is Fitness+'s generator of personal
 * plans: its table lists the exercises, and there are no episodes to track.
 */
export const SKIPPED_WEEKLY_TABLES = new Set([
  "FAQ",
  "Trainer Tips",
  "Unavailable Workouts",
  "Missing Workouts",
  "Gym Strength",
]);

/** `table|column|option id`: options deleted in the source while rows still use them. Their names are gone for good. */
export const DELETED_OPTIONS = new Set(["Yoga|Notable Poses|129890", "Yoga|Notable Poses|71892"]);

/** Modality slug by table name (each table is one program), for programs that aren't Strength. */
export const PROGRAM_MODALITY: Record<string, string> = {};
export const DEFAULT_PROGRAM_MODALITY = "strength";

/** Formulas, duplicates and the maintainer's experiments. */
export const IGNORED_COLUMN_PATTERN = /\(copy\)|^\s*(test\b|~|ignore|wip)/i;
export const IGNORED_COLUMNS = new Set([
  "Workout Type",
  "Name",
  "Preview",
  "Duration (Floor)",
  "Total Time",
  "Sep",
  "Type",
]);

/** Shared with the fixture generator (scripts/seatable-sync.ts), so fixtures keep every cell the parser reads. */
export function isIgnoredColumn(column: Pick<SeaTableColumn, "name" | "type">): boolean {
  return (
    IGNORED_COLUMNS.has(column.name) ||
    IGNORED_COLUMN_PATTERN.test(column.name) ||
    column.type === "formula" ||
    column.type === "link-formula"
  );
}

export type ColumnTarget =
  | { to: "release_date" }
  | { to: "duration_min" }
  | { to: "person"; role: "trainer" | "guest" | "coach" }
  | { to: "episode" }
  | { to: "music_genre" }
  | { to: "description" }
  | { to: "link" }
  | { to: "playlist_url" }
  | { to: "artwork_url" }
  | { to: "source_notes" }
  | { to: "prenatal" }
  | { to: "dumbbells" }
  /** Text columns become format_summary; select columns become `format` tags. */
  | { to: "format" }
  | { to: "tag"; kind: TagKind; prefix?: string }
  | { to: "detail"; label: string }
  | { to: "attr"; key: string; as?: "number" | "boolean" | "text" | "minutes" }
  | { to: "week_theme" };

/** By column name. Per-table entries win over these. */
export const COLUMN_MAP: Record<string, ColumnTarget> = {
  Date: { to: "release_date" },
  Duration: { to: "duration_min" },
  Trainer: { to: "person", role: "trainer" },
  Guest: { to: "person", role: "guest" },
  Ep: { to: "episode" },
  Music: { to: "music_genre" },
  Description: { to: "description" },
  Link: { to: "link" },
  Playlist: { to: "playlist_url" },
  Img: { to: "artwork_url" },
  Notes: { to: "source_notes" },
  Prenatal: { to: "prenatal" },
  Dumbbells: { to: "dumbbells" },
  Format: { to: "format" },
  "Routine Format": { to: "tag", kind: "format" },
  "Body Focus": { to: "tag", kind: "body_focus" },
  "Muscle Groups": { to: "tag", kind: "muscle_group" },
  "Other Muscle Groups": { to: "tag", kind: "muscle_group" },
  Equipment: { to: "tag", kind: "equipment" },
  "Resistance Band": { to: "tag", kind: "weight", prefix: "Band " },
  "Types of Moves": { to: "tag", kind: "move" },
  Moves: { to: "tag", kind: "move" },
  "Types of Poses": { to: "tag", kind: "move" },
  Strikes: { to: "tag", kind: "move" },
  "Floor Exercises": { to: "tag", kind: "move" },
  "Strength Exercises": { to: "tag", kind: "move" },
  "Conditioning Exercises": { to: "tag", kind: "move" },
  "Stretches (General)": { to: "tag", kind: "move" },
  "Notable Poses": { to: "tag", kind: "notable_pose" },
  Components: { to: "tag", kind: "component" },
  Theme: { to: "tag", kind: "theme" },
  "Topic/Theme": { to: "tag", kind: "theme" },
  "Meditation Theme": { to: "tag", kind: "meditation_theme" },
  "Cooldown Theme": { to: "tag", kind: "cooldown_theme" },
  "Flow Style": { to: "tag", kind: "style" },
  "Practice Type": { to: "tag", kind: "style" },
  "Run Type": { to: "tag", kind: "run_type" },
  "Location Tags": { to: "tag", kind: "location" },
  Keywords: { to: "tag", kind: "keyword" },
  Substitute: { to: "tag", kind: "substitute" },
  "Detailed Moves": { to: "detail", label: "Moves" },
  "Format Details": { to: "detail", label: "Format" },
  "Workout Details": { to: "detail", label: "Workout" },
  Stretches: { to: "detail", label: "Stretches" },
  Hills: { to: "attr", key: "hills", as: "boolean" },
  Location: { to: "attr", key: "location", as: "text" },
  Season: { to: "attr", key: "season", as: "number" },
  Time: { to: "attr", key: "length_min", as: "minutes" },
  "Podcast Availability": { to: "attr", key: "podcast_available", as: "boolean" },
};

export const TABLE_COLUMN_MAP: Record<string, Record<string, ColumnTarget>> = {
  // Meditation's Theme is the meditation topic (Calm, Sleep...), not an event theme.
  Meditation: { Theme: { to: "tag", kind: "meditation_theme" } },
  "Time to Run": { Trainer: { to: "person", role: "coach" } },
};

export const PROGRAM_COLUMN_MAP: Record<string, ColumnTarget> = {
  Theme: { to: "week_theme" },
};

export const NON_PERSON_VALUES = new Set(["Season Highlights", "Guest Trainer"]);

/** From the source's FAQ; the data doesn't carry it. Only for new people, so admin edits win. */
export const PEOPLE_DEFAULTS: Record<string, { status?: "active" | "departed" }> = {
  Amir: { status: "departed" },
  Betina: { status: "departed" },
  Dustin: { status: "departed" },
};

/** Known spelling variants in the source. Admin merges add more in the tag_aliases table. */
export const DEFAULT_TAG_ALIASES: Array<{ kind: TagKind; value: string; canonical: string; label: string }> = [
  { kind: "theme", value: "Holidays", canonical: "holiday", label: "Holiday" },
  {
    kind: "theme",
    value: "Asian-Pacific Heritage Month",
    canonical: "asian-pacific-american-heritage-month",
    label: "Asian Pacific American Heritage Month",
  },
  {
    kind: "theme",
    value: "Asian Pacific Heritage Month",
    canonical: "asian-pacific-american-heritage-month",
    label: "Asian Pacific American Heritage Month",
  },
  {
    kind: "theme",
    value: "Asian-Pacific American Heritage Month",
    canonical: "asian-pacific-american-heritage-month",
    label: "Asian Pacific American Heritage Month",
  },
  { kind: "theme", value: "Veteran's Day", canonical: "veterans-day", label: "Veterans Day" },
  { kind: "weight", value: "h", canonical: "heavy", label: "Heavy" },
  { kind: "move", value: "Pushup", canonical: "push-up", label: "Push-Up" },
  { kind: "move", value: "Pushups", canonical: "push-up", label: "Push-Up" },
  { kind: "move", value: "Push-Ups", canonical: "push-up", label: "Push-Up" },
  { kind: "move", value: "Burpees", canonical: "burpee", label: "Burpee" },
  { kind: "move", value: "Situps", canonical: "sit-up", label: "Sit-Up" },
  { kind: "move", value: "Sit-Ups", canonical: "sit-up", label: "Sit-Up" },
];

export const DURATION_PATTERN = /^\s*(\d{1,3})\s*min/i;
