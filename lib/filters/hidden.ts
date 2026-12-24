/**
 * Modalities that the reader keeps out of Workouts and Stats. lib/hidden-modalities.ts stores the choice.
 * The workout list imports this in the browser, so keep zod out.
 */

import type { WorkoutFilter } from "@/lib/filters/workout-filter";
import { listParam, type SearchParams } from "@/lib/search-params";

export const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * In the URL of /workouts, SHOW_ALL brings the hidden ones back for that view. In a request for older rows it holds the
 * slugs that the first page left out, so that the list goes on as it began.
 */
export const HIDE_PARAM = "hide";
export const SHOW_ALL = "none";

/** Sorted, so that one choice always makes the same filter: visitors' answers are cached by it. */
export function parseSlugs(value: string | string[] | undefined): string[] {
  return listParam(value)
    .filter((s) => s !== SHOW_ALL && s.length <= 80 && SLUG.test(s))
    .slice(0, 50)
    .sort();
}

export const showsAll = (params: SearchParams) => listParam(params[HIDE_PARAM]).includes(SHOW_ALL);

/** Asking for a modality or a program by name shows it, hidden or not. */
export function withoutHidden(filter: WorkoutFilter, hidden: string[]): WorkoutFilter {
  if (hidden.length === 0 || filter.modality || filter.program) return filter;
  return { ...filter, exclude_modalities: hidden };
}
