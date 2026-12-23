/** Looks only at what a sync would remove, never at how much it changes: the maintainer edits rows in bulk. */

import { COLUMN_MAP, WEEKLY_TABLES, type ColumnTarget } from "./config";
import type { ExistingWorkout, GuardResult, PlannedWrite, PlanOptions, SyncPlan } from "./plan";
import type { SeaTableColumnType } from "./seatable-types";
import { TAG_LABELS } from "./tag-labels";
import type { TagKind, WorkoutFields } from "./types";

const FIELD_LABELS = {
  person_slug: "trainer or guest",
  release_date: "date",
  episode: "episode number",
  duration_min: "duration",
  music_genre: "music",
  description: "description",
  format_summary: "format",
  dumbbell_count: "dumbbell count",
  prenatal: "prenatal mark",
  playlist_url: "playlist link",
  link_url: "Apple link",
  apple_id: "Apple ID",
  artwork_url: "image",
  source_notes: "notes",
} as const satisfies Partial<Record<keyof WorkoutFields, string>>;

/** Attr key -> source column. Unmapped columns come and go, so they aren't guarded. */
const ATTR_COLUMNS = new Map(
  Object.entries(COLUMN_MAP).flatMap(([column, t]) => (t.to === "attr" ? [[t.key, column] as const] : [])),
);

/** Must name fields the way filledFields does. */
export function targetFields(target: ColumnTarget, type: SeaTableColumnType): string[] {
  switch (target.to) {
    case "link":
      return ["link_url", "apple_id"];
    case "person":
      return ["person_slug"];
    case "dumbbells":
      return ["dumbbell_count", "tags.weight"];
    case "format":
      return [type === "single-select" || type === "multiple-select" ? "tags.format" : "format_summary"];
    case "tag":
      return [`tags.${target.kind}`];
    case "attr":
      return [`attrs.${target.key}`];
    case "detail":
      return [`details.${target.label}`];
    case "week_theme":
      return []; // stored on the program's episode list, not on the workout
    default:
      return [target.to];
  }
}

/** An unticked checkbox counts as empty: exports may leave it out or say false. */
function isFilled(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  return value !== null && value !== undefined && value !== "" && value !== false;
}

function filledFields(f: Partial<WorkoutFields>): Set<string> {
  const filled = new Set<string>();
  for (const key of Object.keys(FIELD_LABELS) as Array<keyof typeof FIELD_LABELS>) {
    if (isFilled(f[key])) filled.add(key);
  }
  for (const [kind, slugs] of Object.entries(f.tags ?? {})) if (isFilled(slugs)) filled.add(`tags.${kind}`);
  for (const [key, value] of Object.entries(f.attrs ?? {})) {
    if (ATTR_COLUMNS.has(key) && isFilled(value)) filled.add(`attrs.${key}`);
  }
  for (const section of f.detail_sections ?? []) filled.add(`details.${section.label}`);
  return filled;
}

function fieldLabel(field: string): string {
  const [group, name = ""] = field.split(".", 2);
  if (group === "tags") return `"${TAG_LABELS[name as TagKind] ?? name}" tags`;
  if (group === "attrs") return `"${ATTR_COLUMNS.get(name) ?? name}" value`;
  if (group === "details") return `"${name}" details`;
  return FIELD_LABELS[field as keyof typeof FIELD_LABELS] ?? field;
}

/** The export no longer names the table, so use its modality or the program name that ends its titles. */
function missingTableName(e: ExistingWorkout): string {
  const name =
    e.source_base === "weekly"
      ? Object.keys(WEEKLY_TABLES).find((table) => WEEKLY_TABLES[table]?.slug === e.modality_slug)
      : e.synced?.title?.split(" • ")[1];
  return name ?? `${e.source_base}|${e.source_table}`;
}

export function checkGuard(
  existing: ExistingWorkout[],
  writes: PlannedWrite[],
  softDeletes: SyncPlan["softDeletes"],
  options: PlanOptions,
): GuardResult {
  const reasons: string[] = [];
  const bases = new Set<string | null>(options.bases);
  const live = new Map<string, ExistingWorkout>();
  const liveByTable = new Map<string, ExistingWorkout[]>();
  const tableKey = (e: ExistingWorkout) => `${e.source_base}|${e.source_table}`;
  for (const e of existing) {
    if (e.source !== "seatable" || e.source_missing_at !== null || !bases.has(e.source_base)) continue;
    live.set(e.id, e);
    const rows = liveByTable.get(tableKey(e));
    if (rows) rows.push(e);
    else liveByTable.set(tableKey(e), [e]);
  }

  const deletedByTable = new Map<string, number>();
  for (const { id } of softDeletes) {
    const e = live.get(id);
    if (e) deletedByTable.set(tableKey(e), (deletedByTable.get(tableKey(e)) ?? 0) + 1);
  }

  // Table -> field -> number of workouts that would lose it.
  const lostByTable = new Map<string, Map<string, number>>();
  for (const w of writes) {
    const e = live.get(w.id);
    // A row that moved to another table has other columns there.
    if (!e?.synced || tableKey(e) !== `${w.parsed.key.base}|${w.parsed.key.table}`) continue;
    const next = filledFields(w.parsed.fields);
    const lost = lostByTable.get(tableKey(e)) ?? new Map<string, number>();
    lostByTable.set(tableKey(e), lost);
    for (const field of filledFields(e.synced)) if (!next.has(field)) lost.set(field, (lost.get(field) ?? 0) + 1);
  }

  const sourceTables = new Map(options.tables.map((t) => [`${t.base}|${t.id}`, t]));
  for (const [key, rows] of liveByTable) {
    const table = sourceTables.get(key);
    const total = rows.length;
    if (!table) {
      reasons.push(
        `Table "${missingTableName(rows[0]!)}" is missing from the export or was renamed: it has ${total} synced workouts.`,
      );
      continue;
    }
    if (table.parsed === 0) {
      reasons.push(`Table "${table.name}" had ${total} synced workouts and now has none.`);
      continue;
    }

    const deleted = deletedByTable.get(key) ?? 0;
    const deleteLimit = Math.max(5, Math.floor(total * 0.2));
    if (deleted > deleteLimit) {
      reasons.push(
        `Table "${table.name}": ${deleted} of ${total} workouts would be marked missing (limit ${deleteLimit}).`,
      );
    }

    const lossLimit = Math.max(10, Math.floor(total * 0.05));
    for (const [field, count] of lostByTable.get(key) ?? []) {
      const loss = `Table "${table.name}": ${count} of ${total} workouts would lose their ${fieldLabel(field)}`;
      if (!table.fields.includes(field)) reasons.push(`${loss}, because its column is gone or was renamed.`);
      else if (count > lossLimit) reasons.push(`${loss} (limit ${lossLimit}).`);
    }
  }

  const limits = options.maxSoftDeletes ?? { absolute: 25, fraction: 0.03 };
  const threshold = Math.max(limits.absolute, Math.ceil(live.size * limits.fraction));
  if (softDeletes.length > threshold) {
    reasons.push(`${softDeletes.length} workouts would be marked missing in total (limit ${threshold}).`);
  }

  return { tripped: reasons.length > 0, reasons };
}
