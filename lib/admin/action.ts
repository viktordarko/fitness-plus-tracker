import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getViewer } from "@/lib/auth";
import type { Database } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";

export type AdminFailure = { ok: false; error: string };
export type AdminResult<T = undefined> = { ok: true; data: T } | AdminFailure;

const NOT_ADMIN = "Only admins can change the catalog.";

/** Server actions are public endpoints, so every admin action must start here. */
export async function adminClient(): Promise<{ ok: true; supabase: SupabaseClient<Database> } | AdminFailure> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Your session expired. Sign in again." };
  if (viewer.role !== "admin") return { ok: false, error: NOT_ADMIN };
  return { ok: true, supabase: await createClient() };
}

/** `messages` maps the error names a database function raises to text; other errors keep their own and are logged. */
export function dbFailure(error: { message: string }, messages: Record<string, string> = {}): AdminFailure {
  const known: Record<string, string> = { not_admin: NOT_ADMIN, ...messages };
  if (Object.hasOwn(known, error.message)) return { ok: false, error: known[error.message]! };
  console.error("Admin action failed", error);
  return { ok: false, error: error.message };
}

export function emptyToNull(value: string | null | undefined): string | null {
  const v = value?.trim();
  return v ? v : null;
}
