import { ArrowUpRightIcon, EighthNoteIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { BackLink } from "@/components/back-link";
import { ModalityMark } from "@/components/modality-mark";
import { Section } from "@/components/section-heading";
import { StatFigure, StatLedger } from "@/components/stat-figure";
import { textLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ViewerCheck } from "@/components/viewer-check";
import { DoneLog } from "@/components/workouts/done-log";
import { LocalNote, NoteEditor, RatingControls, type Note } from "@/components/workouts/workout-feedback";
import { getViewer } from "@/lib/auth";
import { formatDay, isoWeek } from "@/lib/dates";
import { dbError } from "@/lib/db-error";
import { modalityStyle } from "@/lib/modality";
import { catalogClient, createVisitorClient } from "@/lib/supabase/catalog";
import { createClient } from "@/lib/supabase/server";
import { TAG_LABELS } from "@/lib/sync/tag-labels";
import { TAG_KINDS, type DetailSection, type TagKind } from "@/lib/sync/types";
import { cn } from "@/lib/utils";
import { workoutFacts } from "@/lib/workout-facts";

export async function generateMetadata({ params }: PageProps<"/workouts/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return { title: "Not found" };
  const { data, error } = await createVisitorClient()
    .from("workouts")
    .select("title, episode")
    .eq("id", id)
    .maybeSingle();
  // The page itself reports the failed query; keep the default title.
  if (error) return {};
  if (!data) return { title: "Not found" };
  return { title: data.episode !== null ? `${data.title} · Ep ${data.episode}` : data.title };
}

export default function WorkoutPage({ params }: PageProps<"/workouts/[id]">) {
  return (
    <div className="flex w-full max-w-2xl flex-col">
      <ViewerCheck />
      <BackLink href="/workouts">Workouts</BackLink>
      <Suspense fallback={<WorkoutSkeleton />}>
        <Workout params={params} />
      </Suspense>
    </div>
  );
}

async function noteOn(workoutId: string): Promise<Note | null> {
  const supabase = await createClient();
  // RLS returns only the viewer's own.
  const { data, error } = await supabase
    .from("workout_notes")
    .select("body, updated_at")
    .eq("workout_id", workoutId)
    .maybeSingle();
  if (error) throw dbError(error);
  return data && { body: data.body, updatedAt: data.updated_at };
}

async function Workout({ params }: { params: PageProps<"/workouts/[id]">["params"] }) {
  const { id } = await params;
  const viewer = await getViewer();
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await catalogClient(viewer);
  const [{ data: w, error }, note] = await Promise.all([
    supabase
      .from("workouts")
      .select(
        "id, title, release_kind, release_date, episode, duration_min, music_genre, description, format_summary, detail_sections, dumbbell_count, prenatal, playlist_url, link_url, artwork_url, source_notes, source, source_missing_at, modalities(name, slug), people(display_name, slug, status), workout_tags(tags(kind, slug, label)), program_episodes(position, week, week_theme, programs(slug, name)), user_workouts(is_done, done_on, difficulty, thumb)",
      )
      .eq("id", id)
      .maybeSingle(),
    viewer && noteOn(id),
  ]);
  if (error) throw dbError(error);
  if (!w) notFound();

  const tagsByKind = new Map<TagKind, string[]>();
  for (const wt of w.workout_tags) {
    if (!wt.tags) continue;
    const kind = wt.tags.kind;
    tagsByKind.set(kind, [...(tagsByKind.get(kind) ?? []), wt.tags.label]);
  }
  const tagRows = [...tagsByKind.entries()].sort(([a], [b]) => TAG_KINDS.indexOf(a) - TAG_KINDS.indexOf(b));
  const details = (w.detail_sections ?? []) as unknown as DetailSection[];
  // Only the viewer's own row, or none (RLS).
  const state = w.user_workouts[0] ?? null;
  const facts = viewer ? null : workoutFacts(w);
  const week = w.release_date ? isoWeek(w.release_date) : null;
  const modalitySlug = w.modalities?.slug ?? null;
  const hasScore = w.episode !== null || Boolean(w.duration_min) || Boolean(w.music_genre);
  const aux = [
    w.release_date ? `Released ${formatDay(w.release_date)}` : null,
    w.dumbbell_count ? `${w.dumbbell_count} dumbbell${w.dumbbell_count > 1 ? "s" : ""}` : null,
  ].filter(Boolean);
  const badges = [
    w.prenatal && (
      <Badge key="prenatal" variant="outline">
        Prenatal-friendly
      </Badge>
    ),
    w.people?.status === "departed" && (
      <Badge key="departed" variant="outline">
        Trainer has left Fitness+
      </Badge>
    ),
    w.source_missing_at && (
      <Badge key="missing" variant="outline">
        No longer in the source catalog
      </Badge>
    ),
  ].filter(Boolean);
  const hasAbout = Boolean(w.description || w.format_summary || details.length || tagRows.length || w.source_notes);

  const credit = (
    <p className="text-[0.78125rem] leading-[1.45] text-muted-foreground">
      {w.source === "seatable" ? (
        <>
          Catalog data from the community Fitness+ database.{" "}
          <Link href="/about" className={cn(textLink, "max-sm:tap-target")}>
            Credits
          </Link>
        </>
      ) : (
        "Added manually."
      )}
    </p>
  );

  return (
    <article className="flex flex-col">
      {w.artwork_url && (
        <div
          style={modalityStyle(modalitySlug)}
          className="relative mt-5 w-full max-w-98 overflow-hidden rounded-lg bg-muted pt-1 before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-(--mod)"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={w.artwork_url} alt="" className="block aspect-video w-full object-cover object-top" />
        </div>
      )}

      <header className={w.artwork_url ? "mt-5" : "mt-5.5"}>
        {(w.modalities || week) && (
          <p className="meta-dots mb-2.5 flex items-center text-[0.8125rem] text-muted-foreground tabular-nums">
            {w.modalities && (
              <ModalityMark slug={modalitySlug} name={w.modalities.name} className="font-semibold text-foreground" />
            )}
            {week && (
              <span>
                Week {week.week}, {week.year}
              </span>
            )}
          </p>
        )}
        <h1 className="font-display text-[2.875rem] leading-[0.94] tracking-[-0.004em] text-balance">
          {/* Program episode titles end in " • <program name>"; the "Part of" line below already names it. */}
          {w.program_episodes.length > 0 ? w.title.replace(/ • .*$/, "") : w.title}
        </h1>
      </header>

      {hasScore && (
        <StatLedger layout="row" className="mt-5">
          {w.episode !== null && <StatFigure dl size="md" label="Episode" value={w.episode} />}
          {w.duration_min ? <StatFigure dl size="md" label="Duration" value={w.duration_min} unit="min" /> : null}
          {w.music_genre && (
            <StatFigure dl size="md" text label="Music" value={<span title={w.music_genre}>{w.music_genre}</span>} />
          )}
        </StatLedger>
      )}

      {(aux.length > 0 || badges.length > 0) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
          {aux.length > 0 && (
            <p className="meta-dots text-[0.8125rem] text-muted-foreground tabular-nums">
              {aux.map((part) => (
                <span key={part}>{part}</span>
              ))}
            </p>
          )}
          {badges}
        </div>
      )}

      <DoneLog
        workoutId={w.id}
        state={{ done: state?.is_done ?? false, doneOn: state?.done_on ?? null }}
        facts={facts}
        label={w.title}
      />

      {(w.link_url || w.playlist_url) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {w.link_url && (
            <ButtonLink
              href={w.link_url}
              target="_blank"
              rel="noreferrer"
              variant="outline"
              className="flex-1 sm:flex-none"
            >
              Open in Apple Fitness
              <ArrowUpRightIcon data-icon="inline-end" strokeWidth={1.75} />
            </ButtonLink>
          )}
          {w.playlist_url && (
            <ButtonLink href={w.playlist_url} target="_blank" rel="noreferrer" variant="outline">
              <EighthNoteIcon data-icon="inline-start" strokeWidth={1.75} />
              Playlist
            </ButtonLink>
          )}
        </div>
      )}

      {w.program_episodes.length > 0 && (
        <div className="mt-4 flex flex-col gap-1 text-[0.84375rem] leading-normal text-muted-foreground">
          {w.program_episodes.map((pe) => (
            <p key={`${pe.programs?.slug}:${pe.position}`}>
              Part of{" "}
              {pe.programs ? (
                <Link href={`/programs/${pe.programs.slug}`} className={cn(textLink, "max-sm:tap-target")}>
                  {pe.programs.name}
                </Link>
              ) : (
                "a program"
              )}
              , ep&nbsp;{pe.position}
              {pe.week ? `\u00a0· Week\u00a0${pe.week}${pe.week_theme ? `, ${pe.week_theme}` : ""}` : null}
            </p>
          ))}
        </div>
      )}

      <Section title="Your log" id="your-log" className="mt-7.5">
        <div className="mt-0.5">
          <RatingControls
            workoutId={w.id}
            rating={{
              difficulty: state?.difficulty ?? null,
              thumb: state?.thumb === 1 || state?.thumb === -1 ? state.thumb : null,
            }}
            facts={facts}
          />
        </div>
        <div className="mt-2">
          {viewer ? (
            // Keyed by user: a page React kept must not show or save one person's note for another.
            <NoteEditor key={viewer.id} workoutId={w.id} viewerId={viewer.id} note={note} />
          ) : (
            facts && <LocalNote workoutId={w.id} facts={facts} />
          )}
        </div>
      </Section>

      {hasAbout ? (
        <Section title="About this workout" id="about-workout" className="mt-7.5">
          {w.description && <p className="text-base leading-[1.55] text-pretty whitespace-pre-line">{w.description}</p>}
          {w.format_summary && (
            <section className="mt-2 flex flex-col gap-1">
              <h3 className="text-sm font-semibold">Format</h3>
              <p className="text-[0.9375rem] leading-[1.55] text-pretty whitespace-pre-line">{w.format_summary}</p>
            </section>
          )}
          {details.map((d) => (
            <section key={d.label} className="mt-2 flex flex-col gap-1">
              <h3 className="text-sm font-semibold">{d.label}</h3>
              <p className="text-[0.9375rem] leading-[1.55] text-pretty whitespace-pre-line">{d.body}</p>
            </section>
          ))}

          {tagRows.length > 0 && (
            <dl className="mt-2 grid grid-cols-[5.75rem_minmax(0,1fr)] gap-x-2 gap-y-2.5 text-[0.84375rem]">
              {tagRows.map(([kind, labels]) => (
                <div key={kind} className="contents">
                  <dt className="pt-1 text-muted-foreground">{TAG_LABELS[kind]}</dt>
                  <dd className="flex flex-wrap gap-1.5">
                    {labels.sort().map((label) => (
                      <Badge key={label} variant="secondary" className="h-6.5 text-[0.8125rem]">
                        {label}
                      </Badge>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          )}

          {w.source_notes && (
            <p className="mt-2 text-[0.84375rem] leading-normal whitespace-pre-line text-muted-foreground">
              <span className="font-medium text-foreground">Source note:</span> {w.source_notes}
            </p>
          )}
          <div className="mt-3">{credit}</div>
        </Section>
      ) : (
        <div className="mt-7.5 border-t pt-3">{credit}</div>
      )}
    </article>
  );
}

function WorkoutSkeleton() {
  return (
    <div aria-hidden className="flex flex-col">
      <Skeleton className="mt-5.5 h-3.5 w-40" />
      <Skeleton className="mt-3 h-10 w-4/5" />
      <Skeleton className="mt-2 h-10 w-1/2" />
      <div className="mt-5 h-17 border-b rule-top" />
      <div className="mt-6 flex items-center gap-3.5">
        <Skeleton className="size-14 rounded-full" />
        <Skeleton className="h-4 w-28" />
      </div>
      <Skeleton className="mt-4 h-11 w-full rounded-lg sm:w-72" />
    </div>
  );
}
