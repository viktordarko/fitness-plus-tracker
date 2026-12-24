"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { OlderWorkouts } from "@/app/api/workouts/route";
import { ButtonLink } from "@/components/ui/button";
import { WeekSection } from "@/components/workouts/week-header";
import { WorkoutRow } from "@/components/workouts/workout-row";
import { parseWorkoutCursor, withCursor } from "@/lib/cursor";
import { formatDay, isoWeek, startOfIsoWeek } from "@/lib/dates";
import { HIDE_PARAM } from "@/lib/filters/hidden";
import { fromSearch, toSearch } from "@/lib/search-params";
import { titleStartsWith } from "@/lib/title-match";
import {
  isListed,
  keepList,
  listKey,
  shownPage,
  startOlder,
  useLoadedList,
  type ListedWorkout,
  type ListInfo,
  type WorkoutPage,
} from "@/lib/workout-lists";

/** Starts loading about a phone screen and a half before the end. */
const LOAD_AHEAD = "0px 0px 1200px";
/** A connection that hangs would otherwise never offer "Try again". */
const OLDER_TIMEOUT_MS = 20_000;

async function fetchOlder(search: string, after: string, hidden: string): Promise<OlderWorkouts | null> {
  const params = new URLSearchParams(withCursor(search, after));
  if (hidden) params.set(HIDE_PARAM, hidden);
  try {
    const response = await fetch(`/api/workouts?${params}`, {
      signal: AbortSignal.timeout(OLDER_TIMEOUT_MS),
    });
    return response.ok ? ((await response.json()) as OlderWorkouts) : null;
  } catch {
    return null;
  }
}

/** Older rows join the list as the reader nears its end. Without JavaScript, the link opens them as a page. */
export function WorkoutList({ first, search, viewerId, status, hidden }: ListInfo & { first: WorkoutPage }) {
  const router = useRouter();
  // In state, because on Back the browser is at the other entry before React has replaced this list.
  const [key, setKey] = useState(() => listKey(search));
  const { rows, next } = shownPage(first, { viewerId, hidden }, useLoadedList(key));
  useLayoutEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- a link's history entry exists only after the commit
    setKey(keepList({ search, viewerId, status, hidden }, first));
  }, [search, viewerId, status, hidden, first]);

  const [request, setRequest] = useState<{ key: string; after: string; failed: boolean } | null>(null);
  const current = request?.key === key && request.after === next ? request : null;
  const idle = current === null;
  const failed = current?.failed === true;
  const loading = current?.failed === false;

  async function loadOlder() {
    if (next === null || loading) return;
    const sent = { key, after: next, failed: false };
    setRequest(sent);
    const addRows = startOlder(key, next);
    const page = await fetchOlder(search, next, hidden);
    const shown = list.current?.querySelectorAll("li").length ?? 0;
    const linkHadFocus = end.current?.contains(document.activeElement);
    // Anything but an answer for this list waits for a tap, so that it can't ask over and over.
    const answered = page?.viewerId === viewerId && addRows(page);
    setRequest((r) => (r === sent ? (answered ? null : { ...sent, failed: true }) : r));
    if (answered) {
      // The rows push the link down: keyboards and screen readers go on from the first new one.
      if (linkHadFocus)
        requestAnimationFrame(() =>
          list.current?.querySelectorAll("li")[shown]?.querySelector("a")?.focus({ preventScroll: true }),
        );
    } else if (page?.viewerId === null) {
      // The session ended. A refresh would go on as a visitor, whose ticks stay in this browser.
      // Replaces the list: going Back to it would only lead here again.
      router.replace(`/login?next=${encodeURIComponent(search ? `/workouts?${search}` : "/workouts")}`);
    } else if (page) router.refresh();
  }

  const list = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const onNearEnd = useEffectEvent(() => void loadOlder());
  useEffect(() => {
    if (next === null || !idle || !end.current) return;
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && onNearEnd(), {
      rootMargin: LOAD_AHEAD,
    });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [next, idle]);

  return (
    <div className="flex flex-col">
      <div ref={list}>
        <Weeks rows={rows} complete={next === null} search={search} viewerId={viewerId} status={status} />
      </div>
      {next !== null && (
        <div ref={end} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-4">
          <ButtonLink
            href={`/workouts?${withCursor(search, next)}`}
            prefetch={false}
            onNavigate={(event) => {
              event.preventDefault();
              void loadOlder();
            }}
            variant="outline"
            className="w-full sm:w-auto"
          >
            {failed ? "Try again" : loading ? "Loading…" : "Older workouts"}
          </ButtonLink>
          <p role="status" className="text-[0.84375rem] leading-snug text-muted-foreground">
            {failed && "Couldn't load older workouts."}
            {loading && <span className="sr-only">Loading older workouts</span>}
          </p>
        </div>
      )}
    </div>
  );
}

