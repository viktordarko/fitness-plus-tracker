import { ChevronDownIcon } from "lucide-react";
import type { Metadata } from "next";
import Form from "next/form";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { cache, Suspense } from "react";
import { EmptyState } from "@/components/empty-state";
import { FilterStrip, FilterStripSelect, FilterStripSubmit } from "@/components/filter-strip";
import { ModalityMark } from "@/components/modality-mark";
import { PageTitle } from "@/components/page-title";
import { Section } from "@/components/section-heading";
import { StatFigure, StatLedger } from "@/components/stat-figure";
import { MeterList } from "@/components/stats/meter-list";
import { ProgressBar } from "@/components/stats/progress-bar";
import { ReleaseHeatmap, type WeekStat } from "@/components/stats/release-heatmap";
import { inlineFocus, textLink } from "@/components/text-link";
import { ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireViewer } from "@/lib/auth";
import type { Json } from "@/lib/database.types";
import { formatDateRange, formatDay, todayIn } from "@/lib/dates";
import { filterFromSearchParams, type WorkoutFilter } from "@/lib/filters/workout-filter";
import { addDays, percent } from "@/lib/format";
import { slugFromModalityName } from "@/lib/modality";
import { createClient } from "@/lib/supabase/server";
import { pickTimeZone, TIME_ZONE_COOKIE } from "@/lib/time-zone";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Stats" };

type Params = PageProps<"/stats">["searchParams"];

const DIMENSIONS = {
  modality: "Modality",
  person: "Trainer",
  duration: "Duration",
  music: "Music",
  year: "Release year",
  equipment: "Equipment",
  body_focus: "Body focus",
  muscle_group: "Muscle group",
  theme: "Theme",
} as const;
type Dimension = keyof typeof DIMENSIONS;
/** Shorter names, so every choice fits the filter strip on a phone. */
const DIMENSION_SHORT: Partial<Record<Dimension, string>> = {
  year: "Year",
  body_focus: "Focus",
  muscle_group: "Muscles",
};
/** Groupings with one bucket per workout, so the rows add up to a meaningful total. */
const SINGLE_BUCKET: ReadonlySet<Dimension> = new Set(["modality", "person", "duration", "music", "year"]);
/** Labels for stats_completion's "(none)" bucket. */
const NONE_LABEL: Record<Dimension, string> = {
  modality: "No modality",
  person: "No trainer",
  duration: "No duration",
  music: "No music listed",
  year: "No release date",
  equipment: "No equipment",
  body_focus: "No body focus",
  muscle_group: "No muscle group",
  theme: "No theme",
};

/** Drops the filters this page has no control for. */
function statsFilter(params: Awaited<Params>): WorkoutFilter {
  const f = filterFromSearchParams(params);
  return { modality: f.modality, people: f.people?.slice(0, 1) };
}

function filterQuery(filter: WorkoutFilter, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams();
  if (filter.modality) q.set("modality", filter.modality);
  if (filter.people?.length) q.set("people", filter.people.join(","));
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  return q.toString();
}

const lede = "-mt-1.5 max-w-[34em] text-[13.5px] leading-[1.45] text-muted-foreground";

/**
 * The ::after makes the whole table row clickable. It is anchored to the link's <td>, not the <tr>, which is not a
 * containing block in every engine (WebKit). -left-16 and -right-20 match the widths of the columns on either side.
 */
const stretchedLink =
  "font-medium text-foreground underline decoration-muted-foreground decoration-1 underline-offset-3 outline-none transition-colors group-hover/idle:decoration-current after:absolute after:inset-y-0 after:-right-20 after:-left-16 focus-visible:after:focus-outline-inset";

