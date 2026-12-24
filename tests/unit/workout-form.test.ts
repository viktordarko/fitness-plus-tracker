import { describe, expect, it } from "vitest";
import { z } from "zod";
import { NEW_SECTION, parseAttrs, rebaseForm } from "@/lib/admin/form-state";
import {
  editableWorkoutSchema,
  EMPTY_FIELDS,
  fieldErrorsFrom,
  normalizeTags,
  planSave,
  withAppleIdFromLink,
} from "@/lib/admin/workout-form";
import { mergeWorkout } from "@/lib/sync/merge";
import { TAG_KINDS } from "@/lib/sync/types";
import { fields } from "./helpers";

describe("planSave", () => {
  it("stores only differences for synced rows and leaves untouched fields to the source", () => {
    const synced = fields({ title: "Strength with Kyle", description: "Source text" });
    const desired = fields({ title: "Strength with Kyle (Holiday)", description: "Source text" });
    const { overrides, effective } = planSave(synced, desired);
    expect(overrides).toEqual({ title: "Strength with Kyle (Holiday)" });
    expect(effective.title).toBe("Strength with Kyle (Holiday)");

    // The next sync changes the description.
    const nextSource = fields({ title: "Strength with Kyle", description: "Fixed source text" });
    expect(mergeWorkout(nextSource, overrides)).toMatchObject({
      title: "Strength with Kyle (Holiday)",
      description: "Fixed source text",
    });
  });

  it("resetting a field to the source value removes its override", () => {
    const synced = fields();
    expect(planSave(synced, fields()).overrides).toEqual({});
  });

  it("stores every value of a manual row, so adoption by a later sync keeps them", () => {
    const desired = fields({ title: "My manual one", music_genre: null, tags: { theme: ["pride"] } });
    const { overrides, effective } = planSave(null, desired);
    expect(overrides).toMatchObject({ title: "My manual one", modality_slug: "strength", "tags.theme": ["pride"] });
    expect(overrides).not.toHaveProperty("music_genre");
    expect(effective).toEqual(mergeWorkout(desired, {}));
    // Adopted: admin values win, the source fills the blanks.
    const source = fields({ title: "Strength with Kyle", music_genre: "Pop" });
    expect(mergeWorkout(source, overrides)).toMatchObject({ title: "My manual one", music_genre: "Pop" });
  });

  it("uses an empty base that has no values of its own", () => {
    expect(
      Object.values(EMPTY_FIELDS).every(
        (v) =>
          v === null ||
          v === "" ||
          v === false ||
          v === "weekly" ||
          (typeof v === "object" && Object.keys(v as object).length === 0),
      ),
    ).toBe(true);
  });
});

describe("editableWorkoutSchema", () => {
  const base = {
    modality_slug: "strength",
    person_slug: "kyle",
    release_kind: "weekly",
    release_date: "2026-11-30",
    episode: 1,
    title: " Title ",
    duration_min: 30,
    exact_duration_ms: null,
    music_genre: "  ",
    description: null,
    format_summary: null,
    detail_sections: [],
    dumbbell_count: 2,
    prenatal: false,
    playlist_url: "",
    link_url: "https://fitness.apple.com/us/workout/x/123",
    apple_id: "",
    artwork_url: null,
    source_notes: null,
    attrs: { hills: true },
  };

  it("trims and nulls empty strings", () => {
    const parsed = editableWorkoutSchema.parse(base);
    expect(parsed).toMatchObject({ title: "Title", music_genre: null, playlist_url: null, apple_id: null });
  });

  it("rejects unsafe URLs, bad apple ids and weekly rows without a date", () => {
    expect(editableWorkoutSchema.safeParse({ ...base, link_url: "javascript:alert(1)" }).success).toBe(false);
    expect(editableWorkoutSchema.safeParse({ ...base, apple_id: "12a" }).success).toBe(false);
    expect(editableWorkoutSchema.safeParse({ ...base, release_date: null }).success).toBe(false);
    expect(editableWorkoutSchema.safeParse({ ...base, release_kind: "program", release_date: null }).success).toBe(
      true,
    );
  });

  it("drops sections nobody filled in and names the ones that are incomplete", () => {
    const parse = (detail_sections: Array<{ label: string; body: string }>) =>
      editableWorkoutSchema.safeParse({ ...base, detail_sections });
    const full = { label: "Moves", body: "Squats" };
    expect(parse([NEW_SECTION, full, { label: " ", body: " " }]).data?.detail_sections).toEqual([full]);
    expect(parse([{ label: "Cooldown", body: " " }]).error?.issues).toMatchObject([
      { path: ["detail_sections"], message: '"Cooldown" has no text. Add some or remove it.' },
    ]);
    expect(parse([{ label: "", body: "Squats" }]).error?.issues[0]?.message).toBe("Give every section a title.");
  });

  it("derives apple_id from the link", () => {
    expect(withAppleIdFromLink(editableWorkoutSchema.parse(base)).apple_id).toBe("123");
    expect(
      withAppleIdFromLink({ apple_id: "9", link_url: "https://fitness.apple.com/us/workout/x/123" }).apple_id,
    ).toBe("9");
  });
});

