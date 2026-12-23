import { describe, expect, it } from "vitest";
import { parseNoteDraft } from "@/components/workouts/note-draft";

describe("parseNoteDraft", () => {
  it("reads a draft back, also an emptied one and one without an earlier note", () => {
    for (const draft of [
      { body: "24 kg", updatedAt: "2026-12-23T10:00:00.1+00:00", unconfirmed: ["24"] },
      { body: "", updatedAt: null, unconfirmed: [] },
    ])
      expect(parseNoteDraft(JSON.stringify(draft))).toEqual(draft);
  });

  it.each([
    null,
    "",
    "{",
    "null",
    "[]",
    '{"body":1,"updatedAt":null,"unconfirmed":[]}',
    '{"body":"x"}',
    '{"body":"x","updatedAt":null}',
    '{"body":"x","updatedAt":null,"unconfirmed":[1]}',
  ])("ignores %j", (json) => {
    expect(parseNoteDraft(json)).toBeNull();
  });
});
