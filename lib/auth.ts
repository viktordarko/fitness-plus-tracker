import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { AUTH_OUTAGE_HEADER, isAuthOutage } from "@/lib/auth-outage";
import type { Database } from "@/lib/database.types";
import { dbError } from "@/lib/db-error";
import { parseSlugs } from "@/lib/filters/hidden";
import { createClient } from "@/lib/supabase/server";

export interface Viewer {
  id: string;
  email: string | null;
  role: "user" | "admin";
  displayName: string;
  hiddenModalities: string[];
}

/** Null when signed out. Throws when Supabase Auth can't say, which the proxy may already have found out. */
export async function sessionClaims(supabase: SupabaseClient<Database>) {
  if ((await headers()).has(AUTH_OUTAGE_HEADER)) throw new Error("Couldn't verify the session");
  const { data, error } = await supabase.auth.getClaims();
  if (isAuthOutage(error)) throw new Error("Couldn't verify the session", { cause: error });
  return data?.claims?.sub ? data.claims : null;
}

/** Throws on a failed lookup, which must not turn a member into a visitor or an admin into a user. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const supabase = await createClient();
  const claims = await sessionClaims(supabase);
  if (!claims) return null;
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role, display_name, hidden_modalities")
    .eq("id", claims.sub)
    .maybeSingle();
  if (error) throw dbError(error, "Couldn't load the profile");
  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    role: profile?.role ?? "user",
    displayName: profile?.display_name ?? "You",
    hiddenModalities: parseSlugs(profile?.hidden_modalities),
  };
});

export async function requireViewer(next?: string): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  return viewer;
}

export async function requireAdmin(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (viewer.role !== "admin") notFound();
  return viewer;
}
