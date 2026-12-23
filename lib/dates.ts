const DAY_MS = 86_400_000;

function utcDate(iso: string): Date {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`);
}

function dayParts(date: Date, timeZone: string | undefined, withYear: boolean, withWeekday: boolean): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    weekday: withWeekday ? "short" : undefined,
    day: "numeric",
    month: "short",
    year: withYear ? "numeric" : undefined,
    timeZone,
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  // Node and Chrome write "Sept", Safari "Sep": the difference breaks hydration.
  return [get("weekday"), get("day"), get("month")?.slice(0, 3), get("year")].filter(Boolean).join(" ");
}

/** "2026-11-30" -> "Mon 30 Nov 2026". */
export function formatDay(
  iso: string,
  { year = true, weekday = true }: { year?: boolean; weekday?: boolean } = {},
): string {
  return dayParts(utcDate(iso), "UTC", year, weekday);
}

/** "16–22 Nov 2026", "30 Nov – 6 Dec 2026" or "28 Dec 2026 – 3 Jan 2027". */
export function formatDateRange(from: string, to: string): string {
  const day = (iso: string, year = true) => formatDay(iso, { weekday: false, year });
  if (from === to) return day(from);
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  if (sameYear && from.slice(5, 7) === to.slice(5, 7)) return `${Number(from.slice(8, 10))}–${day(to)}`;
  return `${day(from, !sameYear)} – ${day(to)}`;
}

/** "Mon 30 Nov 2026 · 3:04 p.m." in the given time zone, or the runtime's own when omitted. */
export function formatDateTime(iso: string, timeZone?: string): string {
  const date = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  // Engines spell the day period differently too.
  const time = `${get("hour")}:${get("minute")} ${get("dayPeriod") === "PM" ? "p.m." : "a.m."}`;
  return `${dayParts(date, timeZone, true, true)} · ${time}`;
}

/** ISO-8601: weeks start on Monday, and week 1 holds the year's first Thursday. */
export function isoWeek(iso: string): { year: number; week: number } {
  const d = utcDate(iso);
  const weekday = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - weekday); // the Thursday of this week decides the year
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / DAY_MS + 1) / 7);
  return { year, week };
}

export function startOfIsoWeek(iso: string): string {
  const d = utcDate(iso);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() || 7) - 1));
  return d.toISOString().slice(0, 10);
}

/** YYYY-MM-DD in the given time zone, or the runtime's own when omitted. */
export function todayIn(timeZone?: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone,
  }).formatToParts(new Date());
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
