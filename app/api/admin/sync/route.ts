import { revalidateTag } from "next/cache";
import { z } from "zod";
import { getViewer } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { CATALOG_TAG } from "@/lib/supabase/catalog";
import { runSync, SyncLockedError } from "@/lib/sync/run";
import { HttpSourceFetcher } from "@/lib/sync/source";

export const maxDuration = 300;

const bodySchema = z.object({
  mode: z.enum(["preview", "apply"]),
  force: z.boolean().default(false),
});

export async function POST(request: Request) {
  const viewer = await getViewer();
  if (!viewer) return Response.json({ error: "Your session expired. Sign in again." }, { status: 401 });
  if (viewer.role !== "admin") return Response.json({ error: "Not found" }, { status: 404 });

  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid request" }, { status: 400 });

  try {
    const result = await runSync(createAdminClient(), new HttpSourceFetcher(), {
      trigger: "manual",
      mode: body.data.mode,
      force: body.data.force,
      startedBy: viewer.id,
    });
    if (body.data.mode === "apply") revalidateTag(CATALOG_TAG, { expire: 0 });
    return Response.json(result, { status: result.status === "failed" ? 500 : 200 });
  } catch (error) {
    if (error instanceof SyncLockedError) return Response.json({ error: error.message }, { status: 409 });
    throw error;
  }
}
