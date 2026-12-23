import type { ComponentProps, ReactElement } from "react";
import { cn } from "@/lib/utils";

/**
 * Rules for every drawing (tests/unit/modality-icon.test.ts checks the elements, grid and live area):
 * - 24x24 grid, no fill or solid details, 1.75 currentColor stroke, round caps and joins.
 * - Only path, circle, rect and ellipse. Coordinates and sizes on whole or half units, arc tilts in whole degrees.
 * - Anchors, control points and arc extremes inside the 2.5-21.5 live area.
 * - Round bodies 14-15 units across, upright objects 17-19 tall, wide ones 19 wide.
 * - Small parts take rx 1, long decks are full pills, parallel strokes sit at least 2.5 units apart.
 * - Whatever moves faces right.
 * - Never a copied, moved or resized lucide icon.
 */
const DRAWINGS = {
  // Dumbbell.
  strength: (
    <>
      <rect x="5" y="5" width="3.5" height="14" rx="1" />
      <rect x="15.5" y="5" width="3.5" height="14" rx="1" />
      <path d="M5 8.5H3.5a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1H5" />
      <path d="M19 8.5h1.5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H19" />
      <path d="M8.5 12h7" />
    </>
  ),
  // Kettlebell.
  core: (
    <>
      <path d="M8 20.5h8a7 7 0 1 0-8 0z" />
      <path d="M8.5 9C7.5 8 7 6.5 7 5.5 7 4 8 3 9.5 3h5C16 3 17 4 17 5.5c0 1-.5 2.5-1.5 3.5" />
    </>
  ),
  // Bolt.
  hiit: <path d="M13.5 2.5 5.5 13h6l-1 8.5 8-10.5h-6z" />,
  // Two beamed notes, the second lower (lucide's pairs rise).
  dance: (
    <>
      <path d="M4.5 17a3.5 2.5 -25 1 1 6-3 3.5 2.5 -25 0 1-6 3z" />
      <path d="M14.5 20a3.5 2.5 -25 1 1 6-3 3.5 2.5 -25 0 1-6 3z" />
      <path d="M10.5 14V3.5l10 3V17" />
    </>
  ),
  // Boxing glove: fist, thumb, cuff.
  kickboxing: (
    <>
      <rect x="8" y="2.5" width="11.5" height="13" rx="4.5" />
      <path d="M8 7.5H7A2.5 2.5 0 0 0 4.5 10v2A3.5 3.5 0 0 0 8 15.5h4" />
      <rect x="9.5" y="15.5" width="8.5" height="6" rx="1" />
    </>
  ),
  // Bike: wheels, frame, saddle.
  cycling: (
    <>
      <circle cx="6.5" cy="14.5" r="4" />
      <circle cx="17.5" cy="14.5" r="4" />
      <path d="M6.5 14.5h5L15 7" />
      <path d="M9.5 7.5H15l2.5 7" />
      <path d="m9.5 7.5 2 7" />
      <path d="M9.5 7.5 9 5.5" />
      <path d="M7.5 5.5h3" />
    </>
  ),
  // Deck, upright, console, handrail.
  treadmill: (
    <>
      <rect x="2.5" y="17" width="19" height="4" rx="2" />
      <path d="M19 17 16.5 4.5" />
      <path d="M14 5.5 19 3.5" />
      <path d="M17.5 8.5H9" />
    </>
  ),
  // Two crossed oars.
  rowing: (
    <>
      <path d="M4.5 20.5 15 10" />
      <path d="M14 9 18.5 4.5l2 2L16 11z" />
      <path d="M19.5 20.5 9 10" />
      <path d="M10 9 5.5 4.5l-2 2L8 11z" />
    </>
  ),
  // Two footprints, each a sole and a heel.
  "time-to-walk": (
    <>
      <path d="M16.5 2.5c2 0 3 2 3 4 0 1.5-.5 2.5-1.5 3.5h-3c-1-1-1.5-2-1.5-3.5 0-2 1-4 3-4z" />
      <path d="M15 13h3c0 1.5-.5 2.5-1.5 2.5S15 14.5 15 13z" />
      <path d="M7.5 8.5c2 0 3 2 3 4 0 1.5-.5 2.5-1.5 3.5H6c-1-1-1.5-2-1.5-3.5 0-2 1-4 3-4z" />
      <path d="M6 19h3c0 1.5-.5 2.5-1.5 2.5S6 20.5 6 19z" />
    </>
  ),
  // Running shoe: upper, midsole line, two laces.
  "time-to-run": (
    <>
      <path d="M2.5 19.5v-9a2 2 0 0 1 2-2c1.5 0 2 1.5 4 1.5 1 0 2-.5 2.5-1.5l1.5-3 4 3.5c1.5 1 5 1.5 5 4.5v4a2 2 0 0 1-2 2z" />
      <path d="M2.5 16.5h19" />
      <path d="m13.5 6.5-1 1.5" />
      <path d="m15.5 8-1 1.5" />
    </>
  ),
  // Lotus.
  yoga: (
    <>
      <path d="M12 20c-2.5-1.5-3.5-4-3.5-7S10 7 12 4.5C14 7 15.5 10 15.5 13s-1 5.5-3.5 7z" />
      <path d="M12 20c-5 0-9-3-9.5-8 2.5 0 4.5.5 6 2" />
      <path d="M12 20c5 0 9-3 9.5-8-2.5 0-4.5.5-6 2" />
    </>
  ),
  // Ring with two pads.
  pilates: (
    <>
      <circle cx="12" cy="12" r="7" />
      <rect x="2.5" y="9" width="2.5" height="6" rx="1" />
      <rect x="19" y="9" width="2.5" height="6" rx="1" />
    </>
  ),
  // A wave settling into a flat line.
  "mindful-cooldown": <path d="M2.5 12.5C3.5 7 4.5 4 6 4c2 0 2.5 15 4.5 15S13 9 15 9c1.5 0 2 3.5 3.5 3.5h3" />,
  // Three balanced stones.
  meditation: (
    <>
      <ellipse cx="12" cy="17.5" rx="8.5" ry="3" />
      <ellipse cx="11.5" cy="12" rx="6" ry="2.5" />
      <ellipse cx="12.5" cy="7" rx="3.5" ry="2.5" />
    </>
  ),
} satisfies Record<string, ReactElement>;

