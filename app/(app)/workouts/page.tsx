import { ListTodoIcon } from "lucide-react";
import type { Metadata } from "next";
import Form from "next/form";
import { cache, Suspense } from "react";
import { EmptyState } from "@/components/empty-state";
import { FilterChip } from "@/components/filter-chip";
import { FilterStrip, FilterStripSelect, FilterStripSubmit } from "@/components/filter-strip";
import { PageTitle } from "@/components/page-title";
import { ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ViewerCheck } from "@/components/viewer-check";
import { WeekSection } from "@/components/workouts/week-header";
import { WorkoutRow } from "@/components/workouts/workout-row";
import { WorkoutRowSkeleton } from "@/components/workouts/workout-row-skeleton";
import { getViewer } from "@/lib/auth";
import { isRejectedCursor, nextPageParams, parseWorkoutCursor, type WorkoutCursor } from "@/lib/cursor";
import type { Database, Json } from "@/lib/database.types";
import { formatDay, isoWeek, startOfIsoWeek } from "@/lib/dates";
import { appliedFilters, hrefWithout, stripPerson, type FilterOptions } from "@/lib/filters/applied";
import { catalogOnly, filterFromSearchParams, type WorkoutFilter } from "@/lib/filters/workout-filter";
import { formatCount } from "@/lib/format";
import { catalogClient } from "@/lib/supabase/catalog";
import { titleStartsWith } from "@/lib/title-match";
import type { WorkoutFacts } from "@/lib/workout-facts";
import { SearchField } from "./search-field";

export const metadata: Metadata = { title: "Workouts" };

const PAGE_SIZE = 50;

type Params = PageProps<"/workouts">["searchParams"];
type SearchRow = Database["public"]["Functions"]["search_workouts"]["Returns"][number];

export default function WorkoutsPage({ searchParams }: PageProps<"/workouts">) {
  return (
    <>
      <ViewerCheck />
      <PageTitle>Workouts</PageTitle>
      <Suspense fallback={<FiltersSkeleton />}>
        <Filters searchParams={searchParams} />
      </Suspense>
      <section className="mt-0.5 flex flex-col gap-3.5">
        <div className="flex min-h-8 items-center justify-between gap-3">
          {/* role="status" sits outside Suspense: it must stay mounted to announce a new total. The done count is not
              announced, since a tick already says "checked". */}
          <p className="meta-dots text-sm text-muted-foreground tabular-nums">
            <span role="status">
              <Suspense fallback={<span aria-hidden className="inline-block h-4 w-44 rounded-md bg-muted" />}>
                <TotalCount searchParams={searchParams} />
              </Suspense>
            </span>
            <Suspense>
              <DoneCount searchParams={searchParams} />
            </Suspense>
          </p>
          <Suspense>
            <BulkLink searchParams={searchParams} />
          </Suspense>
        </div>
        <Suspense fallback={<ListSkeleton />}>
          <WorkoutList searchParams={searchParams} />
        </Suspense>
      </section>
    </>
  );
}

async function listFilter(searchParams: Params): Promise<WorkoutFilter> {
  const filter = filterFromSearchParams(await searchParams);
  return (await getViewer()) ? filter : catalogOnly(filter);
}

/** Takes the filter as a JSON string so cache() can match it and both counts share one query. */
const countWorkouts = cache(async (filter: string) => {
  const supabase = await catalogClient(await getViewer());
  const { data, error } = await supabase.rpc("count_workouts", { p: JSON.parse(filter) as Json });
  if (error) throw new Error(error.message);
  return data as { total: number; done: number };
});

const counts = async (searchParams: Params) => countWorkouts(JSON.stringify(await listFilter(searchParams)));

async function TotalCount({ searchParams }: { searchParams: Params }) {
  const { total } = await counts(searchParams);
  return (
    <>
      <span className="font-semibold text-foreground">{formatCount(total)}</span> workout{total === 1 ? "" : "s"}
    </>
  );
}

async function DoneCount({ searchParams }: { searchParams: Params }) {
  if (!(await getViewer())) return null;
  const { done } = await counts(searchParams);
  return (
    <span>
      <span className="font-semibold text-foreground">{formatCount(done)}</span> done
    </span>
  );
}

