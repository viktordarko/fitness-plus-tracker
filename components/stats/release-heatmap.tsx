"use client";

import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { inlineFocus, textLink } from "@/components/text-link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDay, startOfIsoWeek } from "@/lib/dates";
import { addDays, percent } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface WeekStat {
  week_start: string;
  released: number;
  done: number;
}

const WEEKS = 53;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The palest fill is too faint on its own, so "None done" also gets an edge. */
const LEVELS = [
  { label: "None done", fill: "bg-viz-seq-0 inset-ring inset-ring-toggle" },
  { label: "Under a third", fill: "bg-viz-seq-1" },
  { label: "Under two thirds", fill: "bg-viz-seq-2" },
  { label: "Most", fill: "bg-viz-seq-3" },
  { label: "All done", fill: "bg-viz-seq-4" },
] as const;
/** A dot, so it can't be mistaken for "None done". The slot keeps its full size: reveal() measures it. */
const NO_RELEASE = "grid place-items-center before:size-1 before:rounded-full before:bg-toggle";
/** The calendar and its keys opt out of forced-colours mode, which would drop their fills and inset rings. */
const SWATCH = "size-3 shrink-0 rounded-[2px] forced-color-adjust-none";
const TRACKS = { gridTemplateColumns: `repeat(${WEEKS}, var(--cell))`, gridAutoRows: "var(--cell)" };
const REVEAL_MARGIN = 12;

function level(w: WeekStat): 0 | 1 | 2 | 3 | 4 {
  const share = w.done / w.released;
  if (share === 0) return 0;
  if (share < 1 / 3) return 1;
  if (share < 2 / 3) return 2;
  if (share < 1) return 3;
  return 4;
}

/** Column of a Monday within its calendar year: 0..52. */
function column(iso: string): number {
  const d = new Date(`${iso}T00:00:00Z`);
  return Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000 / 7);
}

/** Each year's 53 columns, holding the week's index in `weeks` where there is one. */
function slotsByYear(weeks: WeekStat[]): Map<number, Array<number | undefined>> {
  const byYear = new Map<number, Array<number | undefined>>();
  weeks.forEach((w, i) => {
    const year = Number(w.week_start.slice(0, 4));
    const row = byYear.get(year) ?? Array.from({ length: WEEKS }, (): number | undefined => undefined);
    row[column(w.week_start)] = i;
    byYear.set(year, row);
  });
  return byYear;
}

/** The filled slot nearest to `col`, the earlier one on a tie. */
function nearest(row: ReadonlyArray<number | undefined>, col: number): number | undefined {
  for (let d = 0; d < WEEKS; d++) {
    const before = row[col - d];
    if (before !== undefined) return before;
    const after = row[col + d];
    if (after !== undefined) return after;
  }
  return undefined;
}

/** Scrolls sideways only, unlike scrollIntoView, and stops where the first visible column is whole. */
function reveal(scroller: HTMLElement | null, grid: HTMLElement | null, i: number) {
  const cell = grid?.querySelector<HTMLElement>(`[data-i="${i}"]`);
  // Every slot is a full-size grid item, so the first two give the pitch (cell + gap).
  const [a, b] = grid ? [grid.children[0], grid.children[1]] : [];
  if (!scroller || !cell || !(a instanceof HTMLElement) || !(b instanceof HTMLElement)) return;
  // The scroller is the cells' offsetParent, so offsetLeft is in its scroll coordinates.
  const pitch = b.offsetLeft - a.offsetLeft;
  const gap = pitch - a.offsetWidth;
  const left = cell.offsetLeft - REVEAL_MARGIN;
  const right = cell.offsetLeft + cell.offsetWidth + REVEAL_MARGIN;
  const view = scroller.clientWidth;
  if (pitch <= 0) {
    if (right > scroller.scrollLeft + view) scroller.scrollLeft = right - view;
    else if (left < scroller.scrollLeft) scroller.scrollLeft = Math.max(0, left);
    return;
  }
  // Stop k hides exactly the columns before k.
  const stop = (k: number) => (k <= 0 ? 0 : a.offsetLeft + k * pitch - gap);
  if (right > scroller.scrollLeft + view) {
    const k = Math.ceil((right - view - a.offsetLeft + gap) / pitch);
    const max = scroller.scrollWidth - view;
    // Past the end the browser would clamp mid-column, so go one stop back if the cell still shows.
    let to = stop(k);
    if (to > max && stop(k - 1) + view >= cell.offsetLeft + cell.offsetWidth) to = stop(k - 1);
    scroller.scrollLeft = Math.min(to, max);
  } else if (left < scroller.scrollLeft) {
    scroller.scrollLeft = stop(Math.floor((left - a.offsetLeft + gap) / pitch));
  }
}

