import { describe, expect, it } from "vitest";
import {
  formatWorkoutCursor,
  isCalendarDate,
  isRejectedCursor,
  nextPageParams,
  parseWorkoutCursor,
} from "@/lib/cursor";

const ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

describe("isCalendarDate", () => {
  it.each(["2024-01-01", "2024-02-29", "2023-12-31", "1000-01-01", "9999-12-31"])("accepts %s", (v) => {
    expect(isCalendarDate(v)).toBe(true);
  });

  it.each([
    "2024-02-30",
    "2023-02-29",
    "2024-04-31",
    "2024-13-01",
    "2024-00-10",
    "2024-01-00",
    "0000-01-01",
    "0999-12-31",
    "10000-01-01",
    "2024-1-01",
    "2024-01-01T00:00:00Z",
    " 2024-01-01",
    "2024/01/01",
    "",
  ])("refuses %j", (v) => {
    expect(isCalendarDate(v)).toBe(false);
  });
});

describe("parseWorkoutCursor", () => {
  it("reads a dated cursor", () => {
    expect(parseWorkoutCursor(`2024-01-15_${ID}`)).toEqual({ releaseDate: "2024-01-15", id: ID });
  });

  it("reads an undated cursor", () => {
    expect(parseWorkoutCursor(`-_${ID}`)).toEqual({ releaseDate: null, id: ID });
  });

  it("accepts upper-case uuids", () => {
    expect(parseWorkoutCursor(`2024-01-15_${ID.toUpperCase()}`)?.id).toBe(ID.toUpperCase());
  });

  it.each([
    "2024-01-01_",
    `_${ID}`,
    `2024-02-30_${ID}`,
    `0000-01-01_${ID}`,
    `2024-01-01_${ID}_x`,
    `2024-01-01_${ID.slice(0, -1)}`,
    `2024-01-01_${ID}0`,
    `2024-01-01_${ID.replaceAll("-", "")}`,
    `2024-01-01_{${ID}}`,
    `2024-01-01_${ID.replace("7", "g")}`,
    `2024-01-01 ${ID}`,
    "garbage",
    "",
  ])("treats %j as no cursor", (v) => {
    expect(parseWorkoutCursor(v)).toBeNull();
  });

  it("ignores missing and repeated values", () => {
    expect(parseWorkoutCursor(undefined)).toBeNull();
    expect(parseWorkoutCursor([`2024-01-15_${ID}`, `2024-01-14_${ID}`])).toBeNull();
  });

  it("round-trips through formatWorkoutCursor", () => {
    for (const cursor of [
      { releaseDate: "2024-01-15", id: ID },
      { releaseDate: null, id: ID },
    ]) {
      expect(parseWorkoutCursor(formatWorkoutCursor(cursor))).toEqual(cursor);
    }
  });
});

describe("isRejectedCursor", () => {
  const cursor = { releaseDate: "2024-01-15", id: ID };

  it.each(["22P02", "22007", "22008"])("retries on %s when a cursor was sent", (code) => {
    expect(isRejectedCursor({ code }, cursor)).toBe(true);
  });

  it("does not retry without a cursor, on other errors, or without an error", () => {
    expect(isRejectedCursor({ code: "22P02" }, null)).toBe(false);
    expect(isRejectedCursor({ code: "42501" }, cursor)).toBe(false);
    expect(isRejectedCursor({}, cursor)).toBe(false);
    expect(isRejectedCursor(null, cursor)).toBe(false);
  });
});

describe("nextPageParams", () => {
  const cursor = { releaseDate: "2024-01-15", id: ID };

  it("keeps every value of repeated filters and replaces the cursor", () => {
    const next = nextPageParams(
      {
        q: "core",
        people: ["kyle", "jessica"],
        durations: ["10", "20"],
        "tag.body_focus": ["core", "upper-body"],
        after: `2024-02-01_${ID}`,
        status: undefined,
      },
      cursor,
    );
    expect(next.getAll("people")).toEqual(["kyle", "jessica"]);
    expect(next.getAll("durations")).toEqual(["10", "20"]);
    expect(next.getAll("tag.body_focus")).toEqual(["core", "upper-body"]);
    expect(next.get("q")).toBe("core");
    expect(next.has("status")).toBe(false);
    expect(next.getAll("after")).toEqual([`2024-01-15_${ID}`]);
  });

  it("drops a repeated old cursor", () => {
    const next = nextPageParams({ after: ["a", "b"] }, { releaseDate: null, id: ID });
    expect(next.toString()).toBe(`after=-_${ID}`);
  });
});
