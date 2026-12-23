import { describe, expect, it } from "vitest";
import {
  changedFields,
  computeOverrides,
  conflictingOverrides,
  isValidOverrideKey,
  mergeWorkout,
} from "@/lib/sync/merge";
import { fields } from "./helpers";

describe("mergeWorkout", () => {
  const synced = fields({ attrs: { hills: true }, tags: { body_focus: ["full-body"], theme: ["holiday"] } });

  it("lets overrides win and null clear", () => {
    const merged = mergeWorkout(synced, {
      title: "Strength with Kyle (Holiday)",
      music_genre: null,
      "tags.theme": [],
      "attrs.hills": null,
      "attrs.note": "outdoor",
    });
    expect(merged.title).toBe("Strength with Kyle (Holiday)");
    expect(merged.music_genre).toBeNull();
    expect(merged.tags).toEqual({ body_focus: ["full-body"] });
    expect(merged.attrs).toEqual({ note: "outdoor" });
  });

  it("ignores null on required fields and unknown keys", () => {
    const merged = mergeWorkout(synced, { title: null, modality_slug: null, bogus: 1, "tags.nope": ["x"] });
    expect(merged.title).toBe(synced.title);
    expect(merged.modality_slug).toBe("strength");
    expect(merged).not.toHaveProperty("bogus");
  });

  it("does not mutate the synced value", () => {
    const copy = structuredClone(synced);
    mergeWorkout(synced, { "tags.body_focus": ["upper-body"], "attrs.hills": false });
    expect(synced).toEqual(copy);
  });
});

describe("computeOverrides", () => {
  it("stores only differences, and round-trips through mergeWorkout", () => {
    const synced = fields({ tags: { theme: ["a", "b"] }, attrs: { hills: true } });
    const desired = fields({ title: "New", tags: { move: ["squat"], theme: ["a", "b"] }, attrs: {} });
    const overrides = computeOverrides(synced, desired);
    expect(overrides).toEqual({ title: "New", "tags.move": ["squat"], "attrs.hills": null });
    expect(mergeWorkout(synced, overrides)).toEqual(mergeWorkout(desired, {}));
    // Tag order is not a difference.
    expect(computeOverrides(synced, fields({ tags: { theme: ["b", "a"] }, attrs: { hills: true } }))).toEqual({});
  });

  it("is empty when nothing changed", () => {
    expect(computeOverrides(fields(), fields())).toEqual({});
  });
});

describe("conflicts and diffs", () => {
  it("flags overrides whose source value changed", () => {
    const before = fields({ title: "A", description: "x" });
    const after = fields({ title: "B", description: "y" });
    expect(conflictingOverrides(before, after, { title: "Mine" })).toEqual([
      { key: "title", previous: "A", next: "B", override: "Mine" },
    ]);
    expect(conflictingOverrides(before, before, { title: "Mine" })).toEqual([]);
    expect(conflictingOverrides(null, after, { title: "Mine" })).toEqual([]);
  });

  it("lists changed fields", () => {
    const before = fields({ tags: { theme: ["a"] }, attrs: { hills: true } });
    const after = fields({ episode: 101, tags: { theme: ["a", "b"] }, attrs: {} });
    expect(changedFields(before, after)).toEqual(["attrs.hills", "episode", "tags.theme"]);
  });

  it("validates override keys", () => {
    expect(isValidOverrideKey("title")).toBe(true);
    expect(isValidOverrideKey("tags.move")).toBe(true);
    expect(isValidOverrideKey("attrs.length_min")).toBe(true);
    expect(isValidOverrideKey("attrs.Bad Key")).toBe(false);
    expect(isValidOverrideKey("tags.unknown")).toBe(false);
    expect(isValidOverrideKey("overrides")).toBe(false);
  });
});
