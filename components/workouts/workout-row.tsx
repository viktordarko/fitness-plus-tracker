import Link from "next/link";
import { rowTitle } from "@/components/ledger";
import { DoneToggle } from "@/components/workouts/done-toggle";
import { EpisodeBib } from "@/components/workouts/episode-bib";
import { cn } from "@/lib/utils";
import type { WorkoutFacts } from "@/lib/workout-facts";

/** Shared with WorkoutRowSkeleton so both line up. */
export const workoutRowGrid = "grid grid-cols-[minmax(0,1fr)_44px] items-center gap-3 py-[11px]";

/** Phones: bib | title over meta. From md: bib | title | duration | music. */
export const workoutRowColumns =
  "grid-cols-[56px_minmax(0,1fr)] md:grid-cols-[56px_minmax(0,1fr)_4.5rem_minmax(0,12rem)]";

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
  done: boolean;
  /** YYYY-MM-DD, if known. */
  doneOn: string | null;
  /** Set for signed-out visitors, whose ticks stay in the browser. */
  facts: WorkoutFacts | null;
  /** The toggle reads "Done: <toggleLabel>". */
  toggleLabel: string;
}

/**
 * Render it from a Server Component: the toggle tells fresh data by the identity of its `state` object.
 * Keep WorkoutRowSkeleton in step.
 */
export function WorkoutRow({
  workoutId,
  title,
  modalitySlug,
  episode,
  durationMin,
  musicGenre,
  artworkUrl,
  meta = [],
  done,
  doneOn,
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
                "meta-dots mt-[3px] flex overflow-hidden text-[13px] leading-[1.35] whitespace-nowrap text-muted-foreground tabular-nums *:shrink-0 *:last:min-w-0 *:last:shrink *:last:truncate",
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
        <span className="hidden text-right font-display text-[18px] leading-none whitespace-nowrap md:block">
          {durationMin ? (
            <>
              {durationMin}
              <span className="text-[13px] font-bold tracking-[0.01em] text-muted-foreground"> min</span>
            </>
          ) : null}
        </span>
        <span className="hidden min-w-0 truncate pl-4 text-[13px] leading-[1.35] text-muted-foreground md:block">
          {musicGenre}
        </span>
      </Link>
      <DoneToggle
        workoutId={workoutId}
        state={{ done, doneOn }}
        facts={facts}
        label={toggleLabel}
        className="justify-self-end"
      />
    </li>
  );
}
