import type { NextRequest } from "next/server";
import { sessionClaims } from "@/lib/auth";
import { parseWorkoutCursor } from "@/lib/cursor";
import { HIDE_PARAM, parseSlugs, withoutHidden } from "@/lib/filters/hidden";
import { catalogOnly, filterFromSearchParams } from "@/lib/filters/workout-filter";
import { fromSearch } from "@/lib/search-params";
import { createVisitorClient } from "@/lib/supabase/catalog";
import { createClient } from "@/lib/supabase/server";
import type { WorkoutPage } from "@/lib/workout-lists";
import { loadWorkoutPage } from "@/lib/workout-page";

/** `viewerId` is null for visitors. */
export type OlderWorkouts = WorkoutPage & { viewerId: string | null };

/**
 * The rows that follow `after` in the list of /workouts, for visitors too. Not a server action: those wait for each
 * other, so a tick would wait for the rows.
 */
export async function GET(request: NextRequest) {
  const params = fromSearch(request.nextUrl.searchParams);
  const cursor = parseWorkoutCursor(params.after);
  const supabase = await createClient();
  const viewerId = (await sessionClaims(supabase))?.sub ?? null;
  const filter = withoutHidden(filterFromSearchParams(params), parseSlugs(params[HIDE_PARAM]));
  const page =
    cursor &&
    (await loadWorkoutPage(
      viewerId ? supabase : createVisitorClient(),
      viewerId ? filter : catalogOnly(filter),
      cursor,
    ));
  if (!page) return Response.json({ error: "Invalid cursor" }, { status: 400 });
  return Response.json({ ...page, viewerId } satisfies OlderWorkouts, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
