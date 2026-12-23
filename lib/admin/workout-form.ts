/**
 * Synced rows store only what differs from the source, so the next sync still updates fields the admin didn't touch.
 * Manual rows store every value as an override on an empty base, so the admin's values win if a sync adopts the row.
 */

import { z } from "zod";
import { computeOverrides, mergeWorkout } from "@/lib/sync/merge";
import { TAG_KINDS, type Overrides, type WorkoutFields } from "@/lib/sync/types";
import { NEW_SECTION } from "./form-state";

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .nullable()
    .transform((v) => (v && v.trim() ? v.trim() : null));
const optionalUrl = z
  .string()
  .nullable()
  .transform((v) => (v && v.trim() ? v.trim() : null))
  .refine((v) => v === null || /^https?:\/\/[^\s]+$/i.test(v), "Must be an http(s) URL");

/** Drops sections nobody filled in; the rest need a title and text. */
const detailSections = z
  .array(
    z.object({
      label: z.string().trim().max(40, "Section titles can be 40 characters at most."),
      body: z.string().trim().max(20_000, "Section text can be 20,000 characters at most."),
    }),
  )
  .max(10, "10 sections at most.")
  .transform((list) => list.filter((s) => s.body || (s.label && s.label !== NEW_SECTION.label)))
  .superRefine((list, ctx) => {
    for (const s of list) {
      if (!s.body) ctx.addIssue({ code: "custom", message: `"${s.label}" has no text. Add some or remove it.` });
      else if (!s.label) ctx.addIssue({ code: "custom", message: "Give every section a title." });
    }
  });

export const editableWorkoutSchema = z
  .object({
    modality_slug: slug,
    person_slug: slug.nullable(),
    release_kind: z.enum(["weekly", "program"]),
    release_date: z.iso.date().nullable(),
    episode: z.number().int().min(0).max(100_000).nullable(),
    title: z.string().trim().min(1, "Required").max(200),
    duration_min: z.number().int().min(1).max(240).nullable(),
    exact_duration_ms: z.number().int().positive().nullable(),
    music_genre: optionalText(80),
    description: optionalText(10_000),
    format_summary: optionalText(10_000),
    detail_sections: detailSections,
    dumbbell_count: z.number().int().min(0).max(2).nullable(),
    prenatal: z.boolean(),
    playlist_url: optionalUrl,
    link_url: optionalUrl,
    apple_id: z
      .string()
      .nullable()
      .transform((v) => (v && v.trim() ? v.trim() : null))
      .refine((v) => v === null || /^\d+$/.test(v), "Apple id is digits only"),
    artwork_url: optionalUrl,
    source_notes: optionalText(5_000),
    attrs: z.record(
      z.string().regex(/^[a-z0-9_]+$/),
      z.union([z.string().max(500), z.number(), z.boolean()], {
        error: "must be text (up to 500 characters), a number, true or false",
      }),
      {
        error: (issue) =>
          issue.code === "invalid_key" ? "keys can only use lowercase letters, digits and _" : undefined,
      },
    ),
  })
  .refine((f) => f.release_kind !== "weekly" || f.release_date !== null, {
    error: "Weekly workouts need a release date",
    path: ["release_date"],
  });

/** Messages by the form field that shows them: a field's name, "tags.<kind>", or "form" when no field does. */
export function fieldErrorsFrom(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>) {
  const errors: Record<string, string> = {};
  for (const { path, message } of issues) {
    const [group, name, item] = path.map(String);
    // The editor has no control for the exact duration.
    if (group === "fields" && name && name !== "exact_duration_ms")
      errors[name] ??= name === "attrs" && item !== undefined ? `"${item}": ${message}` : message;
    else if ((group === "tagSlugs" || group === "newTagLabels") && name) errors[`tags.${name}`] ??= message;
    else errors.form ??= message;
  }
  return errors;
}

export const EMPTY_FIELDS: WorkoutFields = {
  modality_slug: "",
  person_slug: null,
  release_kind: "weekly",
  release_date: null,
  episode: null,
  title: "",
  duration_min: null,
  exact_duration_ms: null,
  music_genre: null,
  description: null,
  format_summary: null,
  detail_sections: [],
  dumbbell_count: null,
  prenatal: false,
  playlist_url: null,
  link_url: null,
  apple_id: null,
  artwork_url: null,
  source_notes: null,
  attrs: {},
  tags: {},
};

export function normalizeTags(tags: Partial<Record<string, string[]>>): WorkoutFields["tags"] {
  const out: WorkoutFields["tags"] = {};
  for (const kind of TAG_KINDS) {
    const list = [...new Set(tags[kind] ?? [])].sort();
    if (list.length) out[kind] = list;
  }
  return out;
}

/** `synced` is the row's source snapshot, null for manual rows. */
export function planSave(
  synced: WorkoutFields | null,
  desired: WorkoutFields,
): { overrides: Overrides; effective: WorkoutFields } {
  if (!synced) {
    return { overrides: computeOverrides(EMPTY_FIELDS, desired), effective: mergeWorkout(desired, {}) };
  }
  const overrides = computeOverrides(synced, desired);
  return { overrides, effective: mergeWorkout(synced, overrides) };
}

export function withAppleIdFromLink<T extends { apple_id: string | null; link_url: string | null }>(fields: T): T {
  if (fields.apple_id || !fields.link_url) return fields;
  const match = /fitness\.apple\.com\/[a-z]{2}\/workout\/[^/?#]+\/(\d+)/i.exec(fields.link_url);
  return match ? { ...fields, apple_id: match[1] } : fields;
}
