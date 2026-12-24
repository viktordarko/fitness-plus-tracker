import { ModalityIcon } from "@/components/modality-icon";
import { modalityStyle } from "@/lib/modality";
import { cn } from "@/lib/utils";

export interface EpisodeBibProps {
  modalitySlug: string | null | undefined;
  episode: number | null | undefined;
  /** Shown when there is no episode. */
  durationMin?: number | null;
  /** Replaces the episode number, so put "Ep 1" in the row's meta. */
  artworkUrl?: string | null;
  className?: string;
}

/** Only the episode is read out: the row's text already says what the duration, icon and artwork variants show. */
export function EpisodeBib({ modalitySlug, episode, durationMin, artworkUrl, className }: EpisodeBibProps) {
  const hasEpisode = episode !== null && episode !== undefined;
  const decorative = Boolean(artworkUrl) || !hasEpisode;
  return (
    <span
      data-slot="episode-bib"
      aria-hidden={decorative || undefined}
      style={modalityStyle(modalitySlug)}
      className={cn(
        "relative grid h-11 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-card text-foreground",
        "before:absolute before:inset-x-0 before:top-0 before:z-1 before:h-1 before:bg-(--mod)",
        artworkUrl ? "bg-muted" : "inset-ring inset-ring-border",
        className,
      )}
    >
      {artworkUrl ? (
        // Remote catalog artwork, not in next.config images.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={artworkUrl}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-x-0 top-1 h-[calc(100%-4px)] w-full object-cover"
        />
      ) : hasEpisode || durationMin ? (
        <span className="pt-1 font-display text-[1.4375rem] leading-none">
          {hasEpisode ? (
            <>
              <span className="sr-only">Episode </span>
              {episode}
            </>
          ) : (
            `${durationMin}′`
          )}
        </span>
      ) : (
        <ModalityIcon slug={modalitySlug} className="mt-1 size-5.5 text-(--mod)" />
      )}
    </span>
  );
}
