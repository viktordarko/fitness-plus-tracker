import { afterEach, describe, expect, it, vi } from "vitest";
import { formatDateRange, formatDateTime, formatDay, isoWeek, startOfIsoWeek, todayIn } from "@/lib/dates";

describe("formatDay", () => {
  it("writes weekday, day, short month and year without commas", () => {
    expect(formatDay("2026-11-30")).toBe("Mon 30 Nov 2026");
    expect(formatDay("2026-12-03")).toBe("Thu 3 Dec 2026");
  });

  it("writes every month the same way in every engine", () => {
    const months = Array.from(
      { length: 12 },
      (_, i) => formatDay(`2026-${String(i + 1).padStart(2, "0")}-01`).split(" ")[2],
    );
    expect(months.join(" ")).toBe("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec");
  });

  it("can drop the year or the weekday", () => {
    expect(formatDay("2026-12-04", { year: false })).toBe("Fri 4 Dec");
    expect(formatDay("2026-12-04", { weekday: false })).toBe("4 Dec 2026");
  });
});

describe("formatDateRange", () => {
  it("writes the month and year once when the ends share them", () => {
    expect(formatDateRange("2026-11-16", "2026-11-22")).toBe("16–22 Nov 2026");
    expect(formatDateRange("2026-11-30", "2026-12-06")).toBe("30 Nov – 6 Dec 2026");
    expect(formatDateRange("2026-12-28", "2027-01-03")).toBe("28 Dec 2026 – 3 Jan 2027");
  });

  it("writes a single day once", () => {
    expect(formatDateRange("2026-11-16", "2026-11-16")).toBe("16 Nov 2026");
  });
});

describe("formatDateTime", () => {
  it("formats in the given time zone", () => {
    expect(formatDateTime("2026-11-30T15:04:00Z", "UTC")).toBe("Mon 30 Nov 2026 · 3:04 p.m.");
    expect(formatDateTime("2026-12-01T02:30:00Z", "America/Toronto")).toBe("Mon 30 Nov 2026 · 9:30 p.m.");
    expect(formatDateTime("2026-12-01T00:05:00Z", "UTC")).toBe("Tue 1 Dec 2026 · 12:05 a.m.");
  });
});

describe("isoWeek", () => {
  it.each([
    ["2026-11-30", 2026, 49],
    ["2026-12-06", 2026, 49],
    ["2026-01-01", 2026, 1],
    ["2021-01-03", 2020, 53],
    ["2024-12-30", 2025, 1],
    ["2019-12-14", 2019, 50],
  ])("%s is %i week %i", (iso, year, week) => {
    expect(isoWeek(iso)).toEqual({ year, week });
  });
});

describe("startOfIsoWeek", () => {
  it.each([
    ["2026-11-30", "2026-11-30"],
    ["2026-12-06", "2026-11-30"],
    ["2026-12-03", "2026-11-30"],
    ["2021-01-03", "2020-12-28"],
  ])("%s starts on %s", (iso, monday) => {
    expect(startOfIsoWeek(iso)).toBe(monday);
  });
});

describe("todayIn", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives the date in the given time zone", () => {
    vi.useFakeTimers({ now: new Date("2027-01-01T03:30:00Z") });
    expect(todayIn("UTC")).toBe("2027-01-01");
    expect(todayIn("America/Toronto")).toBe("2026-12-31");
    expect(todayIn("Asia/Tokyo")).toBe("2027-01-01");
  });
});
