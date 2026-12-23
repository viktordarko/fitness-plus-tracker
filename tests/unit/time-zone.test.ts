import { describe, expect, it } from "vitest";
import { pickTimeZone, timeZoneCookie } from "@/lib/time-zone";

describe("pickTimeZone", () => {
  it("takes the first candidate that is a real time zone", () => {
    expect(pickTimeZone("America/Toronto", "Asia/Tokyo")).toBe("America/Toronto");
    expect(pickTimeZone(undefined, "Asia/Tokyo")).toBe("Asia/Tokyo");
    expect(pickTimeZone("Not/AZone", "Asia/Tokyo")).toBe("Asia/Tokyo");
  });

  it.each([
    [undefined, null],
    ["", ""],
    ["'; drop", "%00"],
    ["America/Toronto\n", "x".repeat(5000)],
  ])("falls back to UTC for %j and %j", (cookie, header) => {
    expect(pickTimeZone(cookie, header)).toBe("UTC");
  });
});

describe("timeZoneCookie", () => {
  it("writes a site-wide, long-lived, encoded cookie", () => {
    expect(timeZoneCookie("America/Toronto", "")).toBe("tz=America%2FToronto; Path=/; Max-Age=31536000; SameSite=Lax");
  });

  it("writes only when the zone changed", () => {
    expect(timeZoneCookie("America/Toronto", "a=1; tz=America%2FToronto; b=2")).toBeNull();
    expect(timeZoneCookie("Asia/Tokyo", "a=1; tz=America%2FToronto")).toMatch(/^tz=Asia%2FTokyo;/);
    expect(timeZoneCookie("Asia/Tokyo", "xtz=Asia%2FTokyo")).not.toBeNull();
  });
});
