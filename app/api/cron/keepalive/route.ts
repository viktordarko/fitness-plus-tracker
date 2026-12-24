import { isCronRequest } from "@/lib/cron";
import { createAdminClient } from "@/lib/supabase/admin";

/** A free Supabase project pauses after 7 idle days; this daily query prevents that. */
export async function GET(request: Request) {
  if (!isCronRequest(request)) return new Response("Unauthorized", { status: 401 });
  const { data, error } = await createAdminClient().rpc("ping");
  if (error) {
    console.error("keepalive failed", error);
    return Response.json({ ok: false, error: error.message }, { status: 500 });
  }
  return Response.json(data);
}
