import type { Metadata } from "next";
import Form from "next/form";
import { cookies, headers } from "next/headers";
import { cache, Suspense } from "react";
import { EmptyState } from "@/components/empty-state";
import { FilterStrip, FilterStripSelect, FilterStripSubmit } from "@/components/filter-strip";
import { PageTitle } from "@/components/page-title";
import { StatLedger } from "@/components/stat-figure";
import { ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ViewerCheck } from "@/components/viewer-check";
import { getViewer } from "@/lib/auth";
import type { Json } from "@/lib/database.types";
import { todayIn } from "@/lib/dates";
import { filterFromSearchParams, type WorkoutFilter } from "@/lib/filters/workout-filter";
import { LOCAL_DIMENSIONS, type LocalDimension } from "@/lib/local-stats";
import { catalogClient, createVisitorClient } from "@/lib/supabase/catalog";
import { pickTimeZone, TIME_ZONE_COOKIE } from "@/lib/time-zone";
import { LocalCalendar, LocalCompletion, LocalMissing, LocalSummary } from "./local-sections";
import {
  CalendarView,
  CompletionView,
  DIMENSION_SHORT,
  DIMENSIONS,
  filterQuery,
  MissingView,
  SummaryView,
  type Dimension,
  type SummaryStats,
} from "./sections";

export const metadata: Metadata = { title: "Stats" };

type Params = PageProps<"/stats">["searchParams"];

/** Drops the filters this page has no control for. */
function statsFilter(params: Awaited<Params>): WorkoutFilter {
  const f = filterFromSearchParams(params);
  return { modality: f.modality, people: f.people?.slice(0, 1) };
}

export default function StatsPage({ searchParams }: PageProps<"/stats">) {
  return (
    <>
      <ViewerCheck />
      <PageTitle>Stats</PageTitle>
      <Suspense fallback={<SummarySkeleton />}>
        <Summary />
      </Suspense>
      <Suspense fallback={<Skeleton className="mt-1 h-12 w-full rounded-lg sm:max-w-2xl" />}>
        <Filters searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<SectionSkeleton />}>
        <Completion searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<SectionSkeleton />}>
        <Missing searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<SectionSkeleton height="h-48" />}>
        <Calendar searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function SummarySkeleton() {
  return (
    <div aria-hidden>
      <StatLedger as="div">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex min-h-[104px] flex-col gap-2 pt-[11px] pb-[13px]">
            <Skeleton className="h-3 w-14" />
            <Skeleton className="h-10 w-16" />
            <Skeleton className="mt-auto h-3 w-24" />
          </div>
        ))}
      </StatLedger>
    </div>
  );
}

function SectionSkeleton({ height = "h-64" }: { height?: string }) {
  return (
    <div aria-hidden className="mt-3.5 flex flex-col gap-3 pt-2.5 rule-top">
      <Skeleton className="h-6 w-48" />
      <Skeleton className={`${height} w-full`} />
    </div>
  );
}

/** Workouts that the figures leave out: archived, or gone from the source. A visitor may have ticked one before. */
const hiddenWorkouts = cache(async (): Promise<string[]> => {
  const { data, error } = await createVisitorClient()
    .from("workouts")
    .select("id")
    .or("archived.is.true,source_missing_at.not.is.null");
  if (error) throw new Error(error.message);
  return data.map((w) => w.id);
});

async function Summary() {
  const viewer = await getViewer();
  const supabase = await catalogClient(viewer);
  const today = await readerToday();
  const { data, error } = await supabase.rpc("stats_summary", { p_today: today });
  if (error) throw new Error(error.message);
  const stats = data as unknown as SummaryStats;
  if (viewer) return <SummaryView stats={stats} today={today} />;
  return <LocalSummary total={stats.total} today={today} hidden={await hiddenWorkouts()} />;
}

/** Today in the reader's time zone. */
async function readerToday(): Promise<string> {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  return todayIn(pickTimeZone(cookieStore.get(TIME_ZONE_COOKIE)?.value, headerStore.get("x-vercel-ip-timezone")));
}

async function Filters({ searchParams }: { searchParams: Params }) {
  const viewer = await getViewer();
  const params = await searchParams;
  const filter = statsFilter(params);
  const dim = dimensionFrom(params, filter, viewer !== null);
  const dimensions = viewer ? (Object.keys(DIMENSIONS) as Dimension[]) : LOCAL_DIMENSIONS;
  const supabase = await catalogClient(viewer);
  const { data, error } = await supabase.rpc("filter_options");
  if (error) throw new Error(error.message);
  const options = data as {
    modalities?: Array<{ slug: string; name: string }>;
    people?: Array<{ slug: string; name: string; modalities: string[] | null }>;
  } | null;
  const person = filter.people?.[0] ?? "";
  // Keep the chosen trainer even when they don't teach the modality, or the cell would claim "All".
  const people = (options?.people ?? []).filter(
    (p) => !filter.modality || p.slug === person || (p.modalities ?? []).includes(filter.modality),
  );

  return (
    <Form action="/stats" scroll={false} className="mt-1">
      {/* Weighted so the longest value of each cell fits a 360px screen, with about 1px to spare. */}
      <FilterStrip weights={[1.53, 0.96, 1.01]} className="sm:max-w-2xl">
        <FilterStripSelect
          label="Modality"
          name="modality"
          defaultValue={filter.modality ?? ""}
          options={[
            { value: "", label: "All modalities", short: "All" },
            ...(options?.modalities ?? []).map((m) => ({ value: m.slug, label: m.name, modalitySlug: m.slug })),
          ]}
        />
        <FilterStripSelect
          label="Trainer"
          name="people"
          defaultValue={person}
          options={[
            { value: "", label: "All trainers", short: "All" },
            ...people.map((p) => ({ value: p.slug, label: p.name })),
          ]}
        />
        <FilterStripSelect
          label="Group by"
          name="by"
          defaultValue={dim}
          options={dimensions.map((value) => ({
            value,
            label: `By ${DIMENSIONS[value].toLowerCase()}`,
            short: DIMENSION_SHORT[value] ?? DIMENSIONS[value],
          }))}
        />
        <FilterStripSubmit>Show</FilterStripSubmit>
      </FilterStrip>
    </Form>
  );
}

