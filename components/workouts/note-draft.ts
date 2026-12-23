/**
 * Kept in sessionStorage until saved, so the text survives an expired session or a reload.
 * Keyed by user too: another person signing in on the same tab must not see it.
 */
export interface NoteDraft {
  body: string;
  /** The updated_at of the note the text was written over; null when there was none. */
  updatedAt: string | null;
  /** Texts sent whose answer never came: any of them may be the note in the database now. */
  unconfirmed: string[];
}

export const noteDraftKey = (viewerId: string, workoutId: string) => `note-draft:${viewerId}:${workoutId}`;

export function parseNoteDraft(json: string | null): NoteDraft | null {
  if (!json) return null;
  try {
    const { body, updatedAt, unconfirmed } = (JSON.parse(json) ?? {}) as Partial<Record<keyof NoteDraft, unknown>>;
    if (typeof body !== "string" || (updatedAt !== null && typeof updatedAt !== "string")) return null;
    if (!Array.isArray(unconfirmed) || !unconfirmed.every((text) => typeof text === "string")) return null;
    return { body, updatedAt, unconfirmed };
  } catch {
    return null;
  }
}

/** Storage can be blocked or full; the editor then works without a draft. */
function withStorage<T>(access: (storage: Storage) => T): T | null {
  try {
    return access(window.sessionStorage);
  } catch {
    return null;
  }
}

export function readNoteDraft(key: string): NoteDraft | null {
  return parseNoteDraft(withStorage((storage) => storage.getItem(key)));
}

export function writeNoteDraft(key: string, draft: NoteDraft): void {
  withStorage((storage) => storage.setItem(key, JSON.stringify(draft)));
}

export function clearNoteDraft(key: string): void {
  withStorage((storage) => storage.removeItem(key));
}