/**
 * role="application" makes screen readers pass the arrow keys through. The readout is a live region, so moving
 * around changes it only when someone picks a week: it keeps the last one on blur or pointer leave, and Escape goes back
 * to the newest.
 * Remount it (key) when the filters change, or a picked week points into another set of weeks.
 */
export function ReleaseHeatmap({ weeks, filterQuery }: { weeks: WeekStat[]; filterQuery: string }) {
  const router = useRouter();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const pointerType = useRef("mouse");
  const hintId = useId();
  const [active, setActive] = useState<number | null>(null);

  const slots = slotsByYear(weeks);
  const years = [...slots.keys()].sort((a, b) => b - a);

  // The newest weeks can start out of view, toward the right end of the top row.
  useEffect(() => reveal(scrollerRef.current, gridRef.current, weeks.length - 1), [weeks]);

  const oldest = weeks[0];
  const newest = weeks.at(-1);
  if (!oldest || !newest) {
    return (
      <p className="text-[13.5px] leading-[1.45] text-muted-foreground">No weekly releases match these filters.</p>
    );
  }

  const latest = weeks.length - 1;
  const weekHref = (weekStart: string) => {
    const params = new URLSearchParams(filterQuery);
    params.set("released_from", weekStart);
    params.set("released_to", addDays(weekStart, 6));
    return `/workouts?${params.toString()}`;
  };
  const open = (i: number) => {
    const week = weeks[i];
    if (week) router.push(weekHref(week.week_start));
  };

  /** The week a navigation key moves to, or undefined for any other key. */
  const step = (key: string, current: number, toEnd: boolean): number | undefined => {
    const week = weeks[current];
    if (!week) return undefined;
    const weekStart = week.week_start;
    const col = column(weekStart);
    const row = years.indexOf(Number(weekStart.slice(0, 4)));
    const yearRow = (r: number) => {
      const year = years[r];
      return year === undefined ? [] : (slots.get(year) ?? []);
    };
    switch (key) {
      case "ArrowLeft":
        return Math.max(0, current - 1);
      case "ArrowRight":
        return Math.min(latest, current + 1);
      // Rows run newest year first. Index ±52 would drift: years have 52 or 53 Mondays and rows have gaps.
      case "ArrowUp":
        return row > 0 ? (nearest(yearRow(row - 1), col) ?? current) : current;
      case "ArrowDown":
        return row < years.length - 1 ? (nearest(yearRow(row + 1), col) ?? current) : current;
      case "Home":
        return toEnd ? 0 : (nearest(yearRow(row), 0) ?? current);
      case "End":
        return toEnd ? latest : (nearest(yearRow(row), WEEKS - 1) ?? current);
      default:
        return undefined;
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      open(active ?? latest);
      return;
    }
    if (event.key === "Escape") {
      setActive(null);
      return;
    }
    const next = step(event.key, active ?? latest, event.ctrlKey || event.metaKey);
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
    reveal(scrollerRef.current, gridRef.current, next);
  };

  const cellAt = (e: React.PointerEvent | React.MouseEvent): number | null => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
    return cell ? Number(cell.dataset.i) : null;
  };
  const shownAt = active !== null && active < weeks.length ? active : latest;
  const shown = weeks[shownAt] ?? newest;

  return (
    <div className="flex flex-col [--cell:14px] sm:[--cell:12px]">
      <div className="flex rounded-sm has-[:focus-visible]:focus-outline">
        {/* Outside the scroller, so the years stay put while the weeks scroll sideways. */}
        <div
          aria-hidden
          className="flex w-9 shrink-0 flex-col gap-0.5 border-r pt-[18px] pr-1.5 pb-1 text-right text-[11px] text-muted-foreground tabular-nums"
        >
          {years.map((year) => (
            <span key={year} className="h-(--cell) leading-(--cell)">
              {year}
            </span>
          ))}
        </div>
        <div ref={scrollerRef} className="relative ml-[3px] min-w-0 flex-1 overflow-x-auto px-[3px] pb-1">
          <div
            aria-hidden
            className="grid h-[18px] w-max gap-x-0.5 text-[11px] leading-3 whitespace-nowrap text-muted-foreground"
            style={{ gridTemplateColumns: TRACKS.gridTemplateColumns }}
          >
            {MONTHS.map((m, i) => (
              <span key={m} style={{ gridColumnStart: 1 + Math.floor((i * 365.25) / 12 / 7) }}>
                {m}
              </span>
            ))}
          </div>
          <div
            ref={gridRef}
            role="application"
            aria-roledescription="release calendar"
            aria-label="Release weeks, newest year first"
            aria-describedby={hintId}
            tabIndex={0}
            onKeyDown={onKeyDown}
            onFocus={(e) => {
              // A click or tap focuses the grid too, but picks its own week.
              if (e.currentTarget.matches(":focus-visible")) setActive((a) => a ?? latest);
            }}
            onPointerDown={(e) => {
              pointerType.current = e.pointerType;
            }}
            onPointerMove={(e) => {
              // Mouse only: a finger dragging the grid sideways must not pick weeks.
              // Over a gap keep the last week, and add no onPointerLeave: the live readout must not change unasked.
              if (e.pointerType !== "mouse") return;
              const i = cellAt(e);
              if (i !== null) setActive(i);
            }}
            onClick={(e) => {
              const i = cellAt(e);
              if (i === null) return;
              // A first tap only picks the week, so the readout can be read before a second one opens it.
              if (pointerType.current === "mouse" || active === i) open(i);
              else setActive(i);
            }}
            className="grid w-max cursor-pointer gap-0.5 forced-color-adjust-none outline-none"
            style={TRACKS}
          >
            {years.map((year) => (
              <Row
                key={year}
                year={year}
                slots={slots.get(year)!}
                weeks={weeks}
                first={oldest.week_start}
                last={newest.week_start}
                active={active}
              />
            ))}
          </div>
        </div>
      </div>
      <p id={hintId} className="sr-only">
        Arrow keys move a week at a time, up and down a year. Enter opens the week&apos;s workouts.
      </p>

      {/* The link sits outside the live region, so only the week itself is announced. */}
      <div className="mt-3 flex min-h-5 items-center justify-between gap-3">
        <p role="status" className="flex min-w-0 items-center text-[13px] text-muted-foreground tabular-nums">
          <span aria-hidden className={cn("mr-2", SWATCH, LEVELS[level(shown)].fill)} />
          <span className="min-w-0 truncate">
            <b className="font-semibold text-foreground">
              {shown.done} of {shown.released} done
            </b>
            <span aria-hidden className="mx-[0.3em] opacity-70">
              ·
            </span>
            {/* Depends on the week shown, not on `active`, so picking the newest week announces nothing. */}
            {shownAt === latest ? "latest week, " : "week of "}
            {/* Phones leave out the weekday (always Monday), so the line and its link fit. */}
            <span className="sm:hidden">{formatDay(shown.week_start, { weekday: false })}</span>
            <span className="max-sm:hidden">{formatDay(shown.week_start)}</span>
          </span>
        </p>
        <Link
          href={weekHref(shown.week_start)}
          prefetch={false}
          aria-label={`Open week of ${formatDay(shown.week_start)}`}
          className={cn(textLink, "inline-flex shrink-0 items-center text-[13px] max-sm:tap-target")}
        >
          Open<span className="max-sm:hidden">&nbsp;week</span>
          <ChevronRightIcon aria-hidden className="ml-0.5 size-[15px] text-muted-foreground" strokeWidth={1.75} />
        </Link>
      </div>

      <ul
        aria-label="Legend"
        className="mt-2.5 flex flex-wrap gap-x-3.5 gap-y-1.5 border-t pt-2.5 text-xs text-muted-foreground"
      >
        <li className="flex items-center gap-1.5">
          <span aria-hidden className={cn("size-3 forced-color-adjust-none", NO_RELEASE)} />
          No release
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className={cn(SWATCH, LEVELS[0].fill)} />
          None
        </li>
        <li className="flex items-center gap-[3px]">
          {LEVELS.slice(1, 4).map((l) => (
            <span key={l.label} aria-hidden title={l.label} className={cn(SWATCH, l.fill)} />
          ))}
          <span className="ml-1">Part done</span>
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className={cn(SWATCH, LEVELS[4].fill)} />
          All done
        </li>
      </ul>

      <details className="group/table mt-3">
        <summary
          className={cn(
            "inline-flex cursor-pointer list-none items-center gap-1 text-[13px] font-medium text-foreground max-sm:tap-target [&::-webkit-details-marker]:hidden",
            inlineFocus,
          )}
        >
          <span className="group-open/table:hidden">Show as a table</span>
          <span className="hidden group-open/table:inline">Hide the table</span>
          <ChevronDownIcon
            aria-hidden
            className="size-[15px] text-muted-foreground transition-transform group-open/table:rotate-180"
            strokeWidth={1.75}
          />
        </summary>
        <Table className="mt-2 text-[13px]">
          <TableHeader ruled>
            <TableRow>
              {/* pl-1 keeps the table's scroller from cutting off a focused week link's outline. */}
              <TableHead className="first:pl-1">Week of</TableHead>
              <TableHead className="text-right">Released</TableHead>
              <TableHead className="text-right">Done</TableHead>
              <TableHead className="text-right">Share</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...weeks].reverse().map((w) => (
              <TableRow key={w.week_start}>
                <TableCell className="py-2 first:pl-1">
                  {/* The equivalent control for the small calendar cells. */}
                  <Link href={weekHref(w.week_start)} prefetch={false} className={textLink}>
                    {formatDay(w.week_start)}
                  </Link>
                </TableCell>
                <TableCell className="py-2 text-right">{w.released}</TableCell>
                <TableCell className="py-2 text-right">{w.done}</TableCell>
                <TableCell className="py-2 text-right font-semibold">{percent(w.done, w.released)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </details>
    </div>
  );
}

function Row({
  year,
  slots,
  weeks,
  first,
  last,
  active,
}: {
  year: number;
  slots: Array<number | undefined>;
  weeks: WeekStat[];
  first: string;
  last: string;
  active: number | null;
}) {
  return (
    <>
      {slots.map((i, col) => {
        const w = i === undefined ? undefined : weeks[i];
        if (i === undefined || w === undefined) {
          // No weekly release: a dot within the data range, nothing outside it.
          // The last column is only a day or two long, so its Monday is often next year's.
          const monday = startOfIsoWeek(addDays(`${year}-01-01`, col * 7 + 6));
          const inRange = monday.startsWith(`${year}-`) && monday >= first && monday <= last;
          return <span key={col} className={inRange ? NO_RELEASE : undefined} />;
        }
        return (
          <span
            key={col}
            data-i={i}
            className={cn(
              "rounded-[2px]",
              LEVELS[level(w)].fill,
              // The grid opts out of forced-colours mode, so the outline must ask for the system text colour there.
              active === i &&
                "relative z-1 outline-[1.5px] outline-offset-[1.5px] outline-foreground outline-solid forced-colors:outline-[color:CanvasText]",
            )}
          />
        );
      })}
    </>
  );
}