const isLocalDimension = (dim: string): dim is LocalDimension => LOCAL_DIMENSIONS.some((d) => d === dim);

function dimensionFrom(params: Awaited<Params>, filter: WorkoutFilter, signedIn: boolean): Dimension {
  const by = typeof params.by === "string" ? params.by : "";
  if (signedIn ? Object.hasOwn(DIMENSIONS, by) : isLocalDimension(by)) return by as Dimension;
  // Default to the next level down from what is already filtered.
  return filter.people?.length ? "year" : filter.modality ? "person" : "modality";
}

/**
 * Cached so the sections share one call. Every workout lands in at least one bucket, so no rows means the filters
 * match nothing. Includes program episodes; the sections below cover weekly releases only.
 */
const completionRows = cache(async (dim: Dimension, modality: string, person: string) => {
  const filter: WorkoutFilter = {
    modality: modality || undefined,
    people: person ? [person] : undefined,
    release_kind: "all",
  };
  const supabase = await catalogClient(await getViewer());
  const { data, error } = await supabase.rpc("stats_completion", { p_dim: dim, p: filter as Json });
  if (error) throw new Error(error.message);
  return data;
});

async function completionFor(params: Awaited<Params>, filter: WorkoutFilter) {
  const dim = dimensionFrom(params, filter, (await getViewer()) !== null);
  return { dim, data: await completionRows(dim, filter.modality ?? "", filter.people?.[0] ?? "") };
}

const matchesNothing = async (params: Awaited<Params>, filter: WorkoutFilter) =>
  (await completionFor(params, filter)).data.length === 0;

/** The empty state for the whole page. "Clear filters" keeps Group by, which is a view choice, not a filter. */
function NoMatch({ filter, dim }: { filter: WorkoutFilter; dim: Dimension }) {
  const filtered = Boolean(filter.modality || filter.people?.length);
  return (
    <EmptyState
      ruled
      className="mt-3.5"
      title={filtered ? "No workouts match" : "No workouts yet"}
      description={
        filtered ? "Nothing in the catalog fits these filters." : "Stats appear once the catalog has workouts."
      }
      action={
        filtered && (
          <ButtonLink
            href={dim === "modality" ? "/stats" : `/stats?${filterQuery({}, { by: dim })}`}
            size="sm"
            variant="outline"
            className="max-sm:h-11"
          >
            Clear filters
          </ButtonLink>
        )
      }
    />
  );
}

async function Completion({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const filter = statsFilter(params);
  const { dim, data } = await completionFor(params, filter);
  if (data.length === 0) return <NoMatch filter={filter} dim={dim} />;
  if (!(await getViewer()) && isLocalDimension(dim))
    return <LocalCompletion data={data} dim={dim} filter={filter} hidden={await hiddenWorkouts()} />;
  return <CompletionView data={data} dim={dim} />;
}

async function Missing({ searchParams }: { searchParams: Params }) {
  const viewer = await getViewer();
  const params = await searchParams;
  const filter = statsFilter(params);
  const supabase = await catalogClient(viewer);
  const { data, error } = await supabase.rpc("stats_missing", { p: filter as Json });
  if (error) throw new Error(error.message);

  // Completion already shows NoMatch for the whole page.
  if (data.length === 0 && (await matchesNothing(params, filter))) return null;
  if (viewer) return <MissingView data={data} signedIn />;
  return <LocalMissing data={data} filter={filter} hidden={await hiddenWorkouts()} />;
}

/** Shorter idle stretches aren't listed. */
const MIN_IDLE_WEEKS = 4;

async function Calendar({ searchParams }: { searchParams: Params }) {
  const viewer = await getViewer();
  const params = await searchParams;
  const filter = statsFilter(params);
  const supabase = await catalogClient(viewer);
  const [weeks, idle] = await Promise.all([
    supabase.rpc("stats_release_weeks", { p: filter as Json }),
    viewer && supabase.rpc("stats_idle_periods", { p: filter as Json, p_min_weeks: MIN_IDLE_WEEKS }),
  ]);
  if (weeks.error) throw new Error(weeks.error.message);
  if (idle?.error) throw new Error(idle.error.message);
  // Completion already shows NoMatch for the whole page.
  if (weeks.data.length === 0 && (await matchesNothing(params, filter))) return null;
  return idle ? (
    <CalendarView weeks={weeks.data} idle={idle.data} filter={filter} />
  ) : (
    <LocalCalendar weeks={weeks.data} filter={filter} minWeeks={MIN_IDLE_WEEKS} hidden={await hiddenWorkouts()} />
  );
}
