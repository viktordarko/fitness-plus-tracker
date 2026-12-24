import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dbError } from "@/lib/db-error";

type Answer = { data: unknown; error: { message: string; code: string } | null };
const rpc = vi.hoisted(() => vi.fn<() => Promise<Answer>>());
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/auth", () => ({ sessionClaims: async () => ({ sub: "user" }), getViewer: async () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));
vi.mock("@/lib/cron", () => ({ isCronRequest: () => true }));

const outage = { message: "permission denied", code: "42501", details: "Failing row contains (my note)", hint: null };

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  rpc.mockReset();
});

describe("dbError", () => {
  it("keeps the message and carries the database error as its cause", () => {
    expect(dbError(outage)).toMatchObject({ message: "permission denied", cause: outage });
    expect(dbError(outage, "load workouts").message).toBe("load workouts: permission denied");
  });
});

describe("workout actions", () => {
  const save = async () => {
    const { saveNote } = await import("@/app/(app)/workouts/actions");
    return saveNote({ workoutId: crypto.randomUUID(), body: "my note", expectedUpdatedAt: null });
  };

  it("log an unexpected database error without the row it quotes", async () => {
    rpc.mockResolvedValue({ data: null, error: outage });
    expect(await save()).toMatchObject({ ok: false, error: "Something went wrong. Try again." });
    expect(console.error).toHaveBeenCalledOnce();
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain("42501");
    expect(logged).not.toContain("my note");
  });

  it("don't log an answer meant for the reader", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "not_authenticated", code: "P0001" } });
    expect(await save()).toMatchObject({ ok: false, error: "Your session expired. Sign in again." });
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe("dbFailure", () => {
  it("logs only the errors it has no text for", async () => {
    const { dbFailure } = await import("@/lib/admin/action");
    expect(dbFailure({ message: "in_use" }, { in_use: "Still in use." })).toEqual({
      ok: false,
      error: "Still in use.",
    });
    expect(console.error).not.toHaveBeenCalled();
    expect(dbFailure(outage)).toEqual({ ok: false, error: "permission denied" });
    expect(console.error).toHaveBeenCalledWith(expect.any(String), outage);
  });
});

describe("keepalive cron", () => {
  it("logs a failed ping", async () => {
    const { GET } = await import("@/app/api/cron/keepalive/route");
    rpc.mockResolvedValue({ data: null, error: outage });
    expect((await GET(new Request("https://app.example/api/cron/keepalive"))).status).toBe(500);
    expect(console.error).toHaveBeenCalledWith(expect.any(String), outage);
  });
});
