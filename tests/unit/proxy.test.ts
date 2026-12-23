import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTH_OUTAGE_HEADER } from "@/lib/auth-outage";
import { proxy } from "@/proxy";

const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Forces the Supabase client to refresh. */
function expiredSession(): string {
  const exp = Math.floor(Date.now() / 1000) - 3600;
  const token = `${base64url({ alg: "HS256", typ: "JWT" })}.${base64url({ sub: "u1", exp })}.c2ln`;
  const session = { access_token: token, refresh_token: "r1", token_type: "bearer", expires_in: 3600, expires_at: exp };
  return `sb-abc-auth-token=base64-${base64url({ ...session, user: { id: "u1" } })}`;
}

const visit = (path: string, cookie?: string) =>
  proxy(new NextRequest(`https://app.test${path}`, { headers: cookie ? { cookie } : {} }));

/** Next.js hands forwarded request headers to the page under this prefix. */
const forwarded = (response: Response, name: string) => response.headers.get(`x-middleware-request-${name}`);

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "key");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("proxy", () => {
  it.each(["/admin", "/admin/sync", "/workouts/bulk"])("sends signed-out visitors of %s to sign-in", async (path) => {
    const response = await visit(`${path}?modality=yoga`);
    const next = encodeURIComponent(`${path}?modality=yoga`);
    expect(response.headers.get("location")).toBe(`https://app.test/login?next=${next}`);
  });

  it.each(["/", "/about", "/workouts", "/workouts/1", "/programs", "/stats", "/activity"])(
    "opens %s to signed-out visitors",
    async (path) => {
      expect((await visit(path)).headers.get("location")).toBeNull();
    },
  );

  it("doesn't take a sign-in that was started and left for a session", async () => {
    const response = await visit("/workouts", "sb-abc-auth-token-code-verifier=base64-x");
    expect(response.headers.get("location")).toBeNull();
  });

  it("lets a browser with an unreadable session cookie past the sign-in page", async () => {
    const response = await visit("/login", "sb-old-auth-token=junk; sb-old-auth-token.1=junk; tz=UTC");
    const cleared = response.headers.getSetCookie().map((c) => c.split(";")[0]);
    expect(cleared).toEqual(["sb-old-auth-token=", "sb-old-auth-token.1="]);
  });

  it("signs out a member whose refresh token is refused", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({ code: "refresh_token_not_found", message: "gone" }, { status: 400 }),
    );
    const response = await visit("/stats", expiredSession());
    expect(response.headers.get("location")).toBe("https://app.test/login?next=%2Fstats");
    expect(response.headers.get("set-cookie")).toMatch(/sb-abc-auth-token=;/);
    expect((await visit("/about", expiredSession())).headers.get("location")).toBeNull();
  });

  it.each([
    ["rate-limited", () => Response.json({ code: "over_request_rate_limit", message: "slow down" }, { status: 429 })],
    ["answered by something else", () => new Response("<html>blocked</html>", { status: 403 })],
  ])("keeps the session when the refresh is %s", async (_, answer) => {
    vi.stubGlobal("fetch", async () => answer());
    const cookie = expiredSession();
    const response = await visit("/stats", cookie);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(forwarded(response, "cookie")).toBe(cookie);
    expect(forwarded(response, AUTH_OUTAGE_HEADER)).toBe("1");
  });
});
