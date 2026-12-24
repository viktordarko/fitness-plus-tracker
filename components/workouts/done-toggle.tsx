"use client";

import { CheckIcon } from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";
import { setDone } from "@/app/(app)/workouts/actions";
import { useHeldValue } from "@/components/workouts/held-value";
import { attempt } from "@/lib/attempt";
import { formatDay, todayIn } from "@/lib/dates";
import { NOT_STORED, saveLocal, useLocalState } from "@/lib/local-log";
import { cn } from "@/lib/utils";
import type { WorkoutFacts } from "@/lib/workout-facts";
import { rememberDone, type DoneState } from "@/lib/workout-lists";

/**
 * `state` must be the object the Server Component or the loaded list passed (see useHeldValue). With `facts` the visitor
 * is signed out, and their local log replaces it.
 */
export function useDone(workoutId: string, state: DoneState, facts: WorkoutFacts | null) {
  const { value, pending, hold } = useHeldValue(state, state);
  const local = useLocalState(workoutId);
  const { done, doneOn } = facts ? local : value;

  async function save(next: DoneState, replaceDate = false): Promise<boolean> {
    if (facts) {
      const stored = saveLocal(workoutId, facts, next);
      if (!stored) toast.error(NOT_STORED);
      return stored;
    }
    const held = hold(next);
    const result = await attempt(() => setDone({ workoutId, ...next, replaceDate }));
    if (!result.ok) {
      held.failed();
      toast.error(result.error);
      return false;
    }
    const saved = { done: result.data.isDone, doneOn: result.data.doneOn };
    held.saved(saved);
    rememberDone(workoutId, saved);
    return true;
  }

  async function toggle() {
    const saved = await save(done ? { done: false, doneOn: null } : { done: true, doneOn: todayIn() });
    if (saved && done && doneOn)
      toast("Marked not done", {
        description: `It was done on ${formatDay(doneOn)}.`,
        duration: 10_000,
        action: { label: "Undo", onClick: () => void save({ done: true, doneOn }, true) },
      });
  }

  return {
    done,
    doneOn,
    pending,
    toggle: () => void toggle(),
    /** Sets the date of a done workout; null clears it. */
    setDate: (doneOn: string | null) => void save({ done: true, doneOn }, true),
  };
}

const DOUBLE_TAP_MS = 400;

/**
 * A second tap right after the first is ignored, so a double tap doesn't tick and un-tick.
 * The name never changes: aria-checked carries the state, so a toggle is announced once.
 * Both states keep a border, so the control survives forced-colours mode.
 */
export function DoneCheck({
  done,
  pending,
  label,
  onToggle,
  size = "default",
  className,
}: {
  done: boolean;
  pending: boolean;
  label: string;
  onToggle: () => void;
  size?: "default" | "lg";
  className?: string;
}) {
  const lastTap = useRef(-Infinity);

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={`Done: ${label}`}
      onClick={(event) => {
        const sinceLastTap = event.timeStamp - lastTap.current;
        lastTap.current = event.timeStamp;
        if (sinceLastTap >= DOUBLE_TAP_MS) onToggle();
      }}
      data-pending={pending || undefined}
      className={cn(
        "flex shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.5px] focus-ring transition-[background-color,border-color] duration-[120ms] data-pending:opacity-70",
        size === "lg" ? "size-14" : "size-11",
        done ? "forced-on border-signal bg-signal text-signal-foreground" : "border-toggle hover:border-foreground",
        className,
      )}
    >
      {done && <CheckIcon aria-hidden className={size === "lg" ? "size-[26px]" : "size-[21px]"} strokeWidth={3} />}
    </button>
  );
}

export function DoneToggle({
  workoutId,
  state,
  facts,
  label,
  className,
}: {
  workoutId: string;
  state: DoneState;
  facts: WorkoutFacts | null;
  label: string;
  className?: string;
}) {
  const { done, pending, toggle } = useDone(workoutId, state, facts);
  return <DoneCheck done={done} pending={pending} label={label} onToggle={toggle} className={className} />;
}
