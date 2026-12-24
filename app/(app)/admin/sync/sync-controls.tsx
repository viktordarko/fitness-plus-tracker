"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { attempt } from "@/lib/attempt";
import { forgetLists } from "@/lib/workout-lists";

type Mode = "preview" | "apply";

async function postSync(mode: Mode, force: boolean) {
  const response = await fetch("/api/admin/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode, force }),
  });
  const body = (await response.json().catch(() => ({}))) as { status?: string; error?: string };
  if (!body.status || body.status === "failed")
    return { ok: false as const, error: body.error ?? `Sync failed (HTTP ${response.status})` };
  return { ok: true as const, status: body.status };
}

export function SyncControls({ canForce }: { canForce: boolean }) {
  const router = useRouter();
  // Not a transition: React would hold back every link until the sync ends.
  const [pending, setPending] = useState(false);

  async function run(mode: Mode, force = false) {
    setPending(true);
    const result = await attempt(() => postSync(mode, force));
    if (mode === "apply") forgetLists();
    setPending(false);
    if (!result.ok)
      toast.error(
        "code" in result
          ? "Lost the connection. The sync may still be running: reload in a few minutes to see how it went."
          : result.error,
      );
    else if (result.status === "needs_review")
      toast.warning(
        "Nothing was applied: the source looks broken. Check the reasons, then apply anyway if they're fine.",
      );
    else toast.success(mode === "preview" ? "Preview ready" : "Catalog updated");
    router.refresh();
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => void run("preview")} disabled={pending} variant="outline">
        {pending ? "Working…" : "Preview sync"}
      </Button>
      <Button onClick={() => void run("apply")} disabled={pending}>
        Sync now
      </Button>
      {canForce && (
        <Button onClick={() => void run("apply", true)} disabled={pending} variant="destructive">
          Apply anyway
        </Button>
      )}
    </div>
  );
}
