import { isAuthError, isAuthRetryableFetchError } from "@supabase/supabase-js";

/** Request header the proxy sets on an outage, so the page fails at once instead of retrying too. */
export const AUTH_OUTAGE_HEADER = "x-auth-outage";

/** True when Supabase Auth gave no verdict (unreachable, 5xx, rate-limited), which is not the same as signed out. */
export function isAuthOutage(error: unknown): boolean {
  return (
    isAuthRetryableFetchError(error) ||
    (isAuthError(error) && (error.status === 429 || error.name === "AuthUnknownError"))
  );
}
