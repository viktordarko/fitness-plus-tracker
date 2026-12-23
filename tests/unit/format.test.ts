import { describe, expect, it } from "vitest";
import { addDays, percent } from "@/lib/format";

describe("percent", () => {
  it.each([
    [0, 0, "0%"],
    [5, 0, "0%"],
    [0, 952, "0%"],
    [1, 9075, "<0.1%"],
    [1, 1000, "0.1%"],
    [1, 952, "0.1%"],
    [34, 1000, "3.4%"],
    [5, 100, "5.0%"],
    [996, 10000, "10%"],
    [1, 10, "10%"],
    [312, 952, "33%"],
    [1, 3, "33%"],
    [2, 3, "67%"],
    [990, 1000, "99%"],
    [9074, 9075, ">99%"],
    [995, 1000, ">99%"],
    [952, 952, "100%"],
  ])("%i of %i is %s", (part, whole, expected) => {
    expect(percent(part, whole)).toBe(expected);
  });

  it("never shows a partial share as 0% or 100%", () => {
    for (const whole of [7, 99, 952, 9075, 123_456]) {
      for (const part of [1, whole - 1]) {
        expect(percent(part, whole)).not.toMatch(/^(0|0\.0|100)%$/);
      }
    }
  });
});

describe("addDays", () => {
  it("adds and subtracts days across month and year ends", () => {
    expect(addDays("2026-11-30", 6)).toBe("2026-12-06");
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
  });
});
