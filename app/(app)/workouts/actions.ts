"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { sessionClaims } from "@/lib/auth";
import type { Json } from "@/lib/database.types";
import { applyBulkSchema, bulkSchema, type BulkPreview } from "@/lib/filters/bulk";
import { parseSlugs } from "@/lib/filters/hidden";
import { slug } from "@/lib/filters/workout-filter";
import { saveVisitorHidden } from "@/lib/hidden-modalities";
import { createClient } from "@/lib/supabase/server";

type Result<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

/** Every action must call this: server actions are public endpoints. Throws when Auth can't be reached. */
async function userClient() {
  const supabase = await createClient();
  return (await sessionClaims(supabase)) ? supabase : null;
}

const FRIENDLY_ERRORS: Record<string, string> = {
  not_authenticated: "Your session expired. Sign in again.",
  range_required: "Pick an episode range or a release-date range.",
  modality_required_for_episode_range: "Episode numbers restart per modality: pick a modality first.",
  future_date: "That date is in the future. Pick today or an earlier day.",
  client_key_required: "Something went wrong. Reload and try again.",
  stale_preview: "The numbers changed since the preview. Preview again before applying.",
  only_latest_action_can_be_undone: "Only your most recent bulk change can be undone.",
};

function failure(error: { message: string; code?: string }): { ok: false; error: string; code?: string } {
  const friendly = Object.hasOwn(FRIENDLY_ERRORS, error.message) ? FRIENDLY_ERRORS[error.message] : undefined;
  // Without `details`, which can quote the row: these rows hold people's notes.
  if (!friendly) console.error("Workout action failed", error.code, error.message);
  return { ok: false, error: friendly ?? "Something went wrong. Try again.", code: error.message };
}

const setDoneSchema = z.object({
  workoutId: z.uuid(),
  done: z.boolean(),
  doneOn: z.iso.date().nullable().optional(),
  replaceDate: z.boolean().optional(),
});

/** An already-done workout keeps its date, unless `replaceDate` sets it to `doneOn` (null clears it). */
export async function setDone(
  input: z.input<typeof setDoneSchema>,
): Promise<Result<{ isDone: boolean; doneOn: string | null }>> {
  const parsed = setDoneSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const supabase = await userClient();
  if (!supabase) return failure({ message: "not_authenticated" });

  const { data, error } = await supabase.rpc("set_workout_done", {
    p_workout_id: parsed.data.workoutId,
    p_done: parsed.data.done,
    p_done_on: parsed.data.doneOn ?? undefined,
    p_replace_date: parsed.data.replaceDate,
  });
  if (error) return failure(error);
  refresh();
  return { ok: true, data: { isDone: data.is_done, doneOn: data.done_on } };
}

export async function previewBulk(input: z.input<typeof bulkSchema>): Promise<Result<BulkPreview>> {
  const parsed = bulkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the form: some values are invalid." };
  const supabase = await userClient();
  if (!supabase) return failure({ message: "not_authenticated" });

  const { data, error } = await supabase.rpc("bulk_set_done", {
    p_criteria: parsed.data.criteria as Json,
    p_op: parsed.data.op,
    p_done_on: parsed.data.doneOn ?? undefined,
    p_dry_run: true,
  });
  if (error) return failure(error);
  return { ok: true, data: data as unknown as BulkPreview };
}

export async function applyBulk(
  input: z.input<typeof applyBulkSchema>,
): Promise<Result<{ actionId: number; affected: number; replayed: boolean }>> {
  const parsed = applyBulkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the form: some values are invalid." };
  const supabase = await userClient();
  if (!supabase) return failure({ message: "not_authenticated" });

  const { data, error } = await supabase.rpc("bulk_set_done", {
    p_criteria: parsed.data.criteria as Json,
    p_op: parsed.data.op,
    p_done_on: parsed.data.doneOn ?? undefined,
    p_dry_run: false,
    p_client_key: parsed.data.clientKey,
    p_expected_change_count: parsed.data.expectedChangeCount,
  });
  if (error) return failure(error);
  const result = data as { action_id: number; affected: number; replayed: boolean };
  if (result.replayed) {
    // A retry of a change that did go through: "applied" would be wrong if it was undone since.
    const { data: action, error: readError } = await supabase
      .from("bulk_actions")
      .select("undone_at")
      .eq("id", result.action_id)
      .single();
    if (readError) return failure(readError);
    if (action.undone_at) return failure({ message: "stale_preview" });
  }
  refresh();
  return { ok: true, data: { actionId: result.action_id, affected: result.affected, replayed: result.replayed } };
}

