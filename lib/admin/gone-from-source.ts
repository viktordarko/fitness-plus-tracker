import "server-only";
import { cache } from "react";
import { dbError } from "@/lib/db-error";
import { createClient } from "@/lib/supabase/server";

/** Workouts that left the source and wait for an admin's decision. Call it for admins only. */
export const countToCheck = cache(async (): Promise<number> => {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("workouts")
    .select("id", { count: "exact", head: true })
    .not("source_missing_at", "is", null)
    .is("source_missing_reviewed_at", null)
    .eq("archived", false);
  if (error) throw dbError(error, "Couldn't count the workouts to check");
  return count ?? 0;
});
