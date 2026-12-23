import { describe, expect, it } from "vitest";
import { titleMentions, titleStartsWith } from "@/lib/title-match";

describe("titleStartsWith", () => {
  it.each([
    ["Kickboxing with Nez", "Kickboxing", true],
    ["kickboxing with Nez", "Kickboxing", true],
    ["Time to Walk with Jane", "Time to Walk", true],
    ["  Yoga with Molly", " Yoga ", true],
    ["Coreography", "Core", false],
    ["Core", "Core", true],
    ["Core: Abs", "Core", true],
    ["HIIT 2.0", "HIIT", true],
    ["Strength with Kyle", "Kickboxing", false],
    ["Cycling with Jonelle", "", false],
    ["Cycling with Jonelle", null, false],
    ["Cycling with Jonelle", undefined, false],
    ["Mindful Cooldown", "  ", false],
  ])("%j starts with %j: %s", (title, name, expected) => {
    expect(titleStartsWith(title, name)).toBe(expected);
  });

  it("escapes regex characters in the name", () => {
    expect(titleStartsWith("HIIT (Advanced) with Sam", "HIIT (Advanced)")).toBe(true);
    expect(titleStartsWith("HIITX with Sam", "HIIT.")).toBe(false);
  });
});

describe("titleMentions", () => {
  it.each([
    ["1. Strength with Kyle", "Kyle", true],
    ["1. Strength with kyle", "Kyle", true],
    ["Strength with Kylee", "Kyle", false],
    ["Dance with Jamie-Ray", "Jamie-Ray", true],
    ["Dance with Jamie-Ray", "Jamie", true],
    ["HIIT with C.J.", "C.J.", true],
    ["HIIT with Zoë", "Zoë", true],
    ["HIIT with Zoëy", "Zoë", false],
    ["Strength with Kyle", null, false],
    ["Strength with Kyle", "", false],
  ])("%j mentions %j: %s", (title, name, expected) => {
    expect(titleMentions(title, name)).toBe(expected);
  });
});
