"use server";

import { updateTag } from "next/cache";
import { z } from "zod";
import { adminClient, dbFailure, type AdminResult } from "@/lib/admin/action";
import { tryRefreshSearchText, workoutIdsForTag } from "@/lib/admin/search-text";
import { CATALOG_TAG } from "@/lib/supabase/catalog";
import { TAG_KINDS } from "@/lib/sync/types";

const ERRORS = {
  invalid_merge: "Pick a different tag of the same kind.",
  not_found: "That tag no longer exists. Reload the page.",
  in_use: "This tag is still in use. Merge it instead.",
  has_aliases: "Remove its aliases first: they say which source spellings map to this tag.",
  sync_running: "A sync is running. Wait for it to finish, then try again.",
};

const renameSchema = z.object({ id: z.uuid(), label: z.string().trim().min(1, "Label required").max(80) });

/** The slug stays: the sync matches on it, so the rename survives syncs. */
export async function renameTag(
  input: z.input<typeof renameSchema>,
): Promise<AdminResult<{ searchUpdated: number | null }>> {
  const admin = await adminClient();
  if (!admin.ok) return admin;
  const { supabase } = admin;
  const parsed = renameSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const { data, error } = await supabase
    .from("tags")
    .update({ label: parsed.data.label })
    .eq("id", parsed.data.id)
    .select("id");
  if (error) return dbFailure(error);
  if (!data?.length) return { ok: false, error: ERRORS.not_found };
  const searchUpdated = await tryRefreshSearchText(supabase, () => workoutIdsForTag(supabase, parsed.data.id));
  updateTag(CATALOG_TAG);
  return { ok: true, data: { searchUpdated } };
}

const mergeSchema = z.object({ fromId: z.uuid(), intoLabel: z.string().trim().min(1, "Pick the tag to keep").max(80) });

/** The old spelling becomes an alias, so later syncs map it too. */
export async function mergeTag(
  input: z.input<typeof mergeSchema>,
): Promise<AdminResult<{ moved: number; into: string; searchUpdated: number | null }>> {
  const admin = await adminClient();
  if (!admin.ok) return admin;
  const { supabase } = admin;
  const parsed = mergeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const { data: from, error: fromError } = await supabase
    .from("tags")
    .select("id, kind")
    .eq("id", parsed.data.fromId)
    .maybeSingle();
  if (fromError) return dbFailure(fromError);
  if (!from) return { ok: false, error: ERRORS.not_found };
  // Labels are not unique within a kind, so require exactly one match.
  const { data: targets, error: targetsError } = await supabase
    .from("tags")
    .select("id, label")
    .eq("kind", from.kind)
    .ilike("label", parsed.data.intoLabel.replace(/[%_\\]/g, "\\$&"));
  if (targetsError) return dbFailure(targetsError);
  const [into, ...others] = targets ?? [];
  if (!into) return { ok: false, error: `No ${from.kind.replace("_", " ")} tag called "${parsed.data.intoLabel}".` };
  if (others.length > 0)
    return { ok: false, error: `Several tags are called "${parsed.data.intoLabel}". Rename one first.` };

  const { data, error } = await supabase.rpc("admin_merge_tags", { p_from: from.id, p_into: into.id });
  if (error) return dbFailure(error, ERRORS);
  const moved = (data as { moved_links?: number } | null)?.moved_links ?? 0;
  const searchUpdated = await tryRefreshSearchText(supabase, () => workoutIdsForTag(supabase, into.id));
  updateTag(CATALOG_TAG);
  return { ok: true, data: { moved, into: into.label, searchUpdated } };
}

const aliasSchema = z.object({
  tagId: z.uuid(),
  value: z.string().trim().min(1, "Type the spelling to map").max(200),
});

export async function addAlias(input: z.input<typeof aliasSchema>): Promise<AdminResult> {
  const admin = await adminClient();
  if (!admin.ok) return admin;
  const { supabase } = admin;
  const parsed = aliasSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const { data: tag, error: tagError } = await supabase
    .from("tags")
    .select("id, kind")
    .eq("id", parsed.data.tagId)
    .maybeSingle();
  if (tagError) return dbFailure(tagError);
  if (!tag) return { ok: false, error: ERRORS.not_found };
  const sourceValue = parsed.data.value.toLowerCase();
  const { data: existing, error: existingError } = await supabase
    .from("tag_aliases")
    .select("tag_id, tags!inner(label)")
    .eq("kind", tag.kind)
    .eq("source_value", sourceValue)
    .maybeSingle();
  if (existingError) return dbFailure(existingError);
  if (existing) {
    return existing.tag_id === tag.id
      ? { ok: true, data: undefined }
      : { ok: false, error: `"${sourceValue}" already maps to ${existing.tags.label}. Remove it there first.` };
  }
  const { error } = await supabase
    .from("tag_aliases")
    .insert({ kind: tag.kind, source_value: sourceValue, tag_id: tag.id });
  if (error) return dbFailure(error);
  updateTag(CATALOG_TAG);
  return { ok: true, data: undefined };
}

const removeAliasSchema = z.object({ kind: z.enum(TAG_KINDS), value: z.string().min(1).max(200) });

export async function removeAlias(input: z.input<typeof removeAliasSchema>): Promise<AdminResult> {
  const admin = await adminClient();
  if (!admin.ok) return admin;
  const { supabase } = admin;
  const parsed = removeAliasSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input." };
  const { error } = await supabase
    .from("tag_aliases")
    .delete()
    .eq("kind", parsed.data.kind)
    .eq("source_value", parsed.data.value);
  if (error) return dbFailure(error);
  updateTag(CATALOG_TAG);
  return { ok: true, data: undefined };
}

/** Refused while a workout, alias, source value or admin edit still names the tag. */
export async function deleteUnusedTag(input: { id: string }): Promise<AdminResult> {
  const admin = await adminClient();
  if (!admin.ok) return admin;
  const { supabase } = admin;
  const id = z.uuid().safeParse(input.id);
  if (!id.success) return { ok: false, error: "Invalid input." };

  const { error } = await supabase.rpc("admin_delete_unused_tag", { p_id: id.data });
  if (error) return dbFailure(error, ERRORS);
  updateTag(CATALOG_TAG);
  return { ok: true, data: undefined };
}
