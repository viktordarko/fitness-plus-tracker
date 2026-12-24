import "server-only";
import { paged } from "@/lib/admin/paged";
import { dbError } from "@/lib/db-error";
import { createClient } from "@/lib/supabase/server";
import type { AttrValue, DetailSection, Overrides, TagKind, WorkoutFields } from "@/lib/sync/types";

export interface EditorRow {
  id: string;
  source: "seatable" | "manual" | "apple";
  /** Source snapshot; null for manual rows. */
  synced: WorkoutFields | null;
  effective: WorkoutFields;
  overrides: Overrides;
  /** Sent back with a save, which is refused if the row changed since. */
  updatedAt: string;
  archived: boolean;
  missing: boolean;
}

export interface EditorOptions {
  modalities: Array<{ slug: string; name: string }>;
  people: Array<{ slug: string; name: string }>;
  /** kind -> slug -> label */
  tags: Partial<Record<TagKind, Record<string, string>>>;
}

export async function loadEditorOptions(): Promise<EditorOptions> {
  const supabase = await createClient();
  const [modalities, people, tags] = await Promise.all([
    paged((from, to) => supabase.from("modalities").select("slug, name").order("sort").order("id").range(from, to)),
    paged((from, to) =>
      supabase.from("people").select("slug, display_name").order("display_name").order("id").range(from, to),
    ),
    paged((from, to) => supabase.from("tags").select("kind, slug, label").order("label").order("id").range(from, to)),
  ]);
  const byKind: EditorOptions["tags"] = {};
  for (const t of tags) (byKind[t.kind] ??= {})[t.slug] = t.label;
  return {
    modalities,
    people: people.map((p) => ({ slug: p.slug, name: p.display_name })),
    tags: byKind,
  };
}

export async function loadEditorRow(id: string): Promise<EditorRow | null> {
  const supabase = await createClient();
  const { data: w, error } = await supabase
    .from("workouts")
    .select(
      "id, source, synced, updated_at, overrides, archived, source_missing_at, release_kind, release_date, episode, title, duration_min, exact_duration_ms, music_genre, description, format_summary, detail_sections, dumbbell_count, prenatal, playlist_url, link_url, apple_id, artwork_url, source_notes, attrs, modalities!inner(slug), people(slug), workout_tags(tags(kind, slug))",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw dbError(error);
  if (!w) return null;

  const tags: Partial<Record<TagKind, string[]>> = {};
  for (const wt of w.workout_tags) {
    if (!wt.tags) continue;
    (tags[wt.tags.kind] ??= []).push(wt.tags.slug);
  }
  for (const kind of Object.keys(tags) as TagKind[]) tags[kind]!.sort();

  const effective: WorkoutFields = {
    modality_slug: w.modalities.slug,
    person_slug: w.people?.slug ?? null,
    release_kind: w.release_kind,
    release_date: w.release_date,
    episode: w.episode,
    title: w.title,
    duration_min: w.duration_min,
    exact_duration_ms: w.exact_duration_ms,
    music_genre: w.music_genre,
    description: w.description,
    format_summary: w.format_summary,
    detail_sections: (w.detail_sections ?? []) as unknown as DetailSection[],
    dumbbell_count: w.dumbbell_count,
    prenatal: w.prenatal,
    playlist_url: w.playlist_url,
    link_url: w.link_url,
    apple_id: w.apple_id,
    artwork_url: w.artwork_url,
    source_notes: w.source_notes,
    attrs: (w.attrs ?? {}) as Record<string, AttrValue>,
    tags,
  };
  const synced = w.synced as unknown as WorkoutFields | null;
  return {
    id: w.id,
    source: w.source,
    synced: synced && Object.keys(synced).length > 0 ? synced : null,
    effective,
    overrides: (w.overrides ?? {}) as Overrides,
    updatedAt: w.updated_at,
    archived: w.archived,
    missing: w.source_missing_at !== null,
  };
}
