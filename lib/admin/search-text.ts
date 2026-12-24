import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { dbError } from "@/lib/db-error";
import { buildSearchText } from "@/lib/sync/rows";
import { TAG_KINDS, type AttrValue, type DetailSection, type WorkoutFields } from "@/lib/sync/types";
import { paged } from "./paged";

type Db = SupabaseClient<Database>;

// Ids travel in the query string: keep URLs well under server limits.
const PAGE = 100;
const KIND_ORDER = new Map<string, number>(TAG_KINDS.map((k, i) => [k, i]));

/** Call after renaming a person or tag, or merging tags: search_text embeds those names. */
export async function refreshSearchText(db: Db, workoutIds: string[]): Promise<number> {
  let changed = 0;
  const ids = [...new Set(workoutIds)];
  for (let i = 0; i < ids.length; i += PAGE) {
    const { data, error } = await db
      .from("workouts")
      .select(
        "id, title, episode, music_genre, description, format_summary, detail_sections, attrs, modalities(name), people(display_name), workout_tags(tags(kind, slug, label))",
      )
      .in("id", ids.slice(i, i + PAGE));
    if (error) throw dbError(error, "load workouts for search text");

    const rows = (data ?? []).map((w) => {
      const tags = w.workout_tags
        .flatMap((wt) => (wt.tags ? [wt.tags] : []))
        .sort(
          (a, b) => (KIND_ORDER.get(a.kind) ?? 99) - (KIND_ORDER.get(b.kind) ?? 99) || a.slug.localeCompare(b.slug),
        );
      // buildSearchText only reads these fields.
      const fields = {
        title: w.title,
        episode: w.episode,
        music_genre: w.music_genre,
        description: w.description,
        format_summary: w.format_summary,
        detail_sections: (w.detail_sections ?? []) as unknown as DetailSection[],
        attrs: (w.attrs ?? {}) as Record<string, AttrValue>,
      } as WorkoutFields;
      return {
        id: w.id,
        search_text: buildSearchText(
          fields,
          w.modalities?.name ?? "",
          w.people?.display_name ?? null,
          tags.map((t) => t.label),
        ),
      };
    });
    if (rows.length === 0) continue;
    const { data: count, error: rpcError } = await db.rpc("admin_set_search_text", { p_rows: rows as unknown as Json });
    if (rpcError) throw dbError(rpcError, "save search text");
    changed += count ?? 0;
  }
  return changed;
}

/** Best effort: the rename or merge has already committed, so a failure (null) only leaves search text stale. */
export async function tryRefreshSearchText(db: Db, loadIds: () => Promise<string[]>): Promise<number | null> {
  try {
    return await refreshSearchText(db, await loadIds());
  } catch (error) {
    console.error("refreshSearchText failed", error);
    return null;
  }
}

export async function workoutIdsForTag(db: Db, tagId: string): Promise<string[]> {
  const rows = await paged((from, to) =>
    db.from("workout_tags").select("workout_id").eq("tag_id", tagId).order("workout_id").range(from, to),
  );
  return rows.map((r) => r.workout_id);
}

export async function workoutIdsForPerson(db: Db, personId: string): Promise<string[]> {
  const rows = await paged((from, to) =>
    db.from("workouts").select("id").eq("person_id", personId).order("id").range(from, to),
  );
  return rows.map((r) => r.id);
}
