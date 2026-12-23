/** Written by TimeZoneCookie in the app layout, URI-encoded. */
export const TIME_ZONE_COOKIE = "tz";

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Cookies and headers can hold anything, and Intl throws on an unknown time zone. */
export function pickTimeZone(...candidates: Array<string | null | undefined>): string {
  return candidates.find((c) => c && isTimeZone(c)) || "UTC";
}

export function timeZoneCookie(timeZone: string, cookies: string): string | null {
  const pair = `${TIME_ZONE_COOKIE}=${encodeURIComponent(timeZone)}`;
  if (cookies.split("; ").includes(pair)) return null;
  return `${pair}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
