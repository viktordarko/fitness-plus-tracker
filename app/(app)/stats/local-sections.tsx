"use client";

import { useToday } from "@/components/workouts/use-today";
import type { WorkoutFilter } from "@/lib/filters/workout-filter";
import { useLocalLog } from "@/lib/local-log";
import {
  idlePeriods,
  localCompletion,
  localMissing,
  localSummary,
  localWeeks,
  visibleLog,
  type LocalDimension,
} from "@/lib/local-stats";
import {
  CalendarView,
  CompletionView,
  MissingView,
  SummaryView,
  type CalendarProps,
  type CompletionProps,
  type MissingProps,
} from "./sections";

/** The sections for signed-out visitors: catalog figures from the server, done figures from this browser. */

/** Ids of the workouts the catalog no longer shows. */
interface Hidden {
  hidden: string[];
}

const useVisibleLog = (hidden: string[]) => visibleLog(useLocalLog(), hidden);

export function LocalSummary({ total, today, hidden }: Hidden & { total: number; today: string }) {
  // The server guesses the time zone until the browser has stored it.
  const localToday = useToday() ?? today;
  return <SummaryView stats={{ total, ...localSummary(useVisibleLog(hidden), localToday) }} today={localToday} />;
}

export function LocalCompletion({
  data,
  dim,
  filter,
  hidden,
}: Hidden & Pick<CompletionProps, "data"> & { dim: LocalDimension; filter: WorkoutFilter }) {
  return <CompletionView data={localCompletion(data, useVisibleLog(hidden), dim, filter)} dim={dim} />;
}

export function LocalMissing({
  data,
  filter,
  hidden,
}: Hidden & Pick<MissingProps, "data"> & { filter: WorkoutFilter }) {
  return <MissingView data={localMissing(data, useVisibleLog(hidden), filter)} signedIn={false} />;
}

export function LocalCalendar({
  weeks,
  filter,
  minWeeks,
  hidden,
}: Hidden & Omit<CalendarProps, "idle"> & { minWeeks: number }) {
  const local = localWeeks(weeks, useVisibleLog(hidden), filter);
  return <CalendarView weeks={local} idle={idlePeriods(local, minWeeks)} filter={filter} />;
}
