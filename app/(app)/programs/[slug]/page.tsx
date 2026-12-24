import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BackLink } from "@/components/back-link";
import { EmptyState } from "@/components/empty-state";
import { ModalityMark } from "@/components/modality-mark";
import { StatFigure, StatLedger } from "@/components/stat-figure";
import { ProgressBar } from "@/components/stats/progress-bar";
import { Skeleton } from "@/components/ui/skeleton";
import { ViewerCheck } from "@/components/viewer-check";
import { LocalDoneCount, LocalProgressBar } from "@/components/workouts/local-progress";
import { WeekSection } from "@/components/workouts/week-header";
import { WorkoutRow } from "@/components/workouts/workout-row";
import { WorkoutRowSkeleton } from "@/components/workouts/workout-row-skeleton";
import { getViewer } from "@/lib/auth";
import { dbError } from "@/lib/db-error";
import { catalogClient, createVisitorClient } from "@/lib/supabase/catalog";
import { titleMentions, titleStartsWith } from "@/lib/title-match";
import { workoutFacts } from "@/lib/workout-facts";

export async function generateMetadata({ params }: PageProps<"/programs/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return { title: "Not found" };
  const { data, error } = await createVisitorClient().from("programs").select("name").eq("slug", slug).maybeSingle();
  // The page itself reports the failed query; keep the default title.
  if (error) return {};
  return { title: data?.name ?? "Not found" };
}

export default function ProgramPage({ params }: PageProps<"/programs/[slug]">) {
  return (
    <article className="flex flex-col">
      <ViewerCheck />
      <BackLink href="/programs">Programs</BackLink>
      <Suspense fallback={<ProgramSkeleton />}>
        <Program params={params} />
      </Suspense>
    </article>
  );
}

function ProgramSkeleton() {
  return (
    <div aria-hidden className="flex flex-col">
      <Skeleton className="mt-5.5 h-3 w-40" />
      <Skeleton className="mt-3 h-10 w-4/5" />
      <Skeleton className="mt-5 h-17 w-full" />
      <WorkoutRowSkeleton rows={4} className="mt-7 rule-top" />
    </div>
  );
}

async function Program({ params }: { params: PageProps<"/programs/[slug]">["params"] }) {
  const { slug } = await params;
  const viewer = await getViewer();
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) notFound();

  const supabase = await catalogClient(viewer);
  const { data: program, error } = await supabase
    .from("programs")
    .select(
      "name, description, modalities(name, slug), program_episodes(position, week, week_theme, workouts!inner(id, title, episode, duration_min, artwork_url, music_genre, release_kind, release_date, modalities(name, slug), people(display_name, slug), user_workouts(is_done, done_on)))",
    )
    .eq("slug", slug)
    .eq("program_episodes.workouts.archived", false)
    .maybeSingle();
  if (error) throw dbError(error);
  if (!program) notFound();

  const episodes = [...program.program_episodes].sort((a, b) => a.position - b.position);
  const weeks = new Map<string, { week: number | null; theme: string | null; items: typeof episodes }>();
  for (const e of episodes) {
    const key = e.week ? `Week ${e.week}${e.week_theme ? `: ${e.week_theme}` : ""}` : "Episodes";
    const group = weeks.get(key) ?? { week: e.week, theme: e.week_theme, items: [] };
    group.items.push(e);
    weeks.set(key, group);
  }
  const isDone = (e: (typeof episodes)[number]) => e.workouts.user_workouts.some((u) => u.is_done);
  const done = episodes.filter(isDone).length;
  const ids = episodes.map((e) => e.workouts.id);
  const weekCount = new Set(episodes.map((e) => e.week).filter((w) => w !== null)).size;

  return (
    <>
      <header className="mt-5.5 flex flex-col">
        <p className="meta-dots flex min-w-0 items-center text-[0.8125rem] text-muted-foreground tabular-nums">
          {program.modalities ? (
            <ModalityMark
              slug={program.modalities.slug}
              name={program.modalities.name}
              className="font-semibold text-foreground"
            />
          ) : (
            <span className="font-semibold text-foreground">Program</span>
          )}
          <span className="shrink-0">
            {episodes.length
              ? `${episodes.length} episode${episodes.length === 1 ? "" : "s"}`
              : "Episodes not listed yet"}
          </span>
        </p>
        <h1 className="mt-2.5 font-display text-[2.5rem] leading-[0.94] tracking-[-0.004em] text-balance sm:text-[2.875rem]">
          {program.name}
        </h1>
        {program.description && (
          <p className="mt-3.5 max-w-[40em] text-base leading-[1.55] text-pretty whitespace-pre-line">
            {program.description}
          </p>
        )}
        {episodes.length > 0 && (
          <StatLedger layout="row" className="mt-5">
            <StatFigure
              dl
              size="md"
              label="Done"
              value={viewer ? done : <LocalDoneCount ids={ids} />}
              unit={`of ${episodes.length}`}
              caption={
                viewer ? (
                  <ProgressBar value={done} max={episodes.length} className="mt-2 w-30" />
                ) : (
                  <LocalProgressBar ids={ids} className="mt-2 w-30" />
                )
              }
            />
            {weekCount > 0 && <StatFigure dl size="md" label="Weeks" value={weekCount} />}
          </StatLedger>
        )}
      </header>

      {episodes.length === 0 ? (
        <EmptyState
          ruled
          className="mt-7"
          title="Episodes not listed yet"
          description="This program's episodes appear here once the catalog lists them."
        />
      ) : (
        <div className="mt-7 flex flex-col gap-4.5">
          {[...weeks.entries()].map(([key, group]) => {
            const rows = group.items;
            const weekDone = rows.filter(isDone).length;
            return (
              <WeekSection
                key={key}
                title={group.week ? `Week ${group.week}` : "Episodes"}
                detail={group.week ? group.theme : null}
                separator=": "
                aside={
                  <>
                    {viewer ? weekDone : <LocalDoneCount ids={rows.map((e) => e.workouts.id)} />} of {rows.length} done
                  </>
                }
              >
                {rows.map((e) => {
                  const w = e.workouts;
                  const title = w.title.replace(/ • .*$/, "");
                  const sameModality = Boolean(program.modalities) && w.modalities?.slug === program.modalities?.slug;
                  return (
                    <WorkoutRow
                      key={w.id}
                      workoutId={w.id}
                      title={title}
                      modalitySlug={w.modalities?.slug}
                      episode={w.episode}
                      durationMin={w.duration_min}
                      musicGenre={w.music_genre}
                      artworkUrl={w.artwork_url}
                      meta={[
                        sameModality || titleStartsWith(title, w.modalities?.name) ? null : w.modalities?.name,
                        titleMentions(title, w.people?.display_name) ? null : w.people?.display_name,
                      ]}
                      state={{ done: isDone(e), doneOn: w.user_workouts[0]?.done_on ?? null }}
                      facts={viewer ? null : workoutFacts(w)}
                      toggleLabel={w.title}
                    />
                  );
                })}
              </WeekSection>
            );
          })}
        </div>
      )}
    </>
  );
}
