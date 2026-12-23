/** Turns effective workout fields into database columns, so the sync and the admin editor write rows the same way. */

import type { AttrValue, TagKind, WorkoutFields } from "./types";

export interface RefMaps {
  modalities: Map<string, { id: number; name: string }>;
  people: Map<string, { id: string; name: string }>;
  /** Keyed by tagKey(). */
  tags: Map<string, { id: string; label: string }>;
}

export const tagKey = (kind: string, slug: string) => `${kind}|${slug}`;

export interface WorkoutColumns {
  apple_id: string | null;
  modality_id: number;
  person_id: string | null;
  release_kind: "weekly" | "program";
  release_date: string | null;
  episode: number | null;
  title: string;
  duration_min: number | null;
  exact_duration_ms: number | null;
  music_genre: string | null;
  description: string | null;
  format_summary: string | null;
  detail_sections: WorkoutFields["detail_sections"];
  dumbbell_count: number | null;
  prenatal: boolean;
  playlist_url: string | null;
  link_url: string | null;
  artwork_url: string | null;
  source_notes: string | null;
  attrs: Record<string, AttrValue>;
  search_text: string;
  tag_ids: string[];
}

export interface ColumnsResult {
  columns: WorkoutColumns | null;
  problems: string[];
}

export function toColumns(f: WorkoutFields, maps: RefMaps): ColumnsResult {
  const problems: string[] = [];
  const modality = maps.modalities.get(f.modality_slug);
  if (!modality) {
    return { columns: null, problems: [`Unknown modality "${f.modality_slug}"`] };
  }
  let person: { id: string; name: string } | undefined;
  if (f.person_slug) {
    person = maps.people.get(f.person_slug);
    if (!person) problems.push(`Unknown person "${f.person_slug}"`);
  }
  const tagIds: string[] = [];
  const tagLabels: string[] = [];
  for (const [kind, slugs] of Object.entries(f.tags) as Array<[TagKind, string[] | undefined]>) {
    for (const slug of slugs ?? []) {
      const tag = maps.tags.get(tagKey(kind, slug));
      if (!tag) {
        problems.push(`Unknown ${kind} tag "${slug}"`);
        continue;
      }
      tagIds.push(tag.id);
      tagLabels.push(tag.label);
    }
  }

  return {
    problems,
    columns: {
      apple_id: f.apple_id,
      modality_id: modality.id,
      person_id: person?.id ?? null,
      release_kind: f.release_kind,
      release_date: f.release_date,
      episode: f.episode,
      title: f.title,
      duration_min: f.duration_min,
      exact_duration_ms: f.exact_duration_ms,
      music_genre: f.music_genre,
      description: f.description,
      format_summary: f.format_summary,
      detail_sections: f.detail_sections,
      dumbbell_count: f.dumbbell_count,
      prenatal: f.prenatal,
      playlist_url: f.playlist_url,
      link_url: f.link_url,
      artwork_url: f.artwork_url,
      source_notes: f.source_notes,
      attrs: f.attrs,
      search_text: buildSearchText(f, modality.name, person?.name ?? null, tagLabels),
      tag_ids: [...new Set(tagIds)].sort(),
    },
  };
}

const MAX_SEARCH_TEXT = 200_000;

export function buildSearchText(
  f: WorkoutFields,
  modalityName: string,
  personName: string | null,
  tagLabels: string[],
): string {
  const parts = [
    f.title,
    modalityName,
    personName,
    f.episode !== null ? `episode ${f.episode}` : null,
    f.music_genre,
    f.description,
    f.format_summary,
    ...f.detail_sections.map((s) => `${s.label}: ${s.body}`),
    ...tagLabels,
    ...Object.values(f.attrs).filter((v): v is string => typeof v === "string"),
  ];
  return parts
    .filter((p): p is string => typeof p === "string" && p.trim() !== "")
    .join("\n")
    .slice(0, MAX_SEARCH_TEXT);
}
