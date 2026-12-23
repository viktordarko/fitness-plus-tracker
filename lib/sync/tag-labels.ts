import type { TagKind } from "./types";

/** Display order is TAG_KINDS (./types), not the order here. */
export const TAG_LABELS: Record<TagKind, string> = {
  theme: "Theme",
  equipment: "Equipment",
  weight: "Weights",
  body_focus: "Body focus",
  muscle_group: "Muscle groups",
  move: "Moves",
  notable_pose: "Notable poses",
  format: "Format",
  component: "Components",
  style: "Style",
  meditation_theme: "Meditation theme",
  cooldown_theme: "Cooldown theme",
  run_type: "Run type",
  location: "Location",
  keyword: "Keywords",
  substitute: "Substitute for",
};

export function tagKindLabel(kind: string): string {
  return Object.hasOwn(TAG_LABELS, kind) ? TAG_LABELS[kind as TagKind] : kind.replaceAll("_", " ");
}
