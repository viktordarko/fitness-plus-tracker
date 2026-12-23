import { describe, expect, it } from "vitest";
import { canForceSync, guardReasons } from "@/lib/admin/sync-guard";

const tripped = { tripped: true, reasons: ["Table Yoga is missing"] };
const fine = { tripped: false, reasons: [] };
const review = { mode: "apply", status: "needs_review", guard: tripped };

describe("guardReasons", () => {
  it("gives the reasons of a tripped guard only", () => {
    expect(guardReasons(review)).toEqual(["Table Yoga is missing"]);
    expect(guardReasons({ ...review, guard: fine })).toEqual([]);
  });

  it("copes with runs that saved no guard, or something else", () => {
    expect(guardReasons({ ...review, guard: null })).toEqual([]);
    expect(guardReasons({ ...review, guard: { tripped: true } })).toEqual([]);
    expect(guardReasons(undefined)).toEqual([]);
  });
});

describe("canForceSync", () => {
  it("offers it for a run that needs review, older runs without guard data included", () => {
    expect(canForceSync(review, review)).toBe(true);
    expect(canForceSync({ ...review, guard: null }, { ...review, guard: null })).toBe(true);
  });

  it("follows a newer preview when it has guard data", () => {
    const preview = { mode: "preview", status: "previewed", guard: tripped };
    expect(canForceSync(preview, null)).toBe(true);
    expect(canForceSync({ ...preview, guard: fine }, review)).toBe(false);
    expect(canForceSync({ ...preview, status: "failed", guard: null }, review)).toBe(true);
  });

  it("stops offering it once a run applied, forced ones included", () => {
    const forced = { mode: "apply", status: "succeeded", guard: tripped };
    expect(canForceSync(forced, forced)).toBe(false);
    expect(canForceSync(undefined, null)).toBe(false);
  });
});
