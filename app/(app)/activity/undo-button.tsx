"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { attempt } from "@/lib/attempt";
import { forgetListsAfter } from "@/lib/workout-lists";
import { undoBulk } from "../workouts/actions";

export function UndoButton({ actionId }: { actionId: number }) {
  // Not a transition: React would hold back every link until the answer.
  const [pending, setPending] = useState(false);

  async function undo() {
    setPending(true);
    const result = await attempt(() => undoBulk(actionId));
    forgetListsAfter(result);
    if (!result.ok) {
      setPending(false);
      toast.error(result.error);
      return;
    }
    // Stays pending: the refreshed list replaces this button with "Undone".
    const { restored, skippedChangedSince } = result.data;
    toast.success(
      `Undone: ${restored} restored${skippedChangedSince ? `, ${skippedChangedSince} you changed since were kept` : ""}`,
    );
  }

  return (
    <Button size="sm" variant="outline" className="max-sm:h-11" disabled={pending} onClick={() => void undo()}>
      {pending ? "Undoing…" : "Undo"}
    </Button>
  );
}
