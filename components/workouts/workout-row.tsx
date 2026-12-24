import Link from "next/link";
import { rowTitle } from "@/components/ledger";
import { DoneToggle } from "@/components/workouts/done-toggle";
import { EpisodeBib } from "@/components/workouts/episode-bib";
import { cn } from "@/lib/utils";
import type { WorkoutFacts } from "@/lib/workout-facts";
import type { DoneState } from "@/lib/workout-lists";

/** Shared with WorkoutRowSkeleton so both line up. */
export const workoutRowGrid = "grid grid-cols-[minmax(0,1fr)_2.75rem] items-center gap-3 py-2.75";

/** Phones: bib | title over meta. From md: bib | title | duration | music. */
export const workoutRowColumns =
  "grid-cols-[3.5rem_minmax(0,1fr)] md:grid-cols-[3.5rem_minmax(0,1fr)_4.5rem_minmax(0,12rem)]";

type MetaPart = string | null | undefined | false;

export interface WorkoutRowProps {
  workoutId: string;
  title: string;
  modalitySlug: string | null | undefined;
  episode: number | null | undefined;
  durationMin: number | null | undefined;
  musicGenre?: string | null;
  artworkUrl?: string | null;
  /** Pass only what the title does not already say (titleStartsWith and titleMentions, lib/title-match.ts). */
  meta?: MetaPart[];
  /** Its identity matters: see useHeldValue. */
  state: DoneState;
  /** Set for signed-out visitors, whose ticks stay in the browser. */
  facts: WorkoutFacts | null;
  /** The toggle reads "Done: <toggleLabel>". */
  toggleLabel: string;
}

/** Keep WorkoutRowSkeleton in step. */
export function WorkoutRow({
  workoutId,
  title,
  modalitySlug,
  episode,
  durationMin,
  musicGenre,
  artworkUrl,
  meta = [],
  state,
  facts,
  toggleLabel,
}: WorkoutRowProps) {
  const hasEpisode = episode !== null && episode !== undefined;
  const lead = [...meta, artworkUrl && hasEpisode ? `Ep ${episode}` : null].filter((part): part is string =>
    Boolean(part),
  );
  const columns = [durationMin ? `${durationMin} min` : null, musicGenre].filter((part): part is string =>
    Boolean(part),
  );
  return (
    <li className={cn(workoutRowGrid, "first:pt-1.5")}>
      <Link
        href={`/workouts/${workoutId}`}
        className={cn(
          "-mx-2 -my-1 grid min-w-0 items-center gap-3 rounded-lg px-2 py-1 focus-ring-inset transition-colors hover:bg-accent",
          workoutRowColumns,
        )}
      >
        <EpisodeBib modalitySlug={modalitySlug} episode={episode} durationMin={durationMin} artworkUrl={artworkUrl} />
        <span className="flex min-w-0 flex-col">
          <span className={`truncate ${rowTitle}`}>{title}</span>
          {lead.length + columns.length > 0 && (
            // The parts hidden from md come last, so a middot (meta-dots) never leads the line.
            <span
              className={cn(
                "meta-dots mt-0.75 flex overflow-hidden text-[0.8125rem] leading-[1.35] whitespace-nowrap text-muted-foreground tabular-nums *:shrink-0 *:last:min-w-0 *:last:shrink *:last:truncate",
                lead.length === 0 && "md:hidden",
              )}
            >
              {lead.map((part, i) => (
                <span key={`lead-${i}`}>{part}</span>
              ))}
              {columns.map((part, i) => (
                <span key={`col-${i}`} className="md:hidden">
                  {part}
                </span>
              ))}
            </span>
          )}
        </span>
        {/* Both cells always render, so music stays in its column when there is no duration. */}
        <span className="hidden text-right font-display text-[1.125rem] leading-none whitespace-nowrap md:block">
          {durationMin ? (
            <>
              {durationMin}
              <span className="text-[0.8125rem] font-bold tracking-[0.01em] text-muted-foreground"> min</span>
            </>
          ) : null}
        </span>
        <span className="hidden min-w-0 truncate pl-4 text-[0.8125rem] leading-[1.35] text-muted-foreground md:block">
          {musicGenre}
        </span>
      </Link>
      <DoneToggle workoutId={workoutId} state={state} facts={facts} label={toggleLabel} className="justify-self-end" />
    </li>
  );
}
