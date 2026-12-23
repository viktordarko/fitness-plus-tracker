"use server";

import { updateTag } from "next/cache";
import { z } from "zod";
import { adminClient, dbFailure, emptyToNull, type AdminResult } from "@/lib/admin/action";
import { tryRefreshSearchText, workoutIdsForPerson } from "@/lib/admin/search-text";
import { CATALOG_TAG } from "@/lib/supabase/catalog";

const ERRORS = {
  in_use: "This person is still in use: a workout, its source values or your edits name them.",
  not_found: "This person no longer exists. Reload the page.",
  sync_running: "A sync is running. Wait for it to finish, then try again.",
};

const personSchema = z.object({
  id: z.uuid(),
  display_name: z.string().trim().min(1, "Required").max(80),
  full_name: z.string().max(120).nullable(),
  role: z.enum(["trainer", "guest", "coach"]),
  status: z.enum(["active", "departed"]),
  bio: z.string().max(4000).nullable(),
});

export type PersonInput = z.input<typeof personSchema>;

/** The slug never changes: the sync matches on it, so these edits survive syncs. */
export async function savePerson(input: PersonInput): Promise<AdminResult<{ searchUpdated: number | null }>> {
  const admin = await adminClient();
  if (!admin.ok) return admin;
  const { supabase } = admin;
  const parsed = personSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { id, ...fields } = parsed.data;

  const { data: before, error: beforeError } = await supabase
    .from("people")
    .select("display_name")
    .eq("id", id)
    .maybeSingle();
  if (beforeError) return dbFailure(beforeError);
  if (!before) return { ok: false, error: ERRORS.not_found };

  const { error } = await supabase
    .from("people")
    .update({ ...fields, full_name: emptyToNull(fields.full_name), bio: emptyToNull(fields.bio) })
    .eq("id", id);
  if (error) return dbFailure(error);

  // Search text embeds the display name.
  const searchUpdated =
    before.display_name !== fields.display_name
      ? await tryRefreshSearchText(supabase, () => workoutIdsForPerson(supabase, id))
      : 0;
  updateTag(CATALOG_TAG);
  return { ok: true, data: { searchUpdated } };
}

/** Refused while a workout, source value or admin edit still names the person. */
export async function deleteUnusedPerson(input: { id: string }): Promise<AdminResult> {
  const admin = await adminClient();
  if (!admin.ok) return admin;
  const { supabase } = admin;
  const id = z.uuid().safeParse(input.id);
  if (!id.success) return { ok: false, error: "Invalid input." };

  const { error } = await supabase.rpc("admin_delete_unused_person", { p_id: id.data });
  if (error) return dbFailure(error, ERRORS);
  updateTag(CATALOG_TAG);
  return { ok: true, data: undefined };
}
