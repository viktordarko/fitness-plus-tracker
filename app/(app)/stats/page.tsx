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
import { HideButton } from "@/components/workouts/hide-button";
import { getViewer } from "@/lib/auth";
import type { Json } from "@/lib/database.types";
import { todayIn } from "@/lib/dates";
import { dbError } from "@/lib/db-error";
import { withoutHidden } from "@/lib/filters/hidden";
import { filterOptions, modalityChoices } from "@/lib/filters/options";
import { filterFromSearchParams, type WorkoutFilter } from "@/lib/filters/workout-filter";
import { savedHidden } from "@/lib/hidden-modalities";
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
async function statsFilter(params: Awaited<Params>): Promise<WorkoutFilter> {
  const { modality, people } = filterFromSearchParams(params);
  return withoutHidden({ modality, people: people?.slice(0, 1) }, await savedHidden(await getViewer()));
}

const FILTER_ROW = "mt-1 flex flex-col gap-2 sm:flex-row sm:items-center";

export default function StatsPage({ searchParams }: PageProps<"/stats">) {
  return (
    <>
      <ViewerCheck />
      <PageTitle>Stats</PageTitle>
      <Suspense fallback={<SummarySkeleton />}>
        <Summary />
      </Suspense>
      <Suspense
        fallback={
          <div aria-hidden className={FILTER_ROW}>
            <Skeleton className="h-12 rounded-lg sm:max-w-2xl sm:flex-1" />
            <Skeleton className="h-11 w-20 rounded-lg sm:hidden" />
          </div>
        }
      >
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
          <div key={i} className="flex min-h-26 flex-col gap-2 pt-2.75 pb-3.25">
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

/** Archived workouts, which the figures leave out. A visitor may have ticked one before. */
const hiddenWorkouts = cache(async (): Promise<string[]> => {
  const { data, error } = await createVisitorClient().from("workouts").select("id").eq("archived", true);
  if (error) throw dbError(error);
  return data.map((w) => w.id);
});

async function Summary() {
  const viewer = await getViewer();
  const supabase = await catalogClient(viewer);
  const today = await readerToday();
  const { data, error } = await supabase.rpc("stats_summary", { p_today: today });
  if (error) throw dbError(error);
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
  const filter = await statsFilter(params);
  const dim = dimensionFrom(params, filter, viewer !== null);
  const dimensions = viewer ? (Object.keys(DIMENSIONS) as Dimension[]) : LOCAL_DIMENSIONS;
  const options = await filterOptions();
  const person = filter.people?.[0] ?? "";
  // Keep the chosen trainer even when they don't teach the modality, or the cell would claim "All".
  const people = (options.people ?? []).filter(
    (p) => !filter.modality || p.slug === person || (p.modalities ?? []).includes(filter.modality),
  );

  return (
    <div className={FILTER_ROW}>
      <Form action="/stats" scroll={false} className="min-w-0 sm:max-w-2xl sm:flex-1">
        {/* Weighted so the longest value of each cell fits a 360px screen, with about 1px to spare. */}
        <FilterStrip weights={[1.53, 0.96, 1.01]}>
          <FilterStripSelect
            label="Modality"
            name="modality"
            defaultValue={filter.modality ?? ""}
            options={modalityChoices(options, await savedHidden(viewer))}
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
      <HideButton className="self-start sm:self-center" />
    </div>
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
 * Takes the filter as a JSON string so that cache() can match it.
 */
const completionRows = cache(async (dim: Dimension, filter: string) => {
  const supabase = await catalogClient(await getViewer());
  const { data, error } = await supabase.rpc("stats_completion", { p_dim: dim, p: JSON.parse(filter) as Json });
  if (error) throw dbError(error);
  return data;
});

async function completionFor(params: Awaited<Params>, filter: WorkoutFilter) {
  const dim = dimensionFrom(params, filter, (await getViewer()) !== null);
  return { dim, data: await completionRows(dim, JSON.stringify({ ...filter, release_kind: "all" })) };
}

const matchesNothing = async (params: Awaited<Params>, filter: WorkoutFilter) =>
  (await completionFor(params, filter)).data.length === 0;

/** The empty state for the whole page. "Clear filters" keeps Group by, which is a view choice, not a filter. */
function NoMatch({ filter, dim }: { filter: WorkoutFilter; dim: Dimension }) {
  const filtered = Boolean(filter.modality || filter.people?.length);
  const hides = Boolean(filter.exclude_modalities);
  return (
    <EmptyState
      ruled
      className="mt-3.5"
      title={filtered || hides ? "No workouts match" : "No workouts yet"}
      description={
        hides
          ? "Nothing fits outside the modalities you hide."
          : filtered
            ? "Nothing in the catalog fits these filters."
            : "Stats appear once the catalog has workouts."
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
  const filter = await statsFilter(params);
  const { dim, data } = await completionFor(params, filter);
  if (data.length === 0) return <NoMatch filter={filter} dim={dim} />;
  if (!(await getViewer()) && isLocalDimension(dim))
    return <LocalCompletion data={data} dim={dim} filter={filter} hidden={await hiddenWorkouts()} />;
  return <CompletionView data={data} dim={dim} />;
}

async function Missing({ searchParams }: { searchParams: Params }) {
  const viewer = await getViewer();
  const params = await searchParams;
  const filter = await statsFilter(params);
  const supabase = await catalogClient(viewer);
  const { data, error } = await supabase.rpc("stats_missing", { p: filter as Json });
  if (error) throw dbError(error);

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
  const filter = await statsFilter(params);
  const supabase = await catalogClient(viewer);
  const [weeks, idle] = await Promise.all([
    supabase.rpc("stats_release_weeks", { p: filter as Json }),
    viewer && supabase.rpc("stats_idle_periods", { p: filter as Json, p_min_weeks: MIN_IDLE_WEEKS }),
  ]);
  if (weeks.error) throw dbError(weeks.error);
  if (idle?.error) throw dbError(idle.error);
  // Completion already shows NoMatch for the whole page.
  if (weeks.data.length === 0 && (await matchesNothing(params, filter))) return null;
  return idle ? (
    <CalendarView weeks={weeks.data} idle={idle.data} filter={filter} />
  ) : (
    <LocalCalendar weeks={weeks.data} filter={filter} minWeeks={MIN_IDLE_WEEKS} hidden={await hiddenWorkouts()} />
  );
}
