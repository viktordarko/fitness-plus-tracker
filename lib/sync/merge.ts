/** Admin overrides on top of synced values, for the sync and the admin editor. Key format: `Overrides` in ./types. */

import { jsonEqual } from "./normalize";
import { TAG_KINDS, type Overrides, type TagKind, type WorkoutFields } from "./types";

const SCALAR_FIELDS = [
  "modality_slug",
  "person_slug",
  "release_kind",
  "release_date",
  "episode",
  "title",
  "duration_min",
  "exact_duration_ms",
  "music_genre",
  "description",
  "format_summary",
  "detail_sections",
  "dumbbell_count",
  "prenatal",
  "playlist_url",
  "link_url",
  "apple_id",
  "artwork_url",
  "source_notes",
] as const satisfies ReadonlyArray<keyof WorkoutFields>;

const SCALAR_SET = new Set<string>(SCALAR_FIELDS);
const TAG_SET = new Set<string>(TAG_KINDS);

/** A null override on these falls back to the synced value. */
const NOT_NULLABLE = new Set(["modality_slug", "release_kind", "title", "prenatal", "detail_sections"]);

export function isValidOverrideKey(key: string): boolean {
  if (SCALAR_SET.has(key)) return true;
  if (key.startsWith("tags.")) return TAG_SET.has(key.slice(5));
  if (key.startsWith("attrs.")) return /^[a-z0-9_]+$/.test(key.slice(6));
  return false;
}

export function mergeWorkout(synced: WorkoutFields, overrides: Overrides | null | undefined): WorkoutFields {
  const out: WorkoutFields = {
    ...synced,
    attrs: { ...synced.attrs },
    tags: { ...synced.tags },
    detail_sections: [...synced.detail_sections],
  };
  if (!overrides) return out;
  for (const [key, value] of Object.entries(overrides)) {
    if (!isValidOverrideKey(key)) continue;
    if (key.startsWith("tags.")) {
      const kind = key.slice(5) as TagKind;
      const list = Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
      out.tags[kind] = [...new Set(list)].sort();
    } else if (key.startsWith("attrs.")) {
      const attr = key.slice(6);
      if (value === null) delete out.attrs[attr];
      else if (["string", "number", "boolean"].includes(typeof value))
        out.attrs[attr] = value as string | number | boolean;
    } else {
      if (value === null && NOT_NULLABLE.has(key)) continue;
      (out as unknown as Record<string, unknown>)[key] = value;
    }
  }
  // Drop empty tag lists so "no tags" has one representation.
  for (const kind of Object.keys(out.tags) as TagKind[]) {
    if (!out.tags[kind] || out.tags[kind].length === 0) delete out.tags[kind];
  }
  return out;
}

export function computeOverrides(synced: WorkoutFields, desired: WorkoutFields): Overrides {
  const overrides: Overrides = {};
  for (const field of SCALAR_FIELDS) {
    if (!jsonEqual(synced[field] ?? null, desired[field] ?? null)) overrides[field] = desired[field] ?? null;
  }
  for (const kind of TAG_KINDS) {
    const a = [...(synced.tags[kind] ?? [])].sort();
    const b = [...(desired.tags[kind] ?? [])].sort();
    if (!jsonEqual(a, b)) overrides[`tags.${kind}`] = b;
  }
  const attrKeys = new Set([...Object.keys(synced.attrs), ...Object.keys(desired.attrs)]);
  for (const key of attrKeys) {
    const a = synced.attrs[key] ?? null;
    const b = desired.attrs[key] ?? null;
    if (!jsonEqual(a, b)) overrides[`attrs.${key}`] = b;
  }
  return overrides;
}

/** Overrides whose synced value changed between two syncs, for the admin to re-check. */
export function conflictingOverrides(
  previous: WorkoutFields | null,
  next: WorkoutFields,
  overrides: Overrides | null | undefined,
): Array<{ key: string; previous: unknown; next: unknown; override: unknown }> {
  if (!previous || !overrides) return [];
  const conflicts: Array<{ key: string; previous: unknown; next: unknown; override: unknown }> = [];
  for (const [key, override] of Object.entries(overrides)) {
    const before = readField(previous, key);
    const after = readField(next, key);
    if (!jsonEqual(before, after)) conflicts.push({ key, previous: before, next: after, override });
  }
  return conflicts;
}

export function readField(fields: WorkoutFields, key: string): unknown {
  if (key.startsWith("tags.")) return [...(fields.tags[key.slice(5) as TagKind] ?? [])].sort();
  if (key.startsWith("attrs.")) return fields.attrs[key.slice(6)] ?? null;
  return (fields as unknown as Record<string, unknown>)[key] ?? null;
}

export function changedFields(previous: WorkoutFields | null, next: WorkoutFields): string[] {
  if (!previous) return [];
  const keys = new Set<string>(SCALAR_FIELDS);
  for (const kind of TAG_KINDS) keys.add(`tags.${kind}`);
  for (const key of new Set([...Object.keys(previous.attrs ?? {}), ...Object.keys(next.attrs)]))
    keys.add(`attrs.${key}`);
  return [...keys].filter((key) => !jsonEqual(readField(previous, key), readField(next, key))).sort();
}