/** The list's Suspense fallback. On Back it shows the same rows at once, or the browser couldn't return to its place. */
export function KeptWorkoutList({ children }: { children: ReactNode }) {
  // In the order that the page's own params have: the address bar may split a repeated name.
  const loaded = useLoadedList(listKey(toSearch(fromSearch(useSearchParams()))));
  if (!loaded || loaded.outdated) return children;
  return <Weeks {...loaded} complete={loaded.next === null} />;
}

const weekKey = (releaseDate: string | null) => (releaseDate ? startOfIsoWeek(releaseDate) : "none");

function groupByWeek(rows: ListedWorkout[]): Array<{ key: string; rows: ListedWorkout[] }> {
  const groups: Array<{ key: string; rows: ListedWorkout[] }> = [];
  for (const row of rows) {
    const key = weekKey(row.facts.releaseDate);
    const last = groups.at(-1);
    if (last?.key === key) last.rows.push(row);
    else groups.push({ key, rows: [row] });
  }
  return groups;
}

function Weeks({
  rows,
  complete,
  search,
  viewerId,
  status,
}: Omit<ListInfo, "hidden"> & { rows: ListedWorkout[]; /** No older rows follow. */ complete: boolean }) {
  const groups = groupByWeek(rows.filter((w) => isListed(w, status)));
  // A week's count is exact only when neither end of the list cuts the week off.
  const start = parseWorkoutCursor(new URLSearchParams(search).get("after") ?? undefined);
  const isWhole = (key: string, index: number) =>
    (index > 0 || start === null || weekKey(start.releaseDate) !== key) && (index < groups.length - 1 || complete);

  return (
    <div className="flex flex-col gap-4.5">
      {groups.map((group, index) => (
        <ReleaseWeek
          key={group.key}
          week={group.key}
          rows={group.rows}
          exactCount={isWhole(group.key, index)}
          signedIn={viewerId !== null}
        />
      ))}
    </div>
  );
}

/** Most titles open with the modality, so the meta names it only when the title doesn't. */
function ReleaseWeek({
  week,
  rows,
  exactCount,
  signedIn,
}: {
  week: string;
  rows: ListedWorkout[];
  exactCount: boolean;
  signedIn: boolean;
}) {
  const count = rows.length;
  return (
    <WeekSection
      title={week === "none" ? "No release date" : `Week ${isoWeek(week).week}`}
      detail={week === "none" ? null : formatDay(week)}
      aside={exactCount && `${count} workout${count === 1 ? "" : "s"}`}
    >
      {rows.map(({ id, title, artworkUrl, facts, state }) => (
        <WorkoutRow
          key={id}
          workoutId={id}
          title={title}
          modalitySlug={facts.modality.slug}
          episode={facts.episode}
          durationMin={facts.durationMin}
          musicGenre={facts.music}
          artworkUrl={artworkUrl}
          meta={[titleStartsWith(title, facts.modality.name) ? null : facts.modality.name]}
          state={state}
          facts={signedIn ? null : facts}
          toggleLabel={facts.episode !== null ? `${title}, episode ${facts.episode}` : title}
        />
      ))}
    </WeekSection>
  );
}
