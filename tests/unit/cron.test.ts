import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const SECRET = "a-cron-secret-of-32-characters!!";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
  vi.stubEnv("CRON_SECRET", SECRET);
});
afterEach(() => vi.unstubAllEnvs());

async function check(authorization?: string) {
  const { isCronRequest } = await import("@/lib/cron");
  return isCronRequest(
    new Request("https://app.example/api/cron/sync", { headers: authorization ? { authorization } : {} }),
  );
}

describe("isCronRequest", () => {
  it("accepts the secret as a bearer token", async () => {
    expect(await check(`Bearer ${SECRET}`)).toBe(true);
  });

  it.each([
    ["a wrong secret of the same length", `Bearer ${SECRET.replace("a", "b")}`],
    ["a shorter header", "Bearer x"],
    ["a longer header", `Bearer ${SECRET}x`],
    ["the secret without the scheme", SECRET],
    ["no header", undefined],
  ])("refuses %s", async (_name, header) => {
    expect(await check(header)).toBe(false);
  });

  it("throws when CRON_SECRET is missing or too short, instead of accepting a guessable header", async () => {
    vi.stubEnv("CRON_SECRET", "");
    await expect(check("Bearer ")).rejects.toThrow(/CRON_SECRET/);
    vi.stubEnv("CRON_SECRET", "short");
    await expect(check("Bearer short")).rejects.toThrow(/CRON_SECRET/);
  });
});

describe("serverEnv", () => {
  it("works without a cron secret, so the admin sync does too", async () => {
    vi.stubEnv("CRON_SECRET", undefined);
    const { serverEnv } = await import("@/lib/env");
    expect(serverEnv()).toEqual({ SUPABASE_SECRET_KEY: "secret" });
  });

  it("names the missing Supabase secret", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", undefined);
    const { serverEnv } = await import("@/lib/env");
    expect(() => serverEnv()).toThrow(/SUPABASE_SECRET_KEY/);
  });
});
