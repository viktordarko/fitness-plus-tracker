/** Removable chips for the applied filters that the Workouts strip can't show. */

import { formatDateRange, formatDay } from "@/lib/dates";
import { formatEpisodeList } from "@/lib/filters/episodes";
import { HIDE_PARAM, SHOW_ALL, showsAll } from "@/lib/filters/hidden";
import type { WorkoutFilter } from "@/lib/filters/workout-filter";
import type { SearchParams } from "@/lib/search-params";
import { TAG_LABELS } from "@/lib/sync/tag-labels";
import { TAG_KINDS, type TagKind } from "@/lib/sync/types";

const day = (iso: string, year = true) => formatDay(iso, { weekday: false, year });

export function releaseRangeLabel(from: string | undefined, to: string | undefined): string | null {
  if (from && to) return `Released ${formatDateRange(from, to)}`;
  if (from) return `Released since ${day(from)}`;
  if (to) return `Released until ${day(to)}`;
  return null;
}

/** Also drops the page cursor, as the list starts over, and empty values (a GET form sends "modality=" for "All"). */
export function hrefWithout(path: string, params: SearchParams, drop: readonly string[]): string {
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === "after" || drop.includes(key)) continue;
    for (const v of Array.isArray(value) ? value : [value]) if (v) next.append(key, v);
  }
  const query = next.toString();
  return query ? `${path}?${query}` : path;
}

/** The part of `filter_options()`'s result (50_queries.sql) used here. */
export interface FilterOptions {
  modalities?: Array<{ slug: string; name: string }>;
  people?: Array<{ slug: string; name: string; modalities: string[] | null }>;
  programs?: Array<{ slug: string; name: string }>;
  tags?: Partial<Record<TagKind, Array<{ slug: string; label: string }>>>;
}

export interface AppliedFilter {
  key: string;
  label: string;
  /** The same list without this filter. */
  href: string;
  /** Hidden fields that keep the filter on submit; none for the search text, which has a visible field. */
  inputs: Array<{ name: string; value: string }>;
}

/** The strip shows one trainer: the first in the URL that the picker lists. */
export function stripPerson(filter: WorkoutFilter, options: FilterOptions): string | undefined {
  return filter.people?.find((slug) => !options.people || options.people.some((p) => p.slug === slug));
}

function episodeRangeLabel(from: number | undefined, to: number | undefined): string | null {
  if (from !== undefined && to !== undefined) return from === to ? `Ep ${from}` : `Ep ${from}–${to}`;
  if (from !== undefined) return `From ep ${from}`;
  if (to !== undefined) return `Up to ep ${to}`;
  return null;
}

const RELEASE_KIND_LABELS = {
  weekly: "Weekly workouts only",
  program: "Program episodes only",
  all: "Program episodes included",
} as const;

const either = (values: ReadonlyArray<string | number>) => values.join(" or ");

/** A modality or trainer gets a chip only when the strip can't show it: a second trainer, or an unlisted slug. */
export function appliedFilters(
  params: SearchParams,
  filter: WorkoutFilter,
  options: FilterOptions = {},
): AppliedFilter[] {
  const applied: AppliedFilter[] = [];
  const add = (label: string, values: Record<string, string | number | ReadonlyArray<string | number> | undefined>) => {
    const names = Object.keys(values);
    applied.push({
      key: names.join(" "),
      label,
      href: hrefWithout("/workouts", params, names),
      inputs: Object.entries(values).flatMap(([name, value]) =>
        (value === undefined ? [] : [value].flat()).map((v) => ({ name, value: String(v) })),
      ),
    });
  };

  const { modality, people = [], program, tags = {} } = filter;
  if (modality && options.modalities && !options.modalities.some((m) => m.slug === modality))
    add(`Modality: ${modality}`, { modality });
  const inStrip = stripPerson(filter, options);
  for (const slug of people) {
    if (slug === inStrip) continue;
    applied.push({
      key: `people ${slug}`,
      label: `Trainer: ${options.people?.find((p) => p.slug === slug)?.name ?? slug}`,
      href: hrefWithout("/workouts", { ...params, people: people.filter((p) => p !== slug) }, []),
      inputs: [{ name: "people", value: slug }],
    });
  }
  if (program) add(`Program: ${options.programs?.find((p) => p.slug === program)?.name ?? program}`, { program });
  if (filter.release_kind) add(RELEASE_KIND_LABELS[filter.release_kind], { release_kind: filter.release_kind });
  if (filter.durations) add(`${either(filter.durations)} min`, { durations: filter.durations });
  if (filter.music) add(`Music: ${either(filter.music)}`, { music: filter.music });
  for (const kind of TAG_KINDS) {
    const slugs = tags[kind];
    if (!slugs) continue;
    const labels = slugs.map((slug) => options.tags?.[kind]?.find((t) => t.slug === slug)?.label ?? slug);
    add(`${TAG_LABELS[kind]}: ${either(labels)}`, { [`tag.${kind}`]: slugs });
  }
  const episodes = episodeRangeLabel(filter.ep_from, filter.ep_to);
  if (episodes) add(episodes, { ep_from: filter.ep_from, ep_to: filter.ep_to });
  if (filter.exclude_eps)
    add(`Except ep ${formatEpisodeList(filter.exclude_eps)}`, { exclude_eps: filter.exclude_eps });
  const released = releaseRangeLabel(filter.released_from, filter.released_to);
  if (released) add(released, { released_from: filter.released_from, released_to: filter.released_to });
  if (filter.difficulty) add(`Rated ${filter.difficulty}`, { difficulty: filter.difficulty });
  if (filter.thumb) add(filter.thumb === 1 ? "Thumbs up" : "Thumbs down", { thumb: filter.thumb });
  if (showsAll(params)) add("Hidden modalities shown", { [HIDE_PARAM]: SHOW_ALL });
  if (filter.q) add(`Matching “${filter.q}”`, { q: undefined });
  return applied;
}
