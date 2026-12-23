/** `<release date or "-">_<workout id>`, from the URL: anything the database would reject counts as no cursor. */

export interface WorkoutCursor {
  releaseDate: string | null;
  id: string;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isCalendarDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < 1000 || year > 9999) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export function parseWorkoutCursor(value: string | string[] | undefined): WorkoutCursor | null {
  if (typeof value !== "string") return null;
  const [date, id, extra] = value.split("_");
  if (date === undefined || id === undefined || extra !== undefined) return null;
  if (!isUuid(id)) return null;
  if (date === "-") return { releaseDate: null, id };
  return isCalendarDate(date) ? { releaseDate: date, id } : null;
}

export function formatWorkoutCursor(cursor: WorkoutCursor): string {
  return `${cursor.releaseDate ?? "-"}_${cursor.id}`;
}

/** Postgres "invalid text representation" / "invalid datetime format" / "datetime field overflow". */
const INVALID_INPUT_CODES = new Set(["22P02", "22007", "22008"]);

export function isRejectedCursor(error: { code?: string } | null | undefined, cursor: WorkoutCursor | null): boolean {
  return cursor !== null && error?.code !== undefined && INVALID_INPUT_CODES.has(error.code);
}

export function nextPageParams(
  params: Record<string, string | string[] | undefined>,
  cursor: WorkoutCursor,
): URLSearchParams {
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === "after" || value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) next.append(key, v);
  }
  next.set("after", formatWorkoutCursor(cursor));
  return next;
}
