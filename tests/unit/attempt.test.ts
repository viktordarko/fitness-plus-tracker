import { redirect } from "next/navigation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attempt } from "@/lib/attempt";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("attempt", () => {
  it("passes the answer through, failures included", async () => {
    await expect(attempt(async () => ({ ok: true, data: 1 }))).resolves.toEqual({ ok: true, data: 1 });
    await expect(attempt(async () => ({ ok: false, error: "no" }))).resolves.toEqual({ ok: false, error: "no" });
  });

  it("turns a dropped connection into a failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await attempt(async (): Promise<{ ok: true }> => {
      throw new TypeError("Failed to fetch");
    });
    expect(result).toMatchObject({ ok: false, code: "unreachable" });
  });

  it("lets redirects through", async () => {
    await expect(attempt(async (): Promise<{ ok: true }> => redirect("/login"))).rejects.toThrow("NEXT_REDIRECT");
  });
});