describe("normalizeTags", () => {
  it("dedupes, sorts, drops empties and unknown kinds", () => {
    expect(normalizeTags({ theme: ["b", "a", "b"], move: [], bogus: ["x"] })).toEqual({ theme: ["a", "b"] });
  });
});

describe("fieldErrorsFrom", () => {
  const save = z.object({
    fields: editableWorkoutSchema,
    newTagLabels: z.partialRecord(z.enum(TAG_KINDS), z.array(z.string().max(80, "Too long"))),
    archived: z.boolean(),
  });
  const input = { fields: { ...fields(), tags: undefined }, newTagLabels: {}, archived: false };
  const errors = (value: unknown) => fieldErrorsFrom(save.safeParse(value).error?.issues ?? []);

  it("keys every issue by the field that shows it", () => {
    const long = { label: "x".repeat(41), body: "Squats" };
    expect(
      errors({ ...input, fields: { ...input.fields, episode: -1, detail_sections: [long], attrs: { Hills: true } } }),
    ).toEqual({
      episode: expect.any(String),
      detail_sections: "Section titles can be 40 characters at most.",
      attrs: '"Hills": keys can only use lowercase letters, digits and _',
    });
    expect(errors({ ...input, fields: { ...input.fields, attrs: { hills: null } } }).attrs).toMatch(
      /^"hills": must be text/,
    );
  });

  it("covers tag boxes, and falls back to the form", () => {
    expect(errors({ ...input, newTagLabels: { theme: ["x".repeat(81)] }, archived: "no" })).toEqual({
      "tags.theme": "Too long",
      form: expect.any(String),
    });
    expect(errors(input)).toEqual({});
  });
});

describe("parseAttrs", () => {
  it("reads a JSON object, and an empty box as none", () => {
    expect(parseAttrs('{"hills": true}')).toEqual({ hills: true });
    expect(parseAttrs("")).toEqual({});
  });

  it.each(["{", "[1]", "null", "3", '"text"'])("refuses %s", (text) => {
    expect(parseAttrs(text)).toBeNull();
  });
});

describe("rebaseForm", () => {
  it("takes the saved row's values and keeps what was typed after the save was sent", () => {
    const sent = { title: " New title ", music_genre: "Pop", tags: ["a"] };
    const fresh = { title: "New title", music_genre: "Pop", tags: ["a", "b"] };
    expect(rebaseForm({ ...sent, music_genre: "Rock" }, sent, fresh)).toEqual({ ...fresh, music_genre: "Rock" });
    expect(rebaseForm(sent, structuredClone(sent), fresh)).toEqual(fresh);
  });

  it("clears tag text that was sent, and keeps text typed since", () => {
    const sent: Record<string, string> = { theme: "pride" };
    expect(rebaseForm(sent, sent, {})).toEqual({});
    expect(rebaseForm({ ...sent, move: "squat" }, sent, {})).toEqual({ move: "squat" });
  });
});