async function BulkLink({ searchParams }: { searchParams: Params }) {
  if (!(await getViewer())) return null;
  const { modality, people } = await listFilter(searchParams);
  const params = new URLSearchParams();
  if (modality) params.set("modality", modality);
  if (people) params.set("people", people.join(","));
  return (
    <ButtonLink
      href={params.size ? `/workouts/bulk?${params}` : "/workouts/bulk"}
      size="sm"
      variant="outline"
      className="ml-auto max-sm:h-11"
    >
      <ListTodoIcon data-icon="inline-start" strokeWidth={1.75} />
      Bulk check-off
    </ButtonLink>
  );
}

async function Filters({ searchParams }: { searchParams: Params }) {
  const viewer = await getViewer();
  const params = await searchParams;
  const filter = await listFilter(searchParams);
  const supabase = await catalogClient(viewer);
  const { data, error } = await supabase.rpc("filter_options");
  if (error) throw new Error(error.message);
  const options = data as unknown as FilterOptions;
  const modalities = options.modalities ?? [];
  const modality = filter.modality ?? "";
  const person = stripPerson(filter, options) ?? "";
  const status = filter.status ?? "";
  // Keep the chosen trainer even when they don't teach the modality, or the cell would claim "All".
  const people = (options.people ?? []).filter(
    (p) => !filter.modality || p.slug === person || (p.modalities ?? []).includes(filter.modality),
  );
  const applied = appliedFilters(params, filter, options);

  return (
    <Form
      action="/workouts"
      scroll={false}
      className="flex flex-col gap-2 md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
    >
      <SearchField q={filter.q ?? ""} />
      {/* Weighted so the longest value of each cell fits a 360px screen. */}
      <FilterStrip weights={viewer ? [1.5, 1, 0.9] : [1.5, 1]}>
        <FilterStripSelect
          name="modality"
          label="Modality"
          defaultValue={modality}
          options={[
            { value: "", label: "All modalities", short: "All" },
            ...modalities.map((m) => ({ value: m.slug, label: m.name, modalitySlug: m.slug })),
          ]}
        />
        <FilterStripSelect
          name="people"
          label="Trainer"
          defaultValue={person}
          options={[
            { value: "", label: "All trainers", short: "All" },
            ...people.map((p) => ({ value: p.slug, label: p.name })),
          ]}
        />
        {viewer && (
          <FilterStripSelect
            name="status"
            label="Status"
            defaultValue={status}
            options={[
              { value: "", label: "Done and not done", short: "Any" },
              { value: "not_done", label: "Not done" },
              { value: "done", label: "Done" },
            ]}
          />
        )}
        <FilterStripSubmit>Filter</FilterStripSubmit>
      </FilterStrip>
      {/* Filters without a cell, carried along so a select change keeps them. */}
      {applied
        .flatMap((a) => a.inputs)
        .map(({ name, value }) => (
          <input key={`${name} ${value}`} type="hidden" name={name} value={value} />
        ))}
      {applied.length > 0 && (
        // The phone gaps keep the chips' 44px hit areas from overlapping.
        <ul
          aria-label="Also filtered by"
          className="flex flex-wrap gap-x-2 gap-y-[18px] pt-0.5 sm:gap-y-2 md:col-span-full"
        >
          {applied.map((a) => (
            <li key={a.key} className="min-w-0">
              <FilterChip href={a.href}>{a.label}</FilterChip>
            </li>
          ))}
        </ul>
      )}
    </Form>
  );
}

interface WeekGroup {
  key: string;
  rows: SearchRow[];
}

const weekKey = (releaseDate: string | null | undefined) => (releaseDate ? startOfIsoWeek(releaseDate) : "none");

function groupByWeek(rows: SearchRow[]): WeekGroup[] {
  const groups: WeekGroup[] = [];
  for (const row of rows) {
    const key = weekKey(row.release_date);
    const last = groups.at(-1);
    if (last?.key === key) last.rows.push(row);
    else groups.push({ key, rows: [row] });
  }
  return groups;
}

