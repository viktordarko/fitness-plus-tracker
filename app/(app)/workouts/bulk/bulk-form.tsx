"use client";

import { CircleXIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Section, SectionHeading } from "@/components/section-heading";
import { metaLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { SegmentedControl, SegmentedControlItem } from "@/components/workouts/segmented-control";
import { useToday } from "@/components/workouts/use-today";
import { attempt } from "@/lib/attempt";
import { formatDay } from "@/lib/dates";
import type { BulkCriteria, BulkPreview } from "@/lib/filters/bulk";
import { parseEpisodeList } from "@/lib/filters/episodes";
import { cn } from "@/lib/utils";
import { forgetListsAfter } from "@/lib/workout-lists";
import { applyBulk, previewBulk, undoBulk } from "../actions";

export interface BulkOptions {
  modalities: Array<{ slug: string; name: string }>;
  people: Array<{ slug: string; name: string; modalities: string[] | null }>;
}

type Op = "mark_done" | "mark_undone";

/** The error's id is `<id>-error`, for the control's aria-describedby. */
function Field({
  id,
  label,
  error,
  hint,
  className,
  children,
}: {
  id: string;
  label: ReactNode;
  error?: string | null;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-[0.84375rem] leading-snug text-destructive">
          {error}
        </p>
      )}
      {hint}
    </div>
  );
}

function dateRange(from: string | null, to: string | null): string | null {
  if (!from) return null;
  const a = formatDay(from, { weekday: false });
  const b = to ? formatDay(to, { weekday: false }) : a;
  return a === b ? a : `${a} – ${b}`;
}

/** Outside BulkForm because the toast's Undo button can outlive the form. */
async function undoLast(actionId: number, openPastChanges: () => void) {
  const undo = await attempt(() => undoBulk(actionId));
  forgetListsAfter(undo);
  if (undo.ok) {
    const kept = undo.data.skippedChangedSince;
    toast.success(`Undone${kept ? ` (${kept} you changed since were kept)` : ""}`);
  } else
    toast.error(undo.error, {
      description:
        undo.code === "unreachable" ? "Past bulk changes shows whether it was undone, and can undo it." : undefined,
      duration: 10_000,
      action: { label: "Past changes", onClick: openPastChanges },
    });
}

