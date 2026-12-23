/** Kept apart from workout-form.ts so zod stays on the server. */

import { jsonEqual } from "@/lib/sync/normalize";
import type { DetailSection } from "@/lib/sync/types";

export const NEW_SECTION: DetailSection = { label: "Moves", body: "" };

/** The reloaded row's values, except where the admin typed something since `sent` (the last save). */
export function rebaseForm<T extends object>(current: T, sent: T, fresh: T): T {
  const next = { ...fresh };
  for (const key of Object.keys(current) as Array<keyof T>) {
    if (!jsonEqual(current[key], sent[key])) next[key] = current[key];
  }
  return next;
}