async function WorkoutList({ searchParams }: { searchParams: Params }) {
  const viewer = await getViewer();
  const params = await searchParams;
  const filter = await listFilter(searchParams);
  // Null when malformed: shows the first page.
  const cursor = parseWorkoutCursor(params.after);

  const supabase = await catalogClient(viewer);
  const search = (after: WorkoutCursor | null) =>
    supabase.rpc("search_workouts", {
      p: filter as Json,
      p_after_date: after?.releaseDate ?? undefined,
      p_after_id: after?.id,
      // One extra row tells whether another page follows.
      p_limit: PAGE_SIZE + 1,
    });
  const firstTry = await search(cursor);
  // The database can still reject a cursor that parsed: fall back to the first page.
  const rejected = isRejectedCursor(firstTry.error, cursor);
  const { data: found, error } = rejected ? await search(null) : firstTry;
  if (error) throw new Error(error.message);
  const pageCursor = rejected ? null : cursor;

  const rows = found.slice(0, PAGE_SIZE);
  const last = found.length > PAGE_SIZE ? rows.at(-1) : undefined;
  const nextParams = last ? nextPageParams(params, { releaseDate: last.release_date, id: last.id }) : null;

  const groups = groupByWeek(rows);
  // A week's count is exact only when neither the previous nor the next page cuts the week off.
  const isWhole = (group: WeekGroup, index: number) =>
    (index > 0 || pageCursor === null || weekKey(pageCursor.releaseDate) !== group.key) &&
    (index < groups.length - 1 || nextParams === null);
  const filtered = Object.keys(filter).length > 0;

  if (groups.length === 0)
    return pageCursor ? (
      <EmptyState
        ruled
        title="No older workouts"
        description="This is the end of the list."
        action={
          <ButtonLink href={hrefWithout("/workouts", params, [])} size="sm" variant="outline" className="max-sm:h-11">
            Newest workouts
          </ButtonLink>
        }
      />
    ) : (
      <EmptyState
        ruled
        title={filtered ? "No workouts match" : "No workouts yet"}
        description={filtered ? "Nothing in the catalog fits these filters." : "The catalog is empty for now."}
        action={
          filtered && (
            <ButtonLink href="/workouts" size="sm" variant="outline" className="max-sm:h-11">
              Clear filters
            </ButtonLink>
          )
        }
      />
    );

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-[18px]">
        {groups.map((group, index) => (
          <ReleaseWeek key={group.key} group={group} exactCount={isWhole(group, index)} signedIn={viewer !== null} />
        ))}
      </div>
      {nextParams && (
        <div className="border-t pt-4">
          <ButtonLink href={`/workouts?${nextParams.toString()}`} variant="outline" className="w-full sm:w-auto">
            Older workouts
          </ButtonLink>
        </div>
      )}
    </div>
  );
}

function factsOf(w: SearchRow): WorkoutFacts {
  return {
    modality: { slug: w.modality_slug, name: w.modality_name },
    person: w.person_slug ? { slug: w.person_slug, name: w.person_name } : null,
    weekly: w.release_kind === "weekly",
    releaseDate: w.release_date,
    episode: w.episode,
    durationMin: w.duration_min,
    music: w.music_genre,
  };
}

/** Most titles open with the modality, so the meta names it only when the title doesn't. */
function ReleaseWeek({ group, exactCount, signedIn }: { group: WeekGroup; exactCount: boolean; signedIn: boolean }) {
  const week = group.key === "none" ? null : isoWeek(group.key);
  const count = group.rows.length;
  return (
    <WeekSection
      title={week ? `Week ${week.week}` : "No release date"}
      detail={week ? formatDay(group.key) : null}
      aside={exactCount && `${count} workout${count === 1 ? "" : "s"}`}
    >
      {group.rows.map((w) => (
        <WorkoutRow
          key={w.id}
          workoutId={w.id}
          title={w.title}
          modalitySlug={w.modality_slug}
          episode={w.episode}
          durationMin={w.duration_min}
          musicGenre={w.music_genre}
          artworkUrl={w.artwork_url}
          meta={[titleStartsWith(w.title, w.modality_name) ? null : w.modality_name]}
          done={w.is_done}
          doneOn={w.done_on}
          facts={signedIn ? null : factsOf(w)}
          toggleLabel={w.episode !== null ? `${w.title}, episode ${w.episode}` : w.title}
        />
      ))}
    </WeekSection>
  );
}

function FiltersSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-2 md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Skeleton className="h-11 rounded-lg md:h-12" />
      <Skeleton className="h-12 rounded-lg" />
    </div>
  );
}

function ListSkeleton() {
  return (
    <div aria-hidden className="pt-[9px] rule-top">
      <Skeleton className="h-4 w-36" />
      <WorkoutRowSkeleton rows={8} className="mt-1.5" />
    </div>
  );
}
