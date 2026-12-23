import { describe, expect, it } from "vitest";
import { TAG_LABELS, tagKindLabel } from "@/lib/sync/tag-labels";
import { TAG_KINDS } from "@/lib/sync/types";

describe("TAG_LABELS", () => {
  it("names every tag kind, in sentence case", () => {
    expect(Object.keys(TAG_LABELS).sort()).toEqual([...TAG_KINDS].sort());
    for (const label of Object.values(TAG_LABELS)) expect(label).toMatch(/^[A-Z][a-z ]+$/);
  });
});

describe("tagKindLabel", () => {
  it("labels known kinds", () => {
    expect(tagKindLabel("body_focus")).toBe("Body focus");
    expect(tagKindLabel("substitute")).toBe("Substitute for");
  });

  it.each([
    ["new_kind", "new kind"],
    ["constructor", "constructor"],
    ["toString", "toString"],
  ])("falls back to the raw kind for %s", (kind, expected) => {
    expect(tagKindLabel(kind)).toBe(expected);
  });
});