/** Unknown or missing modality: a stopwatch. */
const FALLBACK = (
  <>
    <circle cx="12" cy="13.5" r="7.5" />
    <path d="M10 2.5h4" />
    <path d="M12 2.5V6" />
    <path d="M12 13.5v-4" />
    <path d="m17.5 8 2-2" />
  </>
);

/** Must match the slugs in WEEKLY_TABLES (lib/sync/config.ts). */
export type ModalityIconSlug = keyof typeof DRAWINGS;

export const MODALITY_ICON_SLUGS = Object.keys(DRAWINGS) as ModalityIconSlug[];

/** Tolerates case and surrounding space, like modalityFamily (lib/modality.ts). */
export function modalityIconKey(slug: string | null | undefined): ModalityIconSlug | "fallback" {
  const key = slug?.trim().toLowerCase();
  return key && Object.hasOwn(DRAWINGS, key) ? (key as ModalityIconSlug) : "fallback";
}

export type ModalityIconProps = Omit<ComponentProps<"svg">, "children"> & {
  slug: string | null | undefined;
};

/** Decorative unless given an aria-label or aria-labelledby: it normally sits beside the written modality name. */
export function ModalityIcon({ slug, className, ...props }: ModalityIconProps) {
  const key = modalityIconKey(slug);
  const labelled = props["aria-label"] !== undefined || props["aria-labelledby"] !== undefined;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={labelled ? undefined : true}
      role={labelled ? "img" : undefined}
      data-slot="modality-icon"
      data-modality={key}
      className={cn("size-4 shrink-0", className)}
      {...props}
    >
      {key === "fallback" ? FALLBACK : DRAWINGS[key]}
    </svg>
  );
}
