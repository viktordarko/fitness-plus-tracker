import { revalidateTag } from "next/cache";
import { isCronRequest } from "@/lib/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { CATALOG_TAG } from "@/lib/supabase/catalog";
import { runSync, SyncLockedError } from "@/lib/sync/run";
import { HttpSourceFetcher } from "@/lib/sync/source";

export const maxDuration = 300;

/** Never forces: when the guard trips, the run ends as `needs_review` and nothing is applied. */
export async function GET(request: Request) {
  if (!isCronRequest(request)) return new Response("Unauthorized", { status: 401 });
  try {
    const result = await runSync(createAdminClient(), new HttpSourceFetcher(), { trigger: "cron", mode: "apply" });
    revalidateTag(CATALOG_TAG, { expire: 0 });
    return Response.json(
      { runId: result.runId, status: result.status, counts: result.counts, guard: result.guard, error: result.error },
      { status: result.status === "failed" ? 500 : 200 },
    );
  } catch (error) {
    if (error instanceof SyncLockedError) return Response.json({ status: "locked" }, { status: 409 });
    throw error;
  }
}
