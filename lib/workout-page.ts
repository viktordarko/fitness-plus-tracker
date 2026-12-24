import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatWorkoutCursor, isRejectedCursor, type WorkoutCursor } from "@/lib/cursor";
import type { Database, Json } from "@/lib/database.types";
import { dbError } from "@/lib/db-error";
import type { WorkoutFilter } from "@/lib/filters/workout-filter";
import type { WorkoutPage } from "@/lib/workout-lists";

const PAGE_SIZE = 50;

/** Null when the database rejects a cursor that parsed. */
export async function loadWorkoutPage(
  supabase: SupabaseClient<Database>,
  filter: WorkoutFilter,
  cursor: WorkoutCursor | null,
): Promise<WorkoutPage | null> {
  const { data, error } = await supabase
    .rpc("search_workouts", {
      p: filter as Json,
      p_after_date: cursor?.releaseDate ?? undefined,
      p_after_id: cursor?.id,
      // One extra row tells whether another page follows.
      p_limit: PAGE_SIZE + 1,
    })
    .select(
      "id, title, modality_slug, modality_name, person_slug, person_name, release_kind, release_date, episode, duration_min, music_genre, artwork_url, is_done, done_on",
    );
  if (isRejectedCursor(error, cursor)) return null;
  if (error) throw dbError(error);

  const rows = data.slice(0, PAGE_SIZE);
  const last = data.length > PAGE_SIZE ? rows.at(-1) : undefined;
  return {
    rows: rows.map((w) => ({
      id: w.id,
      title: w.title,
      artworkUrl: w.artwork_url,
      facts: {
        modality: { slug: w.modality_slug, name: w.modality_name },
        person: w.person_slug ? { slug: w.person_slug, name: w.person_name } : null,
        weekly: w.release_kind === "weekly",
        releaseDate: w.release_date,
        episode: w.episode,
        durationMin: w.duration_min,
        music: w.music_genre,
      },
      state: { done: w.is_done, doneOn: w.done_on },
    })),
    next: last ? formatWorkoutCursor({ releaseDate: last.release_date, id: last.id }) : null,
  };
}