export default function StatsPage({ searchParams }: PageProps<"/stats">) {
  return (
    <>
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

async function Summary() {
  await requireViewer("/stats");
  const supabase = await createClient();
  const today = await readerToday();
  const { data, error } = await supabase.rpc("stats_summary", { p_today: today });
  if (error) throw new Error(error.message);
  const s = data as {
    total: number;
    done: number;
    done_this_month: number;
    done_this_year: number;
    last_done_on: string | null;
  };
  const month = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(today));
  const year = today.slice(0, 4);
  return (
    <StatLedger as="ul">
      <StatFigure
        as="li"
        label="Done"
        value={s.done.toLocaleString()}
        caption={`of ${s.total.toLocaleString()} workouts`}
      />
      <StatFigure as="li" label="Complete" value={percent(s.done, s.total)} caption="of the catalog">
        <ProgressBar value={s.done} max={s.total} className="mb-[7px] w-full max-w-[140px]" />
      </StatFigure>
      <StatFigure as="li" label="This month" value={s.done_this_month.toLocaleString()} caption={`in ${month}`} />
      <StatFigure
        as="li"
        label="This year"
        value={s.done_this_year.toLocaleString()}
        caption={
          s.last_done_on
            ? `last on ${formatDay(s.last_done_on, { year: s.last_done_on.slice(0, 4) !== year })}`
            : `in ${year}`
        }
      />
    </StatLedger>
  );
}

/** Today in the reader's time zone. Call it after createClient(), which moves the render to request time. */
async function readerToday(): Promise<string> {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  return todayIn(pickTimeZone(cookieStore.get(TIME_ZONE_COOKIE)?.value, headerStore.get("x-vercel-ip-timezone")));
}

async function Filters({ searchParams }: { searchParams: Params }) {
  await requireViewer("/stats");
  const params = await searchParams;
  const filter = statsFilter(params);
  const dim = dimensionFrom(params, filter);
  const supabase = await createClient();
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
          options={(Object.keys(DIMENSIONS) as Dimension[]).map((value) => ({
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

function dimensionFrom(params: Awaited<Params>, filter: WorkoutFilter): Dimension {
  const by = typeof params.by === "string" ? params.by : "";
  if (Object.hasOwn(DIMENSIONS, by)) return by as Dimension;
  // Default to the next level down from what is already filtered.
  return filter.people?.length ? "year" : filter.modality ? "person" : "modality";
}

const MAX_ROWS = 25;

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
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("stats_completion", { p_dim: dim, p: filter as Json });
  if (error) throw new Error(error.message);
  return data ?? [];
});

const completionFor = (params: Awaited<Params>, filter: WorkoutFilter) =>
  completionRows(dimensionFrom(params, filter), filter.modality ?? "", filter.people?.[0] ?? "");

const matchesNothing = async (params: Awaited<Params>, filter: WorkoutFilter) =>
  (await completionFor(params, filter)).length === 0;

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
  await requireViewer("/stats");
  const params = await searchParams;
  const filter = statsFilter(params);
  const dim = dimensionFrom(params, filter);
  const data = await completionFor(params, filter);
  if (data.length === 0) return <NoMatch filter={filter} dim={dim} />;

  const rows = data.map((r) => ({
    none: r.bucket === "(none)",
    name: r.bucket === "(none)" ? NONE_LABEL[dim] : r.bucket,
    done: r.done,
    total: r.total,
    // Modality buckets carry names; the icon needs the slug.
    ...(dim === "modality" ? { modalitySlug: slugFromModalityName(r.bucket) } : {}),
  }));
  // Newest year and longest duration first; the unlabelled bucket always last.
  if (dim === "year" || dim === "duration")
    rows.sort((a, b) => Number(a.none) - Number(b.none) || b.name.localeCompare(a.name, undefined, { numeric: true }));
  const shown = rows.slice(0, MAX_ROWS);
  const title = `Completion by ${DIMENSIONS[dim].toLowerCase()}`;
  const done = rows.reduce((n, r) => n + r.done, 0);
  const total = rows.reduce((n, r) => n + r.total, 0);

  return (
    <Section
      id="stats-completion"
      title={title}
      meta={SINGLE_BUCKET.has(dim) && total > 0 ? `${done.toLocaleString()} of ${total.toLocaleString()}` : undefined}
      className="mt-3.5"
    >
      <p className={lede}>Weekly releases and program episodes.</p>
      <MeterList rows={shown} label={title} />
      {rows.length > MAX_ROWS && (
        <details className="group/more">
          <summary
            className={cn(
              "inline-flex cursor-pointer list-none items-center gap-1 text-[13px] font-medium max-sm:tap-target [&::-webkit-details-marker]:hidden",
              inlineFocus,
            )}
          >
            {rows.length - MAX_ROWS} more
            <ChevronDownIcon
              aria-hidden
              className="size-[15px] text-muted-foreground transition-transform group-open/more:rotate-180"
              strokeWidth={1.75}
            />
          </summary>
          <MeterList
            rows={rows.slice(MAX_ROWS)}
            label={`More completion by ${DIMENSIONS[dim].toLowerCase()}`}
            className="mt-1"
          />
        </details>
      )}
    </Section>
  );
}

async function Missing({ searchParams }: { searchParams: Params }) {
  await requireViewer("/stats");
  const params = await searchParams;
  const filter = statsFilter(params);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("stats_missing", { p: filter as Json });
  if (error) throw new Error(error.message);

  const byModality = new Map<string, NonNullable<typeof data>>();
  for (const r of data ?? []) byModality.set(r.modality, [...(byModality.get(r.modality) ?? []), r]);
  // Completion already shows NoMatch for the whole page.
  if (byModality.size === 0 && (await matchesNothing(params, filter))) return null;
  const single = byModality.size === 1;
  const missingAll = (data ?? []).reduce((n, r) => n + r.missing, 0);

  return (
    <Section
      id="stats-missing"
      title="Missing episodes"
      meta={byModality.size > 0 ? `${missingAll.toLocaleString()} missing` : undefined}
      className="mt-3.5"
    >
      <p className={lede}>
        {byModality.size === 0
          ? "Episodes are tracked for weekly releases only, and these filters match none."
          : "Weekly releases you haven't done, as episode ranges per trainer. Program episodes are left out."}
      </p>
      {byModality.size > 0 && (
        <ul className="flex flex-col divide-y border-b">
          {[...byModality.entries()].map(([modality, rows]) => {
            const missing = rows.reduce((n, r) => n + r.missing, 0);
            const total = rows.reduce((n, r) => n + r.total, 0);
            return (
              <li key={modality}>
                <details open={single} className="group/missing">
                  <summary className="-mx-2 flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-2 py-2.5 focus-ring-inset [&::-webkit-details-marker]:hidden">
                    <ModalityMark slug={rows[0]?.modality_slug} name={modality} className="text-[14.5px] font-medium" />
                    <span className="flex shrink-0 items-center gap-2 text-[13px] text-muted-foreground tabular-nums">
                      {missing === 0 ? (
                        "All done"
                      ) : (
                        <span>
                          <b className="font-semibold text-foreground">{missing.toLocaleString()}</b> of{" "}
                          {total.toLocaleString()} missing
                        </span>
                      )}
                      <ChevronDownIcon
                        aria-hidden
                        className="size-[15px] transition-transform group-open/missing:rotate-180"
                        strokeWidth={1.75}
                      />
                    </span>
                  </summary>
                  {/* Indented by ModalityMark's icon (1.15em) and gap, to line up with the modality name. */}
                  <ul className="mb-2 ml-[calc(14.5px*1.15+0.375rem)] flex flex-col divide-y border-t">
                    {rows.map((r) => {
                      const trainer = r.person ?? "No trainer";
                      const context = <span className="sr-only">{`: ${trainer}, ${modality}`}</span>;
                      const q = filterQuery({
                        modality: r.modality_slug,
                        people: r.person_slug ? [r.person_slug] : undefined,
                      });
                      return (
                        <li key={`${r.modality_slug}-${r.person_slug}`} className="flex flex-col gap-1 py-2.5">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                            <span className="text-[14.5px] font-medium">{trainer}</span>
                            <span className="text-[13px] text-muted-foreground tabular-nums">
                              {r.done} / {r.total} done
                            </span>
                          </div>
                          {r.missing > 0 ? (
                            <>
                              <p
                                className="line-clamp-2 text-[13px] break-words text-muted-foreground tabular-nums"
                                title={r.missing_ranges ?? undefined}
                              >
                                Missing Ep {r.missing_ranges ?? "(no episode numbers)"}
                              </p>
                              {/* The list can't filter on "no trainer": that link would show every trainer's rows. */}
                              {(r.person_slug || rows.length === 1) && (
                                <div className="mt-0.5 flex gap-4 text-[13px]">
                                  <Link
                                    href={`/workouts?${q}&status=not_done`}
                                    className={cn(textLink, "max-sm:tap-target")}
                                  >
                                    List them{context}
                                  </Link>
                                  {r.person_slug && (
                                    <Link href={`/workouts/bulk?${q}`} className={cn(textLink, "max-sm:tap-target")}>
                                      Bulk check-off{context}
                                    </Link>
                                  )}
                                </div>
                              )}
                            </>
                          ) : (
                            <p className="text-[13px] text-muted-foreground">All done.</p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

async function Calendar({ searchParams }: { searchParams: Params }) {
  await requireViewer("/stats");
  const params = await searchParams;
  const filter = statsFilter(params);
  const supabase = await createClient();
  const [weeks, idle] = await Promise.all([
    supabase.rpc("stats_release_weeks", { p: filter as Json }),
    supabase.rpc("stats_idle_periods", { p: filter as Json, p_min_weeks: 4 }),
  ]);
  if (weeks.error) throw new Error(weeks.error.message);
  if (idle.error) throw new Error(idle.error.message);
  const weekStats = (weeks.data ?? []) as WeekStat[];
  // Completion already shows NoMatch for the whole page.
  if (weekStats.length === 0 && (await matchesNothing(params, filter))) return null;
  const periods = [...(idle.data ?? [])]
    .sort((a, b) => b.weeks - a.weeks || b.from_week.localeCompare(a.from_week))
    .slice(0, 8);

  return (
    <>
      <Section id="stats-calendar" title="Release calendar" className="mt-3.5">
        {weekStats.length > 0 && (
          <p className={lede}>
            Each square is a week of releases (program episodes left out), shaded by how much of it you have done.{" "}
            <span className="pointer-fine:hidden">
              Tap a square to read it, then open the week from the line below.
            </span>
            <span className="hidden pointer-fine:inline">Hover over a square to read it; click to open the week.</span>
          </p>
        )}
        <div className={weekStats.length > 0 ? "mt-1" : "-mt-1.5"}>
          {/* Keyed so a picked week resets when the filters change. */}
          <ReleaseHeatmap key={filterQuery(filter)} weeks={weekStats} filterQuery={filterQuery(filter)} />
        </div>
      </Section>
      {periods.length > 0 && (
        <Section id="stats-idle" title="Longest idle stretches" className="mt-3.5">
          <p className={lede}>Release weeks in a row where you did nothing, four or more at a time.</p>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {/* stretchedLink's offsets match w-16 and w-20; change them together. */}
                <TableHead className="w-16">Weeks</TableHead>
                <TableHead>Stretch</TableHead>
                <TableHead className="w-20 text-right">Workouts</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {periods.map((p) => {
                const to = addDays(p.to_week, 6);
                return (
                  <TableRow key={p.from_week} className="group/idle h-11">
                    <TableCell className="font-display text-xl leading-none">{p.weeks}</TableCell>
                    <TableCell className="relative">
                      <Link
                        href={`/workouts?${filterQuery(filter, { released_from: p.from_week, released_to: to })}`}
                        className={stretchedLink}
                      >
                        {formatDateRange(p.from_week, to)}
                      </Link>
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">{p.released.toLocaleString()}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Section>
      )}
    </>
  );
}
