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
import { WorkoutRowSkeleton } from "@/components/workouts/workout-row-skeleton";
import { getViewer } from "@/lib/auth";
import { parseWorkoutCursor } from "@/lib/cursor";
import type { Json } from "@/lib/database.types";
import { dbError } from "@/lib/db-error";
import { appliedFilters, hrefWithout, stripPerson, type FilterOptions } from "@/lib/filters/applied";
import { catalogOnly, filterFromSearchParams, type WorkoutFilter } from "@/lib/filters/workout-filter";
import { formatCount } from "@/lib/format";
import { toSearch } from "@/lib/search-params";
import { catalogClient, createVisitorClient } from "@/lib/supabase/catalog";
import { loadWorkoutPage } from "@/lib/workout-page";
import { SearchField } from "./search-field";
import { KeptWorkoutList, WorkoutList } from "./workout-list";

export const metadata: Metadata = { title: "Workouts" };

type Params = PageProps<"/workouts">["searchParams"];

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
        <Suspense
          fallback={
            <Suspense fallback={<ListSkeleton />}>
              <KeptWorkoutList>
                <ListSkeleton />
              </KeptWorkoutList>
            </Suspense>
          }
        >
          <FirstPage searchParams={searchParams} />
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
  if (error) throw dbError(error);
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
      // The margin keeps the row's height, or the list would move when the button arrives.
      className="ml-auto max-sm:-my-1.5 max-sm:h-11"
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
  // The same for everybody, so members share the visitors' cached copy: every tick renders this again.
  const { data, error } = await createVisitorClient().rpc("filter_options");
  if (error) throw dbError(error);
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
          className="flex flex-wrap gap-x-2 gap-y-4.5 pt-0.5 sm:gap-y-2 md:col-span-full"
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

async function FirstPage({ searchParams }: { searchParams: Params }) {
  const viewer = await getViewer();
  const params = await searchParams;
  const filter = await listFilter(searchParams);
  const supabase = await catalogClient(viewer);
  // Null when malformed or rejected: shows the newest workouts.
  const cursor = parseWorkoutCursor(params.after);
  const older = cursor && (await loadWorkoutPage(supabase, filter, cursor));
  const first = older ?? (await loadWorkoutPage(supabase, filter, null));
  if (!first) throw new Error("search_workouts refused a page without a cursor");

  if (first.rows.length > 0) {
    const search = toSearch(params);
    // Keyed: if two lists shared rows, Chrome would follow one of them and lose the place that Back restored.
    return (
      <WorkoutList key={search} first={first} search={search} viewerId={viewer?.id ?? null} status={filter.status} />
    );
  }

  const filtered = Object.keys(filter).length > 0;
  return older ? (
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
    <div aria-hidden className="pt-2.25 rule-top">
      <Skeleton className="h-4 w-36" />
      <WorkoutRowSkeleton rows={8} className="mt-1.5" />
    </div>
  );
}