export function BulkForm({
  options,
  initial,
  className,
}: {
  options: BulkOptions;
  initial: { modality?: string; people?: string[] };
  className?: string;
}) {
  const router = useRouter();
  const today = useToday();
  const [op, setOp] = useState<Op>("mark_done");
  const [modality, setModality] = useState(initial.modality ?? "");
  const [people, setPeople] = useState<string[]>(initial.people ?? []);
  const [epFrom, setEpFrom] = useState("");
  const [epTo, setEpTo] = useState("");
  const [releasedFrom, setReleasedFrom] = useState("");
  const [releasedTo, setReleasedTo] = useState("");
  const [exclude, setExclude] = useState("");
  const [doneOn, setDoneOn] = useState("");
  const [preview, setPreview] = useState<{ key: string; clientKey: string; data: BulkPreview } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Not a transition: React would hold back every link until the answer.
  const [pending, setPending] = useState<"preview" | "apply" | null>(null);
  const [showTrainers, setShowTrainers] = useState(false);
  const previewRef = useRef<HTMLElement>(null);
  const trainersButton = useRef<HTMLButtonElement>(null);
  const trainersGroup = useRef<HTMLFieldSetElement>(null);

  // Bring each fresh preview into view; "nearest" doesn't scroll when it is already visible.
  const previewKey = preview?.clientKey;
  useEffect(() => {
    if (!previewKey) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    previewRef.current?.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "instant" : "smooth" });
  }, [previewKey]);

  // Without a modality there are 170+ people, so they wait behind a button. Selected ones always show, even when they
  // don't teach the modality: they are why nothing matches.
  const allTrainersShown = Boolean(modality) || showTrainers;
  const isOffered = (p: { modalities: string[] | null }) =>
    allTrainersShown && (!modality || (p.modalities ?? []).includes(modality));
  const listedPeople = options.people.filter((p) => people.includes(p.slug) || isOffered(p));
  const { episodes: excludeEps, error: excludeError } = parseEpisodeList(exclude);
  const doneOnError =
    op === "mark_done" && today && doneOn > today ? "That date is in the future. Pick today or an earlier day." : null;

  const criteria: BulkCriteria = {
    ...(modality ? { modality } : {}),
    ...(people.length ? { people } : {}),
    ...(epFrom ? { ep_from: Number(epFrom) } : {}),
    ...(epTo ? { ep_to: Number(epTo) } : {}),
    ...(releasedFrom ? { released_from: releasedFrom } : {}),
    ...(releasedTo ? { released_to: releasedTo } : {}),
    ...(excludeEps?.length ? { exclude_eps: excludeEps } : {}),
  };
  const request = { criteria, op, doneOn: op === "mark_done" && doneOn ? doneOn : null };
  const requestKey = JSON.stringify(request);
  // The request leaves out a field in error, so the preview wouldn't match the form.
  const currentPreview = !excludeError && !doneOnError && preview?.key === requestKey ? preview : null;

  async function runPreview() {
    setError(null);
    const invalidField = doneOnError ? "done-on" : excludeError ? "exclude" : null;
    if (invalidField) {
      document.getElementById(invalidField)?.focus();
      return;
    }
    setPending("preview");
    const result = await attempt(() => previewBulk(request));
    setPending(null);
    if (!result.ok) {
      setError(result.error);
      setPreview(null);
      return;
    }
    // One key per preview, so retrying Apply replays a change that went through instead of repeating it.
    setPreview({ key: requestKey, clientKey: crypto.randomUUID(), data: result.data });
  }

  async function runApply() {
    if (!currentPreview) return;
    setError(null);
    setPending("apply");
    const result = await attempt(() =>
      applyBulk({
        ...request,
        clientKey: currentPreview.clientKey,
        expectedChangeCount: currentPreview.data.to_change,
      }),
    );
    forgetListsAfter(result);
    setPending(null);
    if (!result.ok) {
      // A toast, because the reader may be on another page by now.
      toast.error(result.error, {
        description:
          result.code === "unreachable" ? "Pressing Apply again is safe: the change is only made once." : undefined,
        duration: 10_000,
      });
      if (result.code === "stale_preview") setPreview(null);
      return;
    }
    setPreview(null);
    const { actionId, affected } = result.data;
    toast.success(
      `${affected} workout${affected === 1 ? "" : "s"} marked ${op === "mark_done" ? "done" : "not done"}`,
      {
        duration: 10_000,
        action: {
          label: "Undo",
          onClick: () => void undoLast(actionId, () => router.push("/activity")),
        },
      },
    );
  }

  const p = currentPreview?.data;
  return (
    <div className={cn("flex flex-col gap-7.5", className)}>
      <Section title="Action" id="bulk-action">
        <fieldset className="min-w-0">
          <legend className="sr-only">Action</legend>
          <SegmentedControl size="lg" className="flex w-full sm:inline-flex sm:w-auto">
            {(["mark_done", "mark_undone"] as const).map((value) => (
              <SegmentedControlItem
                key={value}
                pressed={op === value}
                onClick={() => setOp(value)}
                className="flex-1 px-5 text-[0.90625rem] sm:flex-none"
              >
                {value === "mark_done" ? "Mark done" : "Mark not done"}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </fieldset>
        <Field id="done-on" label="Done on (optional)" error={doneOnError} className="mt-1 sm:max-w-64">
          <Input
            id="done-on"
            type="date"
            value={doneOn}
            onChange={(e) => setDoneOn(e.target.value)}
            max={today}
            disabled={op !== "mark_done"}
            aria-invalid={doneOnError !== null}
            aria-describedby={doneOnError ? "done-on-error" : undefined}
          />
        </Field>
      </Section>

      <Section title="Series" id="bulk-series">
        <Field id="modality" label="Modality" className="sm:max-w-80">
          <NativeSelect
            id="modality"
            value={modality}
            onChange={(e) => {
              setModality(e.target.value);
              setPeople([]);
            }}
          >
            <option value="">Any (needed for episode ranges)</option>
            {options.modalities.map((m) => (
              <option key={m.slug} value={m.slug}>
                {m.name}
              </option>
            ))}
          </NativeSelect>
        </Field>

        <fieldset ref={trainersGroup} tabIndex={-1} className="mt-1 flex min-w-0 flex-col gap-2 rounded-lg focus-ring">
          <legend className="mb-2 text-[0.8125rem] leading-none font-medium">
            Trainers {people.length === 0 && <span className="font-normal text-muted-foreground">(all)</span>}
          </legend>
          {!modality && (
            <Button
              ref={trainersButton}
              type="button"
              variant="outline"
              aria-expanded={showTrainers}
              aria-controls="bulk-trainers"
              onClick={() => setShowTrainers(!showTrainers)}
              className="self-start"
            >
              {showTrainers ? "Hide trainers" : "Choose trainers"}
            </Button>
          )}
          <div id="bulk-trainers" className="flex flex-wrap gap-1.5">
            {listedPeople.map((person) => {
              const selected = people.includes(person.slug);
              // The border keeps the chip's edge visible in forced colours.
              return (
                <button
                  key={person.slug}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setPeople(selected ? people.filter((s) => s !== person.slug) : [...people, person.slug]);
                    // This chip is about to disappear: move keyboard focus somewhere.
                    if (selected && !isOffered(person)) (trainersButton.current ?? trainersGroup.current)?.focus();
                  }}
                  className="h-11 cursor-pointer rounded-lg border border-input bg-card px-3 text-sm font-medium focus-ring transition-colors select-none hover:not-aria-pressed:bg-accent aria-pressed:forced-on aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground sm:h-9"
                >
                  {person.name}
                </button>
              );
            })}
          </div>
        </fieldset>
      </Section>

      <Section title="Range" id="bulk-range">
        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
          <Field id="ep-from" label="From episode">
            <Input
              id="ep-from"
              type="number"
              inputMode="numeric"
              min={0}
              value={epFrom}
              onChange={(e) => setEpFrom(e.target.value)}
            />
          </Field>
          <Field id="ep-to" label="To episode">
            <Input
              id="ep-to"
              type="number"
              inputMode="numeric"
              min={0}
              value={epTo}
              onChange={(e) => setEpTo(e.target.value)}
            />
          </Field>
          <Field id="released-from" label="Released from">
            <Input
              id="released-from"
              type="date"
              value={releasedFrom}
              onChange={(e) => setReleasedFrom(e.target.value)}
            />
          </Field>
          <Field id="released-to" label="Released to">
            <Input id="released-to" type="date" value={releasedTo} onChange={(e) => setReleasedTo(e.target.value)} />
          </Field>
        </div>
        <Field
          id="exclude"
          label="Except episodes"
          className="mt-1"
          error={excludeError}
          hint={
            <p id="exclude-hint" className="text-[0.78125rem] leading-snug text-muted-foreground">
              Skip the ones you haven&apos;t done; you can also unmark them one by one afterwards.
            </p>
          }
        >
          <Input
            id="exclude"
            placeholder="104, 154, 290-296"
            value={exclude}
            onChange={(e) => setExclude(e.target.value)}
            aria-invalid={excludeError !== null}
            aria-describedby={excludeError ? "exclude-error exclude-hint" : "exclude-hint"}
          />
        </Field>
      </Section>

      {p && (
        <section ref={previewRef} aria-live="polite" aria-labelledby="bulk-preview" className="flex flex-col gap-3">
          <SectionHeading title="Preview" id="bulk-preview" meta={op === "mark_done" ? "Mark done" : "Mark not done"} />
          <p className="meta-dots text-sm text-muted-foreground tabular-nums">
            <span>
              <span className="font-semibold text-foreground">{p.matching}</span> match
            </span>
            <span>
              <span className="font-semibold text-foreground">{p.to_change}</span> will change
            </span>
            <span>
              {p.already} already {op === "mark_done" ? "done" : "not done"}
            </span>
          </p>
          {p.people_count > 1 && !people.length && (
            <p className="flex items-start gap-2 text-[0.84375rem] leading-snug">
              <TriangleAlertIcon
                aria-hidden
                className="mt-px size-4 shrink-0 text-muted-foreground"
                strokeWidth={1.75}
              />
              This range covers {p.people_count} trainers. Episode numbers restart for each trainer, so pick one if you
              meant a single series.
            </p>
          )}
          {p.by_person.length > 0 && (
            <table className="mt-1 w-full border-collapse text-left tabular-nums">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th scope="col" className="pb-1.5 font-medium">
                    Trainer
                  </th>
                  <th scope="col" className="pb-1.5 pl-3 font-medium whitespace-nowrap">
                    Episodes
                  </th>
                  <th scope="col" className="pb-1.5 pl-3 text-right font-medium whitespace-nowrap">
                    To change
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {p.by_person.map((row) => {
                  const dates = dateRange(row.date_min, row.date_max);
                  return (
                    <tr key={row.person ?? "-"}>
                      <td className="py-2.5 align-top">
                        <span className="block text-[0.90625rem] leading-snug font-semibold">
                          {row.person ?? "No trainer"}
                        </span>
                        {dates && <span className="mt-0.5 block text-[0.78125rem] text-muted-foreground">{dates}</span>}
                      </td>
                      <td className="py-2.5 pl-3 align-top text-sm whitespace-nowrap">
                        {row.ep_min !== null ? (
                          <>
                            Ep {row.ep_min}–{row.ep_max}
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-2 pl-3 text-right align-top">
                        <span className="font-display text-[1.375rem] leading-none">{row.to_change}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      )}

      <div data-sticky-save className="sticky-save-bar -mt-3.5 flex flex-col gap-3 max-sm:page-bleed-x">
        {error && (
          <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
            <CircleXIcon aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={2} />
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => void runPreview()} disabled={pending !== null}>
            {pending === "preview" ? "Checking…" : "Preview"}
          </Button>
          <Button
            type="button"
            onClick={() => void runApply()}
            disabled={pending !== null || !p || p.to_change === 0}
            className="flex-1 sm:flex-none"
          >
            {p ? `Apply to ${p.to_change} workout${p.to_change === 1 ? "" : "s"}` : "Apply"}
          </Button>
        </div>
      </div>

      <Link href="/activity" className={cn("self-start text-sm text-muted-foreground max-sm:tap-target", metaLink)}>
        Past bulk changes
      </Link>
    </div>
  );
}
