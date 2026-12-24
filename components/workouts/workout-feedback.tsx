"use client";

import { CheckIcon, CircleXIcon, ThumbsDownIcon, ThumbsUpIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { saveNote, setRating } from "@/app/(app)/workouts/actions";
import { textLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useHeldValue } from "@/components/workouts/held-value";
import { clearNoteDraft, noteDraftKey, readNoteDraft, writeNoteDraft } from "@/components/workouts/note-draft";
import { SegmentedControl, SegmentedControlItem } from "@/components/workouts/segmented-control";
import { attempt } from "@/lib/attempt";
import { NOT_STORED, saveLocal, useLocalState, type Difficulty, type Thumb } from "@/lib/local-log";
import { cn } from "@/lib/utils";
import type { WorkoutFacts } from "@/lib/workout-facts";

/** `rating` must be the object the Server Component passed (see useHeldValue). `facts` as in useDone. */
export function RatingControls({
  workoutId,
  rating,
  facts,
}: {
  workoutId: string;
  rating: { difficulty: Difficulty | null; thumb: Thumb | null };
  facts: WorkoutFacts | null;
}) {
  const heldDifficulty = useHeldValue(rating.difficulty, rating);
  const heldThumb = useHeldValue(rating.thumb, rating);
  const local = useLocalState(workoutId);
  const difficulty = facts ? local.difficulty : heldDifficulty.value;
  const thumb = facts ? local.thumb : heldThumb.value;
  // The visible captions name the groups, so voice control can use them.
  const difficultyId = useId();
  const likedId = useId();

  async function save(
    patch: { difficulty?: Difficulty | null; thumb?: Thumb | null },
    hold: () => { saved: () => void; failed: () => void },
  ) {
    if (facts) {
      if (!saveLocal(workoutId, facts, patch)) toast.error(NOT_STORED);
      return;
    }
    const held = hold();
    const result = await attempt(() => setRating({ workoutId, ...patch }));
    if (result.ok) {
      held.saved();
      return;
    }
    held.failed();
    toast.error(result.error);
  }

  function rate(level: Difficulty) {
    const next = difficulty === level ? null : level;
    void save({ difficulty: next }, () => {
      const held = heldDifficulty.hold(next);
      return { saved: () => held.saved(next), failed: held.failed };
    });
  }
  function like(direction: Thumb) {
    const next = thumb === direction ? null : direction;
    void save({ thumb: next }, () => {
      const held = heldThumb.hold(next);
      return { saved: () => held.saved(next), failed: held.failed };
    });
  }

  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 sm:justify-start sm:gap-x-12">
      <div className="flex flex-col gap-1.5">
        <p id={difficultyId} className="text-xs font-medium text-muted-foreground">
          Difficulty
        </p>
        <SegmentedControl role="group" aria-labelledby={difficultyId}>
          {(["easy", "medium", "hard"] as const).map((level) => (
            <SegmentedControlItem key={level} pressed={difficulty === level} onClick={() => rate(level)}>
              {level.charAt(0).toUpperCase() + level.slice(1)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>
      <div className="flex flex-col gap-1.5">
        <p id={likedId} className="text-xs font-medium text-muted-foreground">
          Liked it?
        </p>
        <div role="group" aria-labelledby={likedId} className="flex gap-1.5">
          <Button
            type="button"
            size="icon"
            className="size-10 max-sm:size-11"
            variant={thumb === 1 ? "default" : "outline"}
            aria-pressed={thumb === 1}
            aria-label="Thumbs up"
            onClick={() => like(1)}
          >
            <ThumbsUpIcon className="size-4.5" strokeWidth={1.75} />
          </Button>
          <Button
            type="button"
            size="icon"
            className="size-10 max-sm:size-11"
            variant={thumb === -1 ? "default" : "outline"}
            aria-pressed={thumb === -1}
            aria-label="Thumbs down"
            onClick={() => like(-1)}
          >
            <ThumbsDownIcon className="size-4.5" strokeWidth={1.75} />
          </Button>
        </div>
      </div>
    </div>
  );
}

const NOTE_PLACEHOLDER = "Weights used, how it felt, what to change next time…";

/** The note of a signed-out visitor. */
export function LocalNote({ workoutId, facts }: { workoutId: string; facts: WorkoutFacts }) {
  const { note } = useLocalState(workoutId);
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="note" className="text-sm leading-none font-semibold">
        Note
      </Label>
      <Textarea
        id="note"
        value={note}
        maxLength={20_000}
        rows={4}
        placeholder={NOTE_PLACEHOLDER}
        onChange={(e) => {
          if (!saveLocal(workoutId, facts, { note: e.target.value })) toast.error(NOT_STORED, { id: workoutId });
        }}
      />
    </div>
  );
}

const AUTOSAVE_MS = 800;

export interface Note {
  body: string;
  updatedAt: string;
}

/** Every save names the version it was written over, so it can't silently replace text from another tab or device. */
export function NoteEditor({ workoutId, viewerId, note }: { workoutId: string; viewerId: string; note: Note | null }) {
  const router = useRouter();
  const [body, setBody] = useState(note?.body ?? "");
  const [status, setStatus] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [signedOut, setSignedOut] = useState(false);
  // The conflicting version found in the database. Nothing is saved until the reader keeps one.
  const [other, setOther] = useState<Note | null>(null);

  // Refs, because saves run outside render (timers, unmount, page hide).
  const latest = useRef(body);
  const saved = useRef<{ body: string; updatedAt: string | null }>({ body, updatedAt: note?.updatedAt ?? null });
  const seen = useRef(note);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // One save at a time, so each carries the updated_at of the last.
  const inFlight = useRef(false);
  const conflicted = useRef(false);
  // Texts sent whose answer hasn't come, or never will. Finding one in the database is our own save, not a conflict.
  // While any remain, the note there may not be the one in `saved`.
  const unconfirmed = useRef<string[]>([]);
  const field = useRef<HTMLTextAreaElement>(null);
  const otherId = useId();

  const draftKey = noteDraftKey(viewerId, workoutId);
  const signInHref = `/login?next=${encodeURIComponent(`/workouts/${workoutId}`)}`;

  // A toast too, because a save made on the way out is answered on the next page.
  const notSaved = (description: string, action?: { label: string; onClick: () => void }) => {
    setStatus("error");
    toast.error("Your note isn't saved", { id: draftKey, description, action });
  };

  const keepDraft = () =>
    writeNoteDraft(draftKey, {
      body: latest.current,
      updatedAt: saved.current.updatedAt,
      unconfirmed: unconfirmed.current,
    });

  // Keep this an arrow function with no `finally`: the React Compiler skips a component that has a try/finally or a
  // function declaration that calls itself.
  const flush = async (): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (inFlight.current || conflicted.current) return; // the running save re-checks `latest` when it finishes
    const value = latest.current;
    if (value === saved.current.body && unconfirmed.current.length === 0) {
      clearNoteDraft(draftKey);
      setStatus("saved");
      return;
    }
    inFlight.current = true;
    setStatus("saving");
    const sent = value.trimEnd(); // as the server stores it
    unconfirmed.current = [...unconfirmed.current, sent];
    keepDraft();
    const result = await attempt(() =>
      saveNote({ workoutId, body: value, expectedUpdatedAt: saved.current.updatedAt }),
    );
    inFlight.current = false;
    if (!result.ok) {
      // Stop here; the next edit, blur, page hide or visit tries again.
      const expired = result.code === "not_authenticated";
      if (result.code !== "unreachable") {
        unconfirmed.current = unconfirmed.current.slice(0, -1); // refused, so it was not written
        keepDraft();
      }
      setSignedOut(expired);
      notSaved(result.error, expired ? { label: "Sign in", onClick: () => router.push(signInHref) } : undefined);
      return;
    }
    setSignedOut(false);
    const answer = result.data;
    if (answer.status === "conflict" && !unconfirmed.current.includes(answer.body)) {
      conflicted.current = true;
      setOther({ body: answer.body, updatedAt: answer.updated_at });
      notSaved("It was changed somewhere else. Choose which version to keep on the workout's page.");
      return;
    }
    unconfirmed.current = [];
    saved.current = { body: answer.status === "conflict" ? answer.body : value, updatedAt: answer.updated_at };
    if (latest.current !== saved.current.body) keepDraft();
    await flush();
  };

  function edit(value: string) {
    setBody(value);
    latest.current = value;
    keepDraft();
    if (conflicted.current) return;
    setStatus("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
  }

  /** Ends a conflict: `text` replaces the other version. */
  function keep(text: string, over: Note) {
    saved.current = over;
    unconfirmed.current = [];
    conflicted.current = false;
    setOther(null);
    edit(text);
    void flush();
    field.current?.focus();
  }

  const onLeave = useEffectEvent(() => {
    // Signed out, another try can only fail again; the draft waits for the sign-in.
    if (!signedOut) void flush();
  });
  // Also runs each time React shows a kept page again, so a draft is picked up after signing in.
  const onShow = useEffectEvent(() => {
    const draft = readNoteDraft(draftKey);
    if (!draft) return;
    if (latest.current === saved.current.body) {
      latest.current = draft.body;
      setBody(draft.body);
      if (draft.body.trimEnd() !== saved.current.body) saved.current.updatedAt = draft.updatedAt;
      unconfirmed.current = draft.unconfirmed;
    }
    void flush();
  });
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") onLeave();
    };
    onShow();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      onLeave();
    };
  }, []);

  // A new server render may bring a note saved elsewhere. Text still being edited stays; its save finds the conflict.
  const onServerNote = useEffectEvent(() => {
    if (seen.current === note) return;
    seen.current = note;
    const { body: savedBody, updatedAt } = saved.current;
    if (inFlight.current || latest.current !== savedBody || (note?.updatedAt ?? null) === updatedAt) return;
    if (note && updatedAt && note.updatedAt < updatedAt) return;
    saved.current = { body: note?.body ?? "", updatedAt: note?.updatedAt ?? null };
    latest.current = saved.current.body;
    setBody(saved.current.body);
  });
  useEffect(() => onServerNote(), [note]);

  const unsaved = status !== "saved";
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        {/* A text size alone would make cn drop Label's leading-none. */}
        <Label htmlFor="note" className="text-sm leading-none font-semibold">
          Private note
        </Label>
        <span
          className={cn(
            "inline-flex items-center gap-1 text-[0.78125rem]",
            status === "error" ? "text-destructive" : "text-muted-foreground",
          )}
          aria-live="polite"
        >
          {status === "saving" ? (
            "Saving…"
          ) : status === "dirty" ? (
            "Unsaved"
          ) : status === "error" ? (
            <>
              <CircleXIcon aria-hidden className="size-3.25" strokeWidth={2.25} />
              Not saved
            </>
          ) : body ? (
            <>
              <CheckIcon aria-hidden className="size-3.25" strokeWidth={2.5} />
              Saved
            </>
          ) : (
            ""
          )}
        </span>
      </div>
      <Textarea
        ref={field}
        id="note"
        value={body}
        maxLength={20_000}
        rows={4}
        placeholder={NOTE_PLACEHOLDER}
        onChange={(e) => edit(e.target.value)}
        onBlur={() => void flush()}
      />
      {signedOut && (
        <p className="text-[0.84375rem] leading-snug text-muted-foreground">
          Your session expired. This tab keeps your text:{" "}
          <Link href={signInHref} className={cn(textLink, "max-sm:tap-target")}>
            Sign in
          </Link>{" "}
          to save it.
        </p>
      )}
      {other && (
        <section aria-labelledby={otherId} className="flex flex-col gap-2 rounded-lg border bg-card p-3">
          <h3 id={otherId} className="text-sm font-semibold">
            This note was changed somewhere else
          </h3>
          <p className="text-[0.84375rem] leading-snug text-muted-foreground">
            Your text above isn&apos;t saved yet. The other version says:
          </p>
          <div
            role="region"
            aria-label="The other version"
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- not every browser lets the keyboard scroll it otherwise
            tabIndex={0}
            className="max-h-60 overflow-y-auto rounded-sm text-[0.9375rem] leading-[1.55] wrap-break-word whitespace-pre-line focus-ring"
          >
            {other.body}
          </div>
          <div className="mt-1 flex flex-wrap gap-2">
            <Button type="button" onClick={() => keep(latest.current, other)}>
              Keep mine
            </Button>
            <Button type="button" variant="outline" onClick={() => keep(other.body, other)}>
              Use the other one
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
