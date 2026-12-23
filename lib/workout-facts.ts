/** What Stats groups by, copied into a visitor's log so that Stats needs no lookup. */
export interface WorkoutFacts {
  modality: { slug: string; name: string };
  person: { slug: string; name: string } | null;
  weekly: boolean;
  releaseDate: string | null;
  episode: number | null;
  durationMin: number | null;
  music: string | null;
}

/** From a `workouts` row selected with its modality and person. */
export function workoutFacts(w: {
  modalities: { slug: string; name: string } | null;
  people: { slug: string; display_name: string } | null;
  release_kind: "weekly" | "program";
  release_date: string | null;
  episode: number | null;
  duration_min: number | null;
  music_genre: string | null;
}): WorkoutFacts | null {
  if (!w.modalities) return null;
  return {
    modality: { slug: w.modalities.slug, name: w.modalities.name },
    person: w.people && { slug: w.people.slug, name: w.people.display_name },
    weekly: w.release_kind === "weekly",
    releaseDate: w.release_date,
    episode: w.episode,
    durationMin: w.duration_min,
    music: w.music_genre,
  };
}
