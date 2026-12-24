"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { attempt } from "@/lib/attempt";
import { forgetListsAfter } from "@/lib/workout-lists";
import { decideGoneWorkout } from "./actions";

type Decision = "keep" | "hide" | "delete";

const DONE: Record<Decision, string> = {
  keep: "Kept",
  hide: "Hidden from lists and stats",
  delete: "Workout deleted",
};

/** The decision on a workout that left the source. */
export function GoneActions({
  id,
  title,
  canKeep,
  canHide,
}: {
  id: string;
  title: string;
  canKeep: boolean;
  canHide: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  // Not a transition: React would hold back every link until the answer.
  const [pending, setPending] = useState(false);
  // Takes the focus when the pressed button goes away, so a keyboard user keeps their place in the list.
  const group = useRef<HTMLDivElement>(null);

  async function decide(decision: Decision) {
    const row = group.current?.closest("li");
    const neighbour = (row?.nextElementSibling ?? row?.previousElementSibling)?.querySelector("a");
    setPending(true);
    const result = await attempt(() => decideGoneWorkout({ id, decision }));
    forgetListsAfter(result);
    setPending(false);
    setConfirming(false);
    if (result.ok) toast.success(DONE[decision]);
    else toast.error(result.error);
    if (result.ok && decision === "delete") neighbour?.focus();
    else group.current?.focus();
  }

  function cancel() {
    setConfirming(false);
    group.current?.focus();
  }

  const shared = { size: "sm", className: "max-sm:h-11", disabled: pending } as const;
  return (
    <div
      ref={group}
      role="group"
      aria-label={title}
      tabIndex={-1}
      className="flex w-fit flex-wrap items-center gap-2 rounded-lg focus-ring"
    >
      {confirming ? (
        <>
          <Button {...shared} variant="destructive" onClick={() => void decide("delete")}>
            Delete for good
          </Button>
          {/* The key makes it a new element, so it takes the focus. */}
          <Button key="cancel" {...shared} variant="ghost" autoFocus onClick={cancel}>
            Cancel
          </Button>
        </>
      ) : (
        <>
          {canKeep && (
            <Button {...shared} variant="outline" onClick={() => void decide("keep")}>
              Keep
            </Button>
          )}
          {canHide && (
            <Button {...shared} variant="outline" onClick={() => void decide("hide")}>
              Hide
            </Button>
          )}
          <Button {...shared} variant="destructive" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        </>
      )}
    </div>
  );
}
