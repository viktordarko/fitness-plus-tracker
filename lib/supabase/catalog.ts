import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Viewer } from "@/lib/auth";
import type { Database } from "@/lib/database.types";
import { publicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

/** Clear it (`updateTag`, `revalidateTag`) after a write to the catalog. */
export const CATALOG_TAG = "catalog";

/**
 * Signed-out visitors: the anon role, which reads the catalog and nothing personal. They all get the same answers, so
 * each one is cached for an hour and public traffic barely reaches the database.
 */
export function createVisitorClient() {
  return createSupabaseClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: (input, init) =>
          fetch(input, { ...init, cache: "force-cache", next: { revalidate: 3600, tags: [CATALOG_TAG] } }),
      },
    },
  );
}

/** For pages that visitors see too. */
export async function catalogClient(viewer: Viewer | null) {
  return viewer ? createClient() : createVisitorClient();
}