export async function undoBulk(actionId: number): Promise<Result<{ restored: number; skippedChangedSince: number }>> {
  if (!Number.isSafeInteger(actionId) || actionId < 1) return { ok: false, error: "Invalid request." };
  const supabase = await userClient();
  if (!supabase) return failure({ message: "not_authenticated" });

  const { data, error } = await supabase.rpc("undo_bulk_action", { p_action_id: actionId });
  if (error) {
    // The page's list is stale: another tab, or an undo whose answer got lost.
    if (error.message === "only_latest_action_can_be_undone") refresh();
    return failure(error);
  }
  const result = data as { restored: number; skipped_changed_since: number };
  refresh();
  return { ok: true, data: { restored: result.restored, skippedChangedSince: result.skipped_changed_since } };
}

const hideSchema = z.object({ modalities: z.array(slug).max(50), signedIn: z.boolean() });

/** `signedIn` is what the page showed: after a session ends, a member's choice must not turn into a visitor's. */
export async function hideModalities(input: z.input<typeof hideSchema>): Promise<Result<null>> {
  const parsed = hideSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const modalities = parseSlugs(parsed.data.modalities);
  if (parsed.data.signedIn) {
    const supabase = await createClient();
    const claims = await sessionClaims(supabase);
    if (!claims) return failure({ message: "not_authenticated" });
    const { error } = await supabase.from("profiles").update({ hidden_modalities: modalities }).eq("id", claims.sub);
    if (error) return failure(error);
  } else await saveVisitorHidden(modalities);
  refresh();
  return { ok: true, data: null };
}

const ratingSchema = z.object({
  workoutId: z.uuid(),
  difficulty: z.enum(["easy", "medium", "hard"]).nullable().optional(),
  thumb: z
    .union([z.literal(-1), z.literal(1)])
    .nullable()
    .optional(),
});

/** A null value clears that rating. */
export async function setRating(input: z.input<typeof ratingSchema>): Promise<Result<null>> {
  const parsed = ratingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const supabase = await userClient();
  if (!supabase) return failure({ message: "not_authenticated" });

  const { workoutId, ...values } = parsed.data;
  const patch = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));
  if (Object.keys(patch).length === 0) return { ok: true, data: null };
  // Writes only the columns sent, so is_done and done_on are kept; user_id defaults to auth.uid().
  const { error } = await supabase
    .from("user_workouts")
    .upsert({ workout_id: workoutId, ...patch }, { onConflict: "user_id,workout_id" });
  if (error) return failure(error);
  refresh();
  return { ok: true, data: null };
}

const noteSchema = z.object({
  workoutId: z.uuid(),
  body: z.string().max(20_000),
  /** updated_at of the note this edit started from, exactly as the database returned it; null for a new note. */
  expectedUpdatedAt: z.string().max(40).nullable(),
});

export type SavedNote =
  | { status: "saved"; updated_at: string | null }
  /** The note changed since `expectedUpdatedAt`: nothing was written, and `body` is the current text. */
  | { status: "conflict"; body: string; updated_at: string };

/** An empty body deletes the note. */
export async function saveNote(input: z.input<typeof noteSchema>): Promise<Result<SavedNote>> {
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Notes can be up to 20,000 characters." };
  const supabase = await userClient();
  if (!supabase) return failure({ message: "not_authenticated" });

  const { data, error } = await supabase.rpc("save_workout_note", {
    p_workout_id: parsed.data.workoutId,
    p_body: parsed.data.body.trimEnd(),
    p_expected_updated_at: parsed.data.expectedUpdatedAt ?? undefined,
  });
  if (error) return failure(error);
  const result = data as unknown as SavedNote;
  // Also clears the pages kept for the Back button, which would show the old text.
  if (result.status === "saved") refresh();
  return { ok: true, data: result };
}
