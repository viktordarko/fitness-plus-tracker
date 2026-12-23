import {
  AuthApiError,
  AuthInvalidJwtError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
  AuthUnknownError,
} from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { isAuthOutage } from "@/lib/auth-outage";

describe("isAuthOutage", () => {
  it.each([
    ["unreachable", new AuthRetryableFetchError("fetch failed", 0)],
    ["5xx", new AuthRetryableFetchError("unavailable", 503)],
    ["rate-limited", new AuthApiError("slow down", 429, "over_request_rate_limit")],
    ["not Auth's own answer", new AuthUnknownError("Unexpected token <", null)],
  ])("%s", (_, error) => {
    expect(isAuthOutage(error)).toBe(true);
  });

  it.each([
    ["no error", null],
    ["invalid token", new AuthInvalidJwtError("Invalid JWT signature")],
    ["session gone", new AuthSessionMissingError()],
    ["refresh token refused", new AuthApiError("gone", 400, "refresh_token_not_found")],
    ["wrong code", new AuthApiError("Token has expired or is invalid", 403, "otp_expired")],
  ])("is false for %s", (_, error) => {
    expect(isAuthOutage(error)).toBe(false);
  });
});
