import { describe, expect, it } from "vitest";
import {
  appleIdFromLink,
  cleanText,
  firstImage,
  jsonEqual,
  longText,
  normalizeUrl,
  parseDate,
  parseDumbbell,
  parseDurationMinutes,
  parseEpisode,
  slugify,
  stableStringify,
} from "@/lib/sync/normalize";

describe("slugify", () => {
  it("folds accents, ampersands and apostrophes", () => {
    expect(slugify("Jessica Skye")).toBe("jessica-skye");
    expect(slugify("Rock & Pop")).toBe("rock-and-pop");
    expect(slugify("Veteran's Day")).toBe("veterans-day");
    expect(slugify("Música Latina")).toBe("musica-latina");
    expect(slugify("  --  ")).toBe("");
  });
});

describe("text", () => {
  it("cleans whitespace and empties", () => {
    expect(cleanText("  a \r\n\n\n\nb  ")).toBe("a\n\nb");
    expect(cleanText("   ")).toBeNull();
    expect(cleanText(3)).toBeNull();
  });
  it("reads SeaTable long-text objects", () => {
    expect(longText({ text: "Hello\n", preview: "Hello" })).toBe("Hello");
    expect(longText("plain")).toBe("plain");
    expect(longText({})).toBeNull();
  });
});

describe("values", () => {
  it("parses durations", () => {
    expect(parseDurationMinutes("30 min")).toBe(30);
    expect(parseDurationMinutes("5min")).toBe(5);
    expect(parseDurationMinutes(45)).toBe(45);
    expect(parseDurationMinutes("half an hour")).toBeNull();
  });

  it("parses and validates dates", () => {
    expect(parseDate("2026-11-30")).toBe("2026-11-30");
    expect(parseDate("2026-11-30 00:00")).toBe("2026-11-30");
    expect(parseDate("2026-02-30")).toBeNull();
    expect(parseDate("30/11/2026")).toBeNull();
    expect(parseDate(null)).toBeNull();
  });

  it("parses episodes from numbers and auto-number strings", () => {
    expect(parseEpisode(12)).toBe(12);
    expect(parseEpisode("0012")).toBe(12);
    expect(parseEpisode(1.5)).toBeNull();
    expect(parseEpisode("12a")).toBeNull();
  });

  it("extracts the Apple workout id", () => {
    expect(appleIdFromLink("https://fitness.apple.com/us/workout/strength-with-kyle/1234567890")).toBe("1234567890");
    expect(appleIdFromLink("https://fitness.apple.com/us/workout/x/123?l=en")).toBe("123");
    expect(appleIdFromLink("https://example.com/workout/x/123")).toBeNull();
    expect(appleIdFromLink(null)).toBeNull();
  });

  it("accepts only http(s) URLs", () => {
    expect(normalizeUrl(" https://music.apple.com/x ")).toBe("https://music.apple.com/x");
    expect(normalizeUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeUrl("not a url")).toBeNull();
    expect(firstImage(["nope", "https://is1.mzstatic.com/a.jpg"])).toBe("https://is1.mzstatic.com/a.jpg");
  });

  it("splits dumbbell count from weight label", () => {
    expect(parseDumbbell("2 Heavy")).toEqual({ count: 2, label: "Heavy" });
    expect(parseDumbbell("1 Light/Medium")).toEqual({ count: 1, label: "Light/Medium" });
    expect(parseDumbbell("2h")).toEqual({ count: 2, label: "h" });
    expect(parseDumbbell('2 "You can curl and press"')).toEqual({ count: 2, label: "You can curl and press" });
    expect(parseDumbbell("2")).toEqual({ count: 2, label: "Unspecified" });
    expect(parseDumbbell("Bodyweight")).toEqual({ count: null, label: "Bodyweight" });
    expect(parseDumbbell("  ")).toBeNull();
  });
});

describe("stableStringify", () => {
  it("ignores key order and undefined", () => {
    expect(stableStringify({ b: 1, a: [1, { d: 2, c: undefined }] })).toBe('{"a":[1,{"d":2}],"b":1}');
    expect(jsonEqual({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    expect(jsonEqual([1, 2], [2, 1])).toBe(false);
  });
});
