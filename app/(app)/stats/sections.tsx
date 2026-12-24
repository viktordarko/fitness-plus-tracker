import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import { ModalityMark } from "@/components/modality-mark";
import { Section } from "@/components/section-heading";
import { StatFigure, StatLedger } from "@/components/stat-figure";
import { MeterList } from "@/components/stats/meter-list";
import { ProgressBar } from "@/components/stats/progress-bar";
import { ReleaseHeatmap, type WeekStat } from "@/components/stats/release-heatmap";
import { inlineFocus, textLink } from "@/components/text-link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Database } from "@/lib/database.types";
import { formatDateRange, formatDay } from "@/lib/dates";
import type { WorkoutFilter } from "@/lib/filters/workout-filter";
import { addDays, formatCount, percent } from "@/lib/format";
import { slugFromModalityName } from "@/lib/modality";
import { cn } from "@/lib/utils";

/** The sections as plain views: page.tsx fills them for members, local-sections.tsx for signed-out visitors. */

type Functions = Database["public"]["Functions"];

export const DIMENSIONS = {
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
export type Dimension = keyof typeof DIMENSIONS;
/** Shorter names, so every choice fits the filter strip on a phone. */
export const DIMENSION_SHORT: Partial<Record<Dimension, string>> = {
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

export function filterQuery(filter: WorkoutFilter, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams();
  if (filter.modality) q.set("modality", filter.modality);
  if (filter.people?.length) q.set("people", filter.people.join(","));
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  return q.toString();
}

const lede = "-mt-1.5 max-w-[34em] text-[0.84375rem] leading-[1.45] text-muted-foreground";

/**
 * The ::after makes the whole table row clickable. It is anchored to the link's <td>, not the <tr>, which is not a
 * containing block in every engine (WebKit). -left-16 and -right-20 match the widths of the columns on either side.
 */
const stretchedLink =
  "font-medium text-foreground underline decoration-muted-foreground decoration-1 underline-offset-3 outline-none transition-colors group-hover/idle:decoration-current after:absolute after:inset-y-0 after:-right-20 after:-left-16 focus-visible:after:focus-outline-inset";

export interface SummaryStats {
  total: number;
  done: number;
  done_this_month: number;
  done_this_year: number;
  last_done_on: string | null;
}

export function SummaryView({ stats: s, today }: { stats: SummaryStats; today: string }) {
  const month = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(today));
  const year = today.slice(0, 4);
  return (
    <StatLedger as="ul">
      <StatFigure as="li" label="Done" value={formatCount(s.done)} caption={`of ${formatCount(s.total)} workouts`} />
      <StatFigure as="li" label="Complete" value={percent(s.done, s.total)} caption="of the catalog">
        <ProgressBar value={s.done} max={s.total} className="mb-1.75 w-full max-w-35" />
      </StatFigure>
      <StatFigure as="li" label="This month" value={formatCount(s.done_this_month)} caption={`in ${month}`} />
      <StatFigure
        as="li"
        label="This year"
        value={formatCount(s.done_this_year)}
        caption={
          s.last_done_on
            ? `last on ${formatDay(s.last_done_on, { year: s.last_done_on.slice(0, 4) !== year })}`
            : `in ${year}`
        }
      />
    </StatLedger>
  );
}

const MAX_ROWS = 25;

export interface CompletionProps {
  data: Functions["stats_completion"]["Returns"];
  dim: Dimension;
}

export function CompletionView({ data, dim }: CompletionProps) {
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
    rows.sort((a, b) => Number(a.none) - Number(b.none) || b.name.localeCompare(a.name, "en", { numeric: true }));
  const shown = rows.slice(0, MAX_ROWS);
  const title = `Completion by ${DIMENSIONS[dim].toLowerCase()}`;
  const done = rows.reduce((n, r) => n + r.done, 0);
  const total = rows.reduce((n, r) => n + r.total, 0);

  return (
    <Section
      id="stats-completion"
      title={title}
      meta={SINGLE_BUCKET.has(dim) && total > 0 ? `${formatCount(done)} of ${formatCount(total)}` : undefined}
      className="mt-3.5"
    >
      <p className={lede}>Weekly releases and program episodes.</p>
      <MeterList rows={shown} label={title} />
      {rows.length > MAX_ROWS && (
        <details className="group/more">
          <summary
            className={cn(
              "inline-flex cursor-pointer list-none items-center gap-1 text-[0.8125rem] font-medium max-sm:tap-target [&::-webkit-details-marker]:hidden",
              inlineFocus,
            )}
          >
            {rows.length - MAX_ROWS} more
            <ChevronDownIcon
              aria-hidden
              className="size-3.75 text-muted-foreground transition-transform group-open/more:rotate-180"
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

export interface MissingProps {
  data: Functions["stats_missing"]["Returns"];
  signedIn: boolean;
}

export function MissingView({ data, signedIn }: MissingProps) {
  const byModality = new Map<string, typeof data>();
  for (const r of data) byModality.set(r.modality, [...(byModality.get(r.modality) ?? []), r]);
  const single = byModality.size === 1;
  const missingAll = data.reduce((n, r) => n + r.missing, 0);

  return (
    <Section
      id="stats-missing"
      title="Missing episodes"
      meta={byModality.size > 0 ? `${formatCount(missingAll)} missing` : undefined}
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
                    <ModalityMark
                      slug={rows[0]?.modality_slug}
                      name={modality}
                      className="text-[0.90625rem] font-medium"
                    />
                    <span className="flex shrink-0 items-center gap-2 text-[0.8125rem] text-muted-foreground tabular-nums">
                      {missing === 0 ? (
                        "All done"
                      ) : (
                        <span>
                          <b className="font-semibold text-foreground">{formatCount(missing)}</b> of{" "}
                          {formatCount(total)} missing
                        </span>
                      )}
                      <ChevronDownIcon
                        aria-hidden
                        className="size-3.75 transition-transform group-open/missing:rotate-180"
                        strokeWidth={1.75}
                      />
                    </span>
                  </summary>
                  {/* Indented by ModalityMark's icon (1.15em) and gap, to line up with the modality name. */}
                  <ul className="mb-2 ml-[calc(0.90625rem*1.15+0.375rem)] flex flex-col divide-y border-t">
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
                            <span className="text-[0.90625rem] font-medium">{trainer}</span>
                            <span className="text-[0.8125rem] text-muted-foreground tabular-nums">
                              {r.done} / {r.total} done
                            </span>
                          </div>
                          {r.missing > 0 ? (
                            <>
                              <p
                                className="line-clamp-2 text-[0.8125rem] wrap-break-word text-muted-foreground tabular-nums"
                                title={r.missing_ranges ?? undefined}
                              >
                                Missing Ep {r.missing_ranges || "(no episode numbers)"}
                              </p>
                              {/* The list can't filter on "no trainer": that link would show every trainer's rows. */}
                              {(r.person_slug || rows.length === 1) && (
                                <div className="mt-0.5 flex gap-4 text-[0.8125rem]">
                                  <Link
                                    href={`/workouts?${q}${signedIn ? "&status=not_done" : ""}`}
                                    className={cn(textLink, "max-sm:tap-target")}
                                  >
                                    {signedIn ? "List them" : "List all"}
                                    {context}
                                  </Link>
                                  {signedIn && r.person_slug && (
                                    <Link href={`/workouts/bulk?${q}`} className={cn(textLink, "max-sm:tap-target")}>
                                      Bulk check-off{context}
                                    </Link>
                                  )}
                                </div>
                              )}
                            </>
                          ) : (
                            <p className="text-[0.8125rem] text-muted-foreground">All done.</p>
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

export interface CalendarProps {
  weeks: WeekStat[];
  idle: Functions["stats_idle_periods"]["Returns"];
  filter: WorkoutFilter;
}

export function CalendarView({ weeks, idle, filter }: CalendarProps) {
  const periods = [...idle].sort((a, b) => b.weeks - a.weeks || b.from_week.localeCompare(a.from_week)).slice(0, 8);

  return (
    <>
      <Section id="stats-calendar" title="Release calendar" className="mt-3.5">
        {weeks.length > 0 && (
          <p className={lede}>
            Each square is a week of releases ({filter.exclude_modalities && "hidden modalities and "}program episodes
            left out), shaded by how much of it you have done.{" "}
            <span className="pointer-fine:hidden">
              Tap a square to read it, then open the week from the line below.
            </span>
            <span className="hidden pointer-fine:inline">Hover over a square to read it; click to open the week.</span>
          </p>
        )}
        <div className={weeks.length > 0 ? "mt-1" : "-mt-1.5"}>
          {/* Keyed so a picked week resets when the filters change. */}
          <ReleaseHeatmap key={JSON.stringify(filter)} weeks={weeks} filterQuery={filterQuery(filter)} />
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
                    <TableCell className="text-right text-muted-foreground">{formatCount(p.released)}</TableCell>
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
