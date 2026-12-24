import type { Database } from "@/lib/database.types";
import { startOfIsoWeek } from "@/lib/dates";
import { formatEpisodeList } from "@/lib/filters/episodes";
import type { WorkoutFilter } from "@/lib/filters/workout-filter";
import type { LocalEntry, LocalLog } from "@/lib/local-log";
import type { WorkoutFacts } from "@/lib/workout-facts";

/** Adds a visitor's local log to the stats the database computed with nothing done. Mirrors supabase/schemas/70_stats.sql. */

type Rows<F extends "stats_completion" | "stats_missing" | "stats_release_weeks" | "stats_idle_periods"> =
  Database["public"]["Functions"][F]["Returns"];
type Filter = Pick<WorkoutFilter, "modality" | "exclude_modalities" | "people">;

/** The groupings an entry's facts can answer; tag groupings need an account. */
export const LOCAL_DIMENSIONS = ["modality", "person", "duration", "music", "year"] as const;
export type LocalDimension = (typeof LOCAL_DIMENSIONS)[number];

const BUCKET: Record<LocalDimension, (facts: WorkoutFacts) => string | null | undefined> = {
  modality: (f) => f.modality.name,
  person: (f) => f.person?.name,
  duration: (f) => (f.durationMin ? `${f.durationMin} min` : null),
  music: (f) => f.music,
  year: (f) => f.releaseDate?.slice(0, 4),
};

/** Leaves out workouts the catalog no longer shows, as the database's figures do. */
export function visibleLog(log: LocalLog, hidden: readonly string[]): LocalLog {
  return Object.fromEntries(Object.entries(log).filter(([id]) => !hidden.includes(id)));
}

function doneEntries(log: LocalLog, { modality, exclude_modalities: excluded, people }: Filter): LocalEntry[] {
  return Object.values(log).filter(
    ({ done, facts }) =>
      done &&
      (!modality || facts.modality.slug === modality) &&
      !excluded?.includes(facts.modality.slug) &&
      (!people?.length || (facts.person !== null && people.includes(facts.person.slug))),
  );
}

export function localSummary(log: LocalLog, today: string) {
  const done = doneEntries(log, {});
  const dates = done.flatMap((e) => (e.doneOn && e.doneOn <= today ? [e.doneOn] : [])).sort();
  return {
    done: done.length,
    done_this_month: dates.filter((d) => d.startsWith(today.slice(0, 7))).length,
    done_this_year: dates.filter((d) => d.startsWith(today.slice(0, 4))).length,
    last_done_on: dates.at(-1) ?? null,
  };
}

export function localCompletion(
  rows: Rows<"stats_completion">,
  log: LocalLog,
  dimension: LocalDimension,
  filter: Filter,
): Rows<"stats_completion"> {
  const buckets = doneEntries(log, filter).map((e) => BUCKET[dimension](e.facts) ?? "(none)");
  return rows.map((row) => ({ ...row, done: Math.min(buckets.filter((b) => b === row.bucket).length, row.total) }));
}

/** Two workouts can share an episode number, which stays missing until both are done. */
function withoutEpisodes(ranges: string, repeated: readonly number[], done: ReadonlyArray<number | null>): string {
  const count = (episodes: ReadonlyArray<number | null>, ep: number) => episodes.filter((e) => e === ep).length;
  const missing = ranges.split(", ").flatMap((range) => {
    const [from = 0, to = from] = range.split("–").map(Number);
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  });
  return formatEpisodeList(missing.filter((ep) => count(done, ep) <= count(repeated, ep)));
}

export function localMissing(rows: Rows<"stats_missing">, log: LocalLog, filter: Filter): Rows<"stats_missing"> {
  const weekly = doneEntries(log, filter).filter((e) => e.facts.weekly);
  return rows.map((row) => {
    const done = weekly.filter(
      ({ facts }) => facts.modality.slug === row.modality_slug && (facts.person?.slug ?? null) === row.person_slug,
    );
    if (done.length === 0) return row;
    return {
      ...row,
      done: Math.min(done.length, row.total),
      missing: Math.max(row.total - done.length, 0),
      // Null, whatever its type says, when none of the missing workouts has an episode number.
      missing_ranges:
        row.missing_ranges &&
        withoutEpisodes(
          row.missing_ranges,
          row.repeated_episodes ?? [],
          done.map((e) => e.facts.episode),
        ),
    };
  });
}

export function localWeeks(
  weeks: Rows<"stats_release_weeks">,
  log: LocalLog,
  filter: Filter,
): Rows<"stats_release_weeks"> {
  const done = doneEntries(log, filter).flatMap(({ facts }) =>
    facts.weekly && facts.releaseDate ? [startOfIsoWeek(facts.releaseDate)] : [],
  );
  return weeks.map((week) => ({
    ...week,
    done: Math.min(done.filter((w) => w === week.week_start).length, week.released),
  }));
}

/** Runs of at least `minWeeks` release weeks with nothing done. */
export function idlePeriods(weeks: Rows<"stats_release_weeks">, minWeeks: number): Rows<"stats_idle_periods"> {
  const periods: Rows<"stats_idle_periods"> = [];
  let run: Rows<"stats_idle_periods">[number] | null = null;
  for (const { week_start, released, done } of weeks) {
    if (done > 0) run = null;
    else if (run) {
      run.to_week = week_start;
      run.weeks += 1;
      run.released += released;
    } else {
      run = { from_week: week_start, to_week: week_start, weeks: 1, released };
      periods.push(run);
    }
  }
  return periods.filter((p) => p.weeks >= minWeeks);
}
