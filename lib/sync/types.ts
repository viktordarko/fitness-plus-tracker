/** Field names match database columns so `synced`/`overrides` stay 1:1. */

export const TAG_KINDS = [
  "theme",
  "equipment",
  "weight",
  "body_focus",
  "muscle_group",
  "move",
  "notable_pose",
  "format",
  "component",
  "style",
  "meditation_theme",
  "cooldown_theme",
  "run_type",
  "location",
  "keyword",
  "substitute",
] as const;

export type TagKind = (typeof TAG_KINDS)[number];

export type TagSlugs = Partial<Record<TagKind, string[]>>;

export interface DetailSection {
  label: string;
  body: string;
}

export type AttrValue = string | number | boolean | null;

/** Stored as `workouts.synced`. */
export interface WorkoutFields {
  modality_slug: string;
  person_slug: string | null;
  release_kind: "weekly" | "program";
  release_date: string | null;
  episode: number | null;
  title: string;
  duration_min: number | null;
  exact_duration_ms: number | null;
  music_genre: string | null;
  description: string | null;
  format_summary: string | null;
  detail_sections: DetailSection[];
  dumbbell_count: number | null;
  prenatal: boolean;
  playlist_url: string | null;
  link_url: string | null;
  apple_id: string | null;
  artwork_url: string | null;
  source_notes: string | null;
  attrs: Record<string, AttrValue>;
  tags: TagSlugs;
}

/** Keys are scalar field names, `tags.<kind>` and `attrs.<key>`. Null means the admin cleared the value. */
export type Overrides = Record<string, unknown>;

export interface SourceKey {
  base: "weekly" | "programs";
  table: string;
  rowId: string;
}

export interface PersonRef {
  slug: string;
  name: string;
  role: "trainer" | "guest" | "coach";
}

export interface ParsedWorkout {
  key: SourceKey;
  tableName: string;
  fields: WorkoutFields;
  person: PersonRef | null;
  sourceCtime: string | null;
  sourceMtime: string | null;
  raw: Record<string, unknown>;
}

export interface ParsedProgram {
  sourceTable: string;
  name: string;
  slug: string;
  modalitySlug: string;
  /** In order. Each is also a ParsedWorkout. */
  episodes: Array<{ key: SourceKey; position: number; week: number | null; weekTheme: string | null }>;
}

export interface ParseWarning {
  code:
    | "unknown_table"
    | "unknown_column"
    | "skipped_row"
    | "invalid_value"
    | "duplicate_natural_key"
    | "skipped_table_has_rows";
  table: string;
  column?: string;
  rowId?: string;
  message: string;
}

export interface TagLabel {
  kind: TagKind;
  slug: string;
  label: string;
}

export interface ParseResult {
  base: "weekly" | "programs";
  workouts: ParsedWorkout[];
  programs: ParsedProgram[];
  /** Mapped tables only. `fields` are those their columns fill (for ./guard). */
  tables: Array<{ id: string; name: string; rows: number; parsed: number; fields: string[] }>;
  tags: TagLabel[];
  people: PersonRef[];
  warnings: ParseWarning[];
}
