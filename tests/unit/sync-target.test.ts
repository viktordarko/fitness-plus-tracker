import { describe, expect, it } from "vitest";
import { isLocalUrl, resolveSyncTarget } from "@/lib/sync/target";

const shell = { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55321", SUPABASE_SECRET_KEY: "shell-key" };
const file = { NEXT_PUBLIC_SUPABASE_URL: "https://prod.example", SUPABASE_SECRET_KEY: "file-key" };

describe("resolveSyncTarget", () => {
  it("uses the file named with --env over the shell's variables", () => {
    expect(resolveSyncTarget({ shell, file, fileName: ".env.prod", fileWins: true })).toEqual({
      url: "https://prod.example",
      key: "file-key",
    });
  });

  it("lets the shell win over the default file", () => {
    expect(resolveSyncTarget({ shell, file, fileName: ".env.local", fileWins: false })).toEqual({
      url: "http://127.0.0.1:55321",
      key: "shell-key",
    });
  });

  it("says which file lacks a usable value", () => {
    const target = (env: Record<string, string>) =>
      resolveSyncTarget({ shell: {}, file: env, fileName: ".env.prod", fileWins: true });
    expect(() => target({ SUPABASE_SECRET_KEY: "k" })).toThrow(/must be set \(\.env\.prod\)/);
    expect(() => target({ ...file, NEXT_PUBLIC_SUPABASE_URL: "prod.example" })).toThrow(/not a valid URL/);
  });
});

describe("isLocalUrl", () => {
  it.each(["http://127.0.0.1:55321", "http://localhost:55321", "http://[::1]:55321"])("%s is local", (url) => {
    expect(isLocalUrl(url)).toBe(true);
  });
  it.each(["https://abc.supabase.co", "https://localhost.example.com", "http://127.0.0.1.example.com"])(
    "%s is remote",
    (url) => {
      expect(isLocalUrl(url)).toBe(false);
    },
  );
});
