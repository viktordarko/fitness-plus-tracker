"use client";

import { useId, useRef, useState } from "react";
import { metaLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DoneCheck, useDone } from "@/components/workouts/done-toggle";
import { useToday } from "@/components/workouts/use-today";
import { formatDay } from "@/lib/dates";
import { formText } from "@/lib/form-data";
import { cn } from "@/lib/utils";
import type { WorkoutFacts } from "@/lib/workout-facts";
import type { DoneState } from "@/lib/workout-lists";

export function DoneLog({
  workoutId,
  state,
  facts,
  label,
}: {
  workoutId: string;
  state: DoneState;
  facts: WorkoutFacts | null;
  label: string;
}) {
  const { done, doneOn, pending, toggle, setDate } = useDone(workoutId, state, facts);
  const [editing, setEditing] = useState(false);
  const today = useToday();
  const editButton = useRef<HTMLButtonElement>(null);
  const formId = useId();
  const dateId = useId();

  function close() {
    setEditing(false);
    editButton.current?.focus();
  }

  return (
    <div className="mt-6 flex flex-col gap-3.5">
      <div className="flex items-center gap-3.5">
        <DoneCheck
          size="lg"
          done={done}
          pending={pending}
          label={label}
          onToggle={() => {
            setEditing(false);
            toggle();
          }}
        />
        {done ? (
          <div className="flex flex-col">
            <p className="text-[1.0625rem] leading-[1.2] font-semibold">Done</p>
            <p className="mt-px flex flex-wrap gap-x-2.5 text-[0.84375rem] text-muted-foreground tabular-nums">
              {doneOn && <span>{formatDay(doneOn)}</span>}
              <button
                ref={editButton}
                type="button"
                aria-expanded={editing}
                aria-controls={editing ? formId : undefined}
                onClick={() => setEditing(!editing)}
                className={cn("cursor-pointer max-sm:tap-target", metaLink)}
              >
                {doneOn ? "Change date" : "Add a date"}
              </button>
            </p>
          </div>
        ) : (
          <p className="text-[1.0625rem] leading-[1.2] font-semibold text-muted-foreground">Not done yet</p>
        )}
      </div>

      {done && editing && (
        <form
          id={formId}
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setDate(formText(new FormData(event.currentTarget), "done_on"));
            close();
          }}
        >
          <Label htmlFor={dateId}>Done on</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id={dateId}
              name="done_on"
              type="date"
              required
              autoFocus
              max={today}
              defaultValue={doneOn ?? today}
              className="w-44"
            />
            <Button type="submit">Save</Button>
            {doneOn && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDate(null);
                  close();
                }}
              >
                Clear date
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={close}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
