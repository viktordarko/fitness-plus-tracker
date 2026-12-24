"use server";

import { refresh, updateTag } from "next/cache";
import { z } from "zod";
import { adminClient, dbFailure, type AdminResult } from "@/lib/admin/action";
import {
  editableWorkoutSchema,
  fieldErrorsFrom,
  normalizeTags,
  planSave,
  withAppleIdFromLink,
} from "@/lib/admin/workout-form";
import type { Json } from "@/lib/database.types";
import { dbError } from "@/lib/db-error";
import { CATALOG_TAG } from "@/lib/supabase/catalog";
import { loadAliases, loadRefMaps } from "@/lib/sync/apply";
import { slugify } from "@/lib/sync/normalize";
import { createTagResolver } from "@/lib/sync/parse";
import { tagKey, toColumns } from "@/lib/sync/rows";
import { TAG_KINDS, type TagKind, type WorkoutFields } from "@/lib/sync/types";
import { loadEditorRow } from "./data";

const saveSchema = z.object({
  id: z.uuid().nullable(),
  fields: editableWorkoutSchema,
  /** Existing tags go by slug because labels are not unique. */
  tagSlugs: z.partialRecord(
    z.enum(TAG_KINDS),
    z
      .array(
        z
          .string()
          .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
          .max(120),
      )
      .max(200),
  ),
  /** Typed text that matched no tag label. */
  newTagLabels: z.partialRecord(z.enum(TAG_KINDS), z.array(z.string().trim().min(1).max(80)).max(100)),
  archived: z.boolean(),
  /** updated_at of the row the form was filled from; null for a new workout. */
  expectedUpdatedAt: z.iso.datetime({ offset: true }).nullable(),
});

export type SaveWorkoutInput = z.input<typeof saveSchema>;
export type SaveWorkoutResult =
  | { ok: false; error: string; fieldErrors?: Record<string, string> }
  | { ok: true; id: string };

const ERRORS = {
  stale_edit:
    "This workout changed since you opened the page (a sync, another tab or a tag merge). What you typed is still here: copy what you need, reload the page, then make your changes again.",
  not_found: "This workout no longer exists.",
};

