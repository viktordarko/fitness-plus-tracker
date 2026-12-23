import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/safe-next";

describe("safeNext", () => {
  it.each(["/workouts", "/workouts/bulk?modality=strength&people=kyle", "/programs/3-perfect-weeks#week-2", "/"])(
    "keeps same-site path %s",
    (v) => {
      expect(safeNext(v)).toBe(v);
    },
  );

  it.each([
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "/\r//evil.example",
    "/x\\..\\evil",
    "https://evil.example",
    "javascript:alert(1)",
    "workouts",
    "",
    "/\u007f/evil.example",
  ])("refuses %j", (v) => {
    expect(safeNext(v)).toBe("/workouts");
  });

  it("refuses missing values", () => {
    expect(safeNext(null)).toBe("/workouts");
    expect(safeNext(undefined)).toBe("/workouts");
  });

  it("never yields a value a browser resolves off-site", () => {
    for (const v of ["/\t/evil.example", "/.//evil.example", "/%2e//evil.example", "/x/..//evil.example"]) {
      expect(new URL(safeNext(v), "https://app.test").origin).toBe("https://app.test");
    }
  });
});
