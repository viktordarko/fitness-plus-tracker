import { describe, expect, it } from "vitest";
import {
  holdFailed,
  holdSaved,
  holdSending,
  holdServerRender,
  nothingHeld,
  shownValue,
} from "@/components/workouts/held-value";

describe("held value", () => {
  it("shows the change until a server render that follows the answer", () => {
    let held = holdSending<boolean>(nothingHeld, 1, true);
    expect(shownValue(held, false)).toBe(true);
    // Another row's answer refreshed the page; this change isn't in it yet.
    held = holdServerRender(held);
    expect(shownValue(held, false)).toBe(true);
    held = holdSaved(held, 1, true);
    expect(shownValue(held, false)).toBe(true);
    held = holdServerRender(held);
    expect(shownValue(held, true)).toBe(true);
    // Undone elsewhere later.
    expect(shownValue(held, false)).toBe(false);
  });

  it("goes back to the server's value after a failure", () => {
    const held = holdFailed(holdSending<boolean>(nothingHeld, 1, true), 1);
    expect(shownValue(held, false)).toBe(false);
  });

  it("goes back to the last confirmed value when a second change fails before the page refreshed", () => {
    let held = holdSaved(holdSending<string>(nothingHeld, 1, "a"), 1, "a");
    held = holdFailed(holdSending(held, 2, "b"), 2);
    expect(shownValue(held, "old")).toBe("a");
  });

  it("keeps showing a newer change when an older one is answered", () => {
    const both = holdSending(holdSending<string>(nothingHeld, 1, "a"), 2, "b");
    expect(shownValue(holdSaved(both, 1, "a"), "old")).toBe("b");
    expect(shownValue(holdFailed(both, 1), "old")).toBe("b");
  });

  it("shows what the server stored when that differs from what was sent", () => {
    const held = holdSaved(holdSending<string>(nothingHeld, 1, "2026-12-23"), 1, "2026-12-01");
    expect(shownValue(held, "old")).toBe("2026-12-01");
  });

  it("holds a null value as a value", () => {
    expect(shownValue(holdSending<string | null>(nothingHeld, 1, null), "easy")).toBeNull();
  });
});