export async function saveWorkout(input: SaveWorkoutInput): Promise<SaveWorkoutResult> {
  const admin = await adminClient();
  if (!admin.ok) return admin;
  const { supabase } = admin;

  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    const { form, ...fieldErrors } = fieldErrorsFrom(parsed.error.issues);
    return { ok: false, error: form ?? "Fix the highlighted fields.", fieldErrors };
  }
  const { id, archived, expectedUpdatedAt } = parsed.data;

  const row = id ? await loadEditorRow(id) : null;
  if (id && !row) return { ok: false, error: ERRORS.not_found };
  // admin_save_workout checks again; failing early avoids creating tags for a refused save.
  if (row && row.updatedAt !== expectedUpdatedAt) return { ok: false, error: ERRORS.stale_edit };

  let maps = await loadRefMaps(supabase);
  const tagSlugs: Partial<Record<TagKind, string[]>> = {};
  for (const [kind, slugs] of Object.entries(parsed.data.tagSlugs) as Array<[TagKind, string[]]>) {
    for (const slug of slugs) {
      if (!maps.tags.has(tagKey(kind, slug)))
        return {
          ok: false,
          error: `The ${kind.replace("_", " ")} tag "${slug}" no longer exists. Remove it and save again.`,
        };
      (tagSlugs[kind] ??= []).push(slug);
    }
  }

  // Typed text resolves through aliases first, then by its slug; unknown tags are created.
  const newTags: Array<{ kind: TagKind; slug: string; label: string }> = [];
  const typed = Object.entries(parsed.data.newTagLabels) as Array<[TagKind, string[]]>;
  if (typed.some(([, labels]) => labels.length > 0)) {
    const resolver = createTagResolver(await loadAliases(supabase));
    for (const [kind, labels] of typed) {
      for (const label of labels) {
        const hit = resolver.resolve(kind, label) ?? { slug: slugify(label), label };
        if (!hit.slug) continue;
        (tagSlugs[kind] ??= []).push(hit.slug);
        if (!maps.tags.has(tagKey(kind, hit.slug))) newTags.push({ kind, slug: hit.slug, label: hit.label });
      }
    }
  }
  if (newTags.length) {
    const { error } = await supabase.from("tags").upsert(newTags, { onConflict: "kind,slug", ignoreDuplicates: true });
    if (error) return dbFailure(dbError(error, "Couldn't create tags"));
    maps = await loadRefMaps(supabase);
  }

  // On a synced row, fill the Apple id from the link only when the admin changed either one: the sync may have given
  // that id to another row, and refilling it would make this row unsaveable.
  const fields = parsed.data.fields;
  const touchedAppleId =
    !row ||
    row.source === "manual" ||
    fields.link_url !== row.effective.link_url ||
    fields.apple_id !== row.effective.apple_id;
  // Untouched: use the source's id, even when the column is empty, so no apple_id override is created.
  const untouchedAppleId = row?.synced && !("apple_id" in row.overrides) ? row.synced.apple_id : fields.apple_id;
  const desired: WorkoutFields = {
    ...(touchedAppleId ? withAppleIdFromLink(fields) : { ...fields, apple_id: untouchedAppleId }),
    tags: normalizeTags(tagSlugs),
  };
  const { overrides, effective } = planSave(row?.synced ?? null, desired);
  const { columns, problems } = toColumns(effective, maps);
  if (!columns || problems.length) return { ok: false, error: problems.join("; ") || "Unknown modality." };

  const { tag_ids: tagIds, ...columnValues } = columns;
  // Like the sync, leave a source Apple id empty when another workout has it. One the admin set still fails below.
  if (columnValues.apple_id && !("apple_id" in overrides)) {
    const { data: owner, error: ownerError } = await supabase
      .from("workouts")
      .select("id")
      .eq("apple_id", columnValues.apple_id)
      .neq("id", id ?? "00000000-0000-0000-0000-000000000000")
      .maybeSingle();
    if (ownerError) return dbFailure(ownerError);
    if (owner) columnValues.apple_id = null;
  }
  const { data: savedId, error } = await supabase.rpc("admin_save_workout", {
    // null creates a manual workout (the generated type lacks the null).
    p_id: id as string,
    p_columns: columnValues as unknown as Json,
    p_overrides: overrides as Json,
    p_tag_ids: tagIds,
    p_archived: archived,
    p_expected_updated_at: expectedUpdatedAt ?? undefined,
  });
  if (error) {
    if (error.code === "23505" && /apple_id/.test(error.message))
      return { ok: false, error: "Another workout already has this Apple id." };
    return dbFailure(error, ERRORS);
  }
  updateTag(CATALOG_TAG);
  return { ok: true, id: savedId };
}

const decisionSchema = z.object({ id: z.uuid(), decision: z.enum(["keep", "hide", "delete"]) });

/** What to do with a workout that left the source. A row that the sync has restored meanwhile is refused. */
export async function decideGoneWorkout(input: z.input<typeof decisionSchema>): Promise<AdminResult> {
  const admin = await adminClient();
  if (!admin.ok) return admin;
  const { supabase } = admin;
  const parsed = decisionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input." };
  const { id, decision } = parsed.data;

  const workouts = supabase.from("workouts");
  const change =
    decision === "delete"
      ? workouts.delete()
      : workouts.update({
          source_missing_reviewed_at: new Date().toISOString(),
          ...(decision === "hide" && { archived: true }),
        });
  const { data, error } = await change.eq("id", id).not("source_missing_at", "is", null).select("id");
  // Everything a person records about a workout blocks its deletion.
  if (error?.code === "23503")
    return {
      ok: false,
      error: "Somebody ticked, rated or wrote about this workout. Hide it instead.",
    };
  if (error) return dbFailure(error);
  if (!data.length)
    return { ok: false, error: "This workout is back in the source or already deleted. Reload the page." };
  if (decision === "keep") refresh();
  else updateTag(CATALOG_TAG);
  return { ok: true, data: undefined };
}
