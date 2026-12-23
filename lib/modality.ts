import type { CSSProperties } from "react";
import { WEEKLY_TABLES, type ModalityFamily } from "@/lib/sync/config";

/**
 * A family's colour is only ever a small mark beside the modality's written name, never the only cue, so forced colours
 * and colour blindness lose nothing. A new modality also needs a drawing in components/modality-icon.tsx.
 */
export type { ModalityFamily };

const FAMILY_BY_SLUG: ReadonlyMap<string, ModalityFamily> = new Map(
  Object.values(WEEKLY_TABLES).map((m) => [m.slug, m.family]),
);

export function modalityFamily(slug: string | null | undefined): ModalityFamily | null {
  if (!slug) return null;
  return FAMILY_BY_SLUG.get(slug.trim().toLowerCase()) ?? null;
}

/** Only for data without a slug; select modalities.slug wherever you can. Every slug is its name, hyphenated. */
export function slugFromModalityName(name: string | null | undefined): string | null {
  if (!name) return null;
  return name.trim().toLowerCase().replace(/\s+/g, "-") || null;
}

export function modalityBandColor(slug: string | null | undefined): string {
  const family = modalityFamily(slug);
  return family ? `var(--mod-${family})` : "var(--toggle)";
}

/** Sets --mod for an element and its children, to use as `bg-(--mod)` or `text-(--mod)`. */
export function modalityStyle(slug: string | null | undefined): CSSProperties {
  return { "--mod": modalityBandColor(slug) } as CSSProperties;
}
