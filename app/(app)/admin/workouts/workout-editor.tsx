"use client";

import { XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { Section } from "@/components/section-heading";
import { textLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { NEW_SECTION, rebaseForm } from "@/lib/admin/form-state";
import { attempt } from "@/lib/attempt";
import { jsonEqual } from "@/lib/sync/normalize";
import { TAG_LABELS } from "@/lib/sync/tag-labels";
import { TAG_KINDS, type DetailSection, type TagKind, type WorkoutFields } from "@/lib/sync/types";
import { forgetListsAfter } from "@/lib/workout-lists";
import { chipRemoveButton, ErrorText, Notice } from "../admin-ui";
import { saveWorkout, type SaveWorkoutInput } from "./actions";
import type { EditorOptions, EditorRow } from "./data";

type Scalar = Exclude<keyof WorkoutFields, "tags" | "attrs" | "detail_sections">;

const checkboxClass = "size-5 shrink-0 rounded-[3px] accent-primary focus-ring";

const resetClass = `shrink-0 text-[12.5px] ${textLink}`;

const BLANK: WorkoutFields = {
  modality_slug: "strength",
  person_slug: null,
  release_kind: "weekly",
  release_date: null,
  episode: null,
  title: "",
  duration_min: null,
  exact_duration_ms: null,
  music_genre: null,
  description: null,
  format_summary: null,
  detail_sections: [],
  dumbbell_count: null,
  prenatal: false,
  playlist_url: null,
  link_url: null,
  apple_id: null,
  artwork_url: null,
  source_notes: null,
  attrs: {},
  tags: {},
};

const FIX_FIELDS = "Fix the highlighted fields.";

/** `slug` is null for typed text that matched no tag: the server resolves or creates it. */
type TagChip = { slug: string | null; label: string };

function chipsFor(kind: TagKind, slugs: string[] | undefined, options: EditorOptions): TagChip[] {
  return (slugs ?? []).map((slug) => ({ slug, label: options.tags[kind]?.[slug] ?? slug }));
}

/** Picks an existing tag only when exactly one label matches, ignoring case. */
function chipFromText(kind: TagKind, text: string, options: EditorOptions): TagChip | null {
  const label = text.trim();
  if (!label) return null;
  const [match, ...others] = Object.entries(options.tags[kind] ?? {}).filter(
    ([, l]) => l.toLowerCase() === label.toLowerCase(),
  );
  return match && others.length === 0 ? { slug: match[0], label: match[1] } : { slug: null, label };
}

function sameChip(a: TagChip, b: TagChip) {
  return a.slug !== null || b.slug !== null ? a.slug === b.slug : a.label.toLowerCase() === b.label.toLowerCase();
}

function sameAsSource(chips: TagChip[], slugs: string[] | undefined) {
  const source = [...(slugs ?? [])].sort();
  if (chips.some((c) => c.slug === null) || chips.length !== source.length) return false;
  return chips
    .map((c) => c.slug!)
    .sort()
    .every((slug, i) => slug === source[i]);
}

interface FormState {
  fields: WorkoutFields;
  tagChips: Partial<Record<TagKind, TagChip[]>>;
  tagDraft: Partial<Record<TagKind, string>>;
  attrsText: string;
  archived: boolean;
}

function formFor(row: EditorRow | null, options: EditorOptions): FormState {
  const fields = row?.effective ?? BLANK;
  return {
    fields,
    tagChips: Object.fromEntries(TAG_KINDS.map((k) => [k, chipsFor(k, fields.tags[k], options)])),
    tagDraft: {},
    attrsText: JSON.stringify(fields.attrs, null, 2),
    archived: row?.archived ?? false,
  };
}

/** Adds the text still in the tag boxes, so a save doesn't silently drop it. */
function withDraftsAsChips(form: FormState, options: EditorOptions): FormState {
  const tagChips = { ...form.tagChips };
  for (const kind of TAG_KINDS) {
    const chip = chipFromText(kind, form.tagDraft[kind] ?? "", options);
    const chips = tagChips[kind] ?? [];
    if (chip && !chips.some((c) => sameChip(c, chip))) tagChips[kind] = [...chips, chip];
  }
  return { ...form, tagChips, tagDraft: {} };
}

function hasDraft(form: FormState) {
  return Object.values(form.tagDraft).some((text) => text?.trim());
}

export function WorkoutEditor({ row, options }: { row: EditorRow | null; options: EditorOptions }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [opening, startOpening] = useTransition();
  const pending = saving || opening;
  // The row the form was filled from. Saves send its updated_at, never that of newer props the form doesn't show.
  const [base, setBase] = useState(row);
  const [start, setStart] = useState(() => formFor(row, options));
  const [form, setForm] = useState(start);
  // What the last save sent, until the saved row comes back as props.
  const [sent, setSent] = useState<FormState | null>(null);
  const { fields: f, tagChips, tagDraft, attrsText, archived } = form;
  const dirty = hasDraft(form) || !jsonEqual({ ...form, tagDraft: {} }, start);

  if (row && row.updatedAt !== base?.updatedAt && (sent || !dirty)) {
    const fresh = formFor(row, options);
    setBase(row);
    setStart(fresh);
    setSent(null);
    setForm(
      sent
        ? {
            fields: rebaseForm(f, sent.fields, fresh.fields),
            tagChips: rebaseForm(tagChips, sent.tagChips, fresh.tagChips),
            tagDraft: rebaseForm(tagDraft, sent.tagDraft, fresh.tagDraft),
            attrsText: attrsText === sent.attrsText ? fresh.attrsText : attrsText,
            archived: archived === sent.archived ? fresh.archived : archived,
          }
        : fresh,
    );
  }

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const synced = base?.synced ?? null;
  // Tag kinds whose box shows even when empty.
  const [openedKinds, setOpenedKinds] = useState<TagKind[]>([]);
  const openKind = (kind: TagKind) => setOpenedKinds((prev) => (prev.includes(kind) ? prev : [...prev, kind]));
  const setTagChips = (kind: TagKind, change: (chips: TagChip[]) => TagChip[]) => {
    openKind(kind);
    setForm((prev) => ({ ...prev, tagChips: { ...prev.tagChips, [kind]: change(prev.tagChips[kind] ?? []) } }));
  };
  const setTagDraft = (kind: TagKind, text: string) =>
    setForm((prev) => ({ ...prev, tagDraft: { ...prev.tagDraft, [kind]: text } }));
  const addChip = (kind: TagKind, chip: TagChip | null) => {
    if (!chip) return;
    setTagChips(kind, (list) => (list.some((c) => sameChip(c, chip)) ? list : [...list, chip]));
    setTagDraft(kind, "");
  };
  const shownKinds = TAG_KINDS.filter(
    (k) => tagChips[k]?.length || synced?.tags[k]?.length || tagDraft[k] || openedKinds.includes(k),
  );
  const removeChip = (kind: TagKind, chip: TagChip) =>
    setTagChips(kind, (list) => list.filter((c) => !sameChip(c, chip)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const set = <K extends keyof WorkoutFields>(key: K, value: WorkoutFields[K]) =>
    setForm((prev) => ({ ...prev, fields: { ...prev.fields, [key]: value } }));
  const differs = (key: Scalar | "detail_sections") =>
    synced !== null && !jsonEqual(synced[key] ?? null, f[key] ?? null);

  const control = (name: string) => ({
    id: name,
    "aria-invalid": !!errors[name],
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
  });

  function field(name: Scalar | "detail_sections", label: string, children: ReactNode, show?: (v: unknown) => string) {
    const sourceValue = synced ? synced[name] : undefined;
    return (
      <div key={name} className="flex min-w-0 flex-col gap-2">
        <div className="flex min-h-6 items-center gap-2">
          <Label htmlFor={name}>{label}</Label>
          {differs(name) && <Badge variant="secondary">Edited</Badge>}
        </div>
        {children}
        {errors[name] && <ErrorText id={`${name}-error`}>{errors[name]}</ErrorText>}
        {differs(name) && (
          <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <span className="truncate">
              Source:{" "}
              {sourceValue === null || sourceValue === undefined || sourceValue === ""
                ? "—"
                : show
                  ? show(sourceValue)
                  : typeof sourceValue === "object"
                    ? JSON.stringify(sourceValue)
                    : String(sourceValue)}
            </span>
            <button
              type="button"
              className={resetClass}
              onClick={() => set(name, structuredClone(sourceValue) as never)}
            >
              Reset
            </button>
          </p>
        )}
      </div>
    );
  }

  const text = (name: Scalar, value: string) => set(name, (value === "" ? null : value) as never);
  const num = (name: Scalar, value: string) => set(name, (value === "" ? null : Number(value)) as never);

  async function submit() {
    setErrors({});
    setFormError(null);
    let attrs: Record<string, string | number | boolean>;
    try {
      attrs = JSON.parse(attrsText || "{}");
      if (!attrs || typeof attrs !== "object" || Array.isArray(attrs)) throw new Error();
    } catch {
      setFormError(FIX_FIELDS);
      setErrors({ attrs: 'Must be a JSON object, e.g. {"hills": true}' });
      return;
    }
    const submitted = withDraftsAsChips(form, options);
    setForm(submitted);
    const tagSlugs: SaveWorkoutInput["tagSlugs"] = {};
    const newTagLabels: SaveWorkoutInput["newTagLabels"] = {};
    for (const kind of TAG_KINDS) {
      const chips = submitted.tagChips[kind] ?? [];
      const slugs = chips.flatMap((c) => (c.slug ? [c.slug] : []));
      const labels = chips.flatMap((c) => (c.slug ? [] : [c.label]));
      if (slugs.length) tagSlugs[kind] = slugs;
      if (labels.length) newTagLabels[kind] = labels;
    }
    const { tags: _tags, ...fields } = f;
    setSaving(true);
    const result = await attempt(() =>
      saveWorkout({
        id: base?.id ?? null,
        fields: { ...fields, attrs },
        tagSlugs,
        newTagLabels,
        archived,
        expectedUpdatedAt: base?.updatedAt ?? null,
      }),
    );
    forgetListsAfter(result);
    setSaving(false);
    if (!result.ok) {
      setFormError(
        "code" in result
          ? `The connection dropped, so this may be saved already. ${base ? "Reload the page" : "Look for it in the workouts list"} before you save again.`
          : result.error,
      );
      setErrors(("fieldErrors" in result && result.fieldErrors) || {});
      return;
    }
    toast.success("Saved");
    if (base) {
      setSent(submitted);
      return;
    }
    startOpening(() => {
      router.push(`/admin/workouts/${result.id}`);
      // React keeps this page for the next visit: left filled, another "Create" would add a duplicate.
      const blank = formFor(null, options);
      setStart(blank);
      setForm(blank);
      setOpenedKinds([]);
    });
  }

  const details = f.detail_sections;
  const setDetail = (index: number, patch: Partial<DetailSection>) =>
    set(
      "detail_sections",
      details.map((d, i) => (i === index ? { ...d, ...patch } : d)),
    );

  return (
    <form
      className="flex flex-col gap-8"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {(base?.missing || synced) && (
        <div className="flex flex-col gap-3">
          {base?.missing && (
            <Notice>
              The community tables no longer list this workout.{" "}
              {base.archived ? "You hid it from lists and stats." : "It stays in the lists until you hide it below."}
            </Notice>
          )}
          {synced && (
            <p className="max-w-[40em] text-sm leading-normal text-pretty text-muted-foreground">
              Synced from the community catalog. Fields you change are kept across syncs; &quot;Reset&quot; goes back to
              the source value.
            </p>
          )}
        </div>
      )}

      <Section id="editor-workout" title="Workout">
        <div className="grid gap-x-4 gap-y-5 pt-1 sm:grid-cols-2">
          <div className="sm:col-span-2">
            {field(
              "title",
              "Title",
              <>
                <Input
                  {...control("title")}
                  value={f.title}
                  onChange={(e) => set("title", e.target.value)}
                  required
                  maxLength={200}
                />
              </>,
            )}
          </div>
          {field(
            "modality_slug",
            "Modality",
            <>
              <NativeSelect
                {...control("modality_slug")}
                value={f.modality_slug}
                onChange={(e) => set("modality_slug", e.target.value)}
              >
                {options.modalities.map((m) => (
                  <option key={m.slug} value={m.slug}>
                    {m.name}
                  </option>
                ))}
              </NativeSelect>
            </>,
          )}
          {field(
            "person_slug",
            "Trainer / guest",
            <>
              <NativeSelect
                {...control("person_slug")}
                value={f.person_slug ?? ""}
                onChange={(e) => set("person_slug", e.target.value || null)}
              >
                <option value="">None</option>
                {options.people.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            </>,
          )}
          {field(
            "release_kind",
            "Kind",
            <>
              <NativeSelect
                {...control("release_kind")}
                value={f.release_kind}
                onChange={(e) => set("release_kind", e.target.value as "weekly" | "program")}
              >
                <option value="weekly">Weekly release</option>
                <option value="program">Program episode</option>
              </NativeSelect>
            </>,
          )}
          {field(
            "release_date",
            "Release date",
            <>
              <Input
                {...control("release_date")}
                type="date"
                value={f.release_date ?? ""}
                onChange={(e) => text("release_date", e.target.value)}
              />
            </>,
          )}
          {field(
            "episode",
            "Episode",
            <>
              <Input
                {...control("episode")}
                type="number"
                min={0}
                value={f.episode ?? ""}
                onChange={(e) => num("episode", e.target.value)}
                className="tabular-nums"
              />
            </>,
          )}
          {field(
            "duration_min",
            "Duration (min)",
            <>
              <Input
                {...control("duration_min")}
                type="number"
                min={1}
                max={240}
                value={f.duration_min ?? ""}
                onChange={(e) => num("duration_min", e.target.value)}
                className="tabular-nums"
              />
            </>,
          )}
          {field(
            "music_genre",
            "Music",
            <>
              <Input
                {...control("music_genre")}
                value={f.music_genre ?? ""}
                onChange={(e) => text("music_genre", e.target.value)}
              />
            </>,
          )}
          {field(
            "dumbbell_count",
            "Dumbbells",
            <>
              <NativeSelect
                {...control("dumbbell_count")}
                value={f.dumbbell_count ?? ""}
                onChange={(e) => num("dumbbell_count", e.target.value)}
              >
                <option value="">Not specified</option>
                <option value="0">None</option>
                <option value="1">1</option>
                <option value="2">2</option>
              </NativeSelect>
            </>,
          )}
          {field(
            "prenatal",
            "Prenatal-friendly",
            <>
              <div className="flex h-11 items-center">
                <input
                  {...control("prenatal")}
                  type="checkbox"
                  className={checkboxClass}
                  checked={f.prenatal}
                  onChange={(e) => set("prenatal", e.target.checked)}
                />
              </div>
            </>,
            (v) => (v ? "yes" : "no"),
          )}
        </div>
      </Section>

      <Section id="editor-links" title="Links">
        <div className="grid gap-x-4 gap-y-5 pt-1 sm:grid-cols-2">
          {field(
            "link_url",
            "Apple Fitness link",
            <>
              <Input
                {...control("link_url")}
                type="url"
                value={f.link_url ?? ""}
                onChange={(e) => text("link_url", e.target.value)}
              />
            </>,
          )}
          {field(
            "apple_id",
            "Apple id (filled from the link)",
            <>
              <Input
                {...control("apple_id")}
                inputMode="numeric"
                value={f.apple_id ?? ""}
                onChange={(e) => text("apple_id", e.target.value)}
                className="tabular-nums"
              />
            </>,
          )}
          {field(
            "playlist_url",
            "Playlist link",
            <>
              <Input
                {...control("playlist_url")}
                type="url"
                value={f.playlist_url ?? ""}
                onChange={(e) => text("playlist_url", e.target.value)}
              />
            </>,
          )}
          {field(
            "artwork_url",
            "Artwork URL",
            <>
              <Input
                {...control("artwork_url")}
                type="url"
                value={f.artwork_url ?? ""}
                onChange={(e) => text("artwork_url", e.target.value)}
              />
            </>,
          )}
        </div>
      </Section>

      <Section id="editor-text" title="Description and details">
        <div className="flex flex-col gap-5 pt-1">
          {field(
            "description",
            "Description",
            <>
              <Textarea
                {...control("description")}
                value={f.description ?? ""}
                onChange={(e) => text("description", e.target.value)}
              />
            </>,
          )}
          {field(
            "format_summary",
            "Format",
            <>
              <Textarea
                {...control("format_summary")}
                value={f.format_summary ?? ""}
                onChange={(e) => text("format_summary", e.target.value)}
              />
            </>,
          )}
          {field(
            "source_notes",
            "Source notes / errata",
            <>
              <Textarea
                {...control("source_notes")}
                value={f.source_notes ?? ""}
                onChange={(e) => text("source_notes", e.target.value)}
              />
            </>,
          )}
          {field(
            "detail_sections",
            "Detail sections",
            <>
              <div className="flex flex-col gap-3">
                {details.length > 0 && (
                  <ol className="flex flex-col divide-y border-y">
                    {details.map((d, i) => (
                      <li key={i} className="flex flex-col gap-2 py-3">
                        <div className="flex gap-2">
                          <Input
                            aria-label="Section title"
                            aria-invalid={!!errors.detail_sections}
                            aria-describedby={errors.detail_sections ? "detail_sections-error" : undefined}
                            value={d.label}
                            onChange={(e) => setDetail(i, { label: e.target.value })}
                            maxLength={40}
                            className="min-w-0 flex-1"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            className="text-muted-foreground"
                            onClick={() =>
                              set(
                                "detail_sections",
                                details.filter((_, j) => j !== i),
                              )
                            }
                          >
                            Remove
                          </Button>
                        </div>
                        <Textarea
                          aria-label="Section text"
                          aria-invalid={!!errors.detail_sections}
                          aria-describedby={errors.detail_sections ? "detail_sections-error" : undefined}
                          value={d.body}
                          onChange={(e) => setDetail(i, { body: e.target.value })}
                        />
                      </li>
                    ))}
                  </ol>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="self-start max-sm:h-11"
                  onClick={() => set("detail_sections", [...details, NEW_SECTION])}
                >
                  Add section
                </Button>
              </div>
            </>,
            (v) => (v as DetailSection[]).map((d) => d.label).join(", "),
          )}
        </div>
      </Section>

      <Section id="editor-tags" title="Tags">
        <p className="-mt-1 text-[13.5px] leading-snug text-muted-foreground">
          Press Enter to add. Known spellings pick the existing tag; anything else creates one.
        </p>
        <div className="flex flex-col gap-5 pt-1">
          {shownKinds.map((kind) => {
            const chips = tagChips[kind] ?? [];
            const edited = synced !== null && !sameAsSource(chips, synced.tags[kind]);
            return (
              <div key={kind} className="flex flex-col gap-2">
                <div className="flex min-h-6 items-center gap-2">
                  <Label htmlFor={`tags.${kind}`}>{TAG_LABELS[kind]}</Label>
                  {edited && <Badge variant="secondary">Edited</Badge>}
                </div>
                {chips.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5">
                    {chips.map((chip) => (
                      <li key={chip.slug ?? `new:${chip.label}`}>
                        <Badge
                          variant={chip.slug ? "secondary" : "outline"}
                          className="h-[26px] gap-1 pr-0.5 text-[13px]"
                        >
                          {chip.label}
                          {!chip.slug && <span className="font-normal text-muted-foreground">(new)</span>}
                          <button
                            type="button"
                            aria-label={`Remove ${chip.label}`}
                            className={chipRemoveButton}
                            onClick={() => removeChip(kind, chip)}
                          >
                            <XIcon aria-hidden className="size-3" strokeWidth={2.25} />
                          </button>
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex gap-2">
                  <Input
                    {...control(`tags.${kind}`)}
                    list={`tags-${kind}-options`}
                    value={tagDraft[kind] ?? ""}
                    placeholder={`Add ${TAG_LABELS[kind].toLowerCase()}…`}
                    autoComplete="off"
                    className="min-w-0 flex-1"
                    onChange={(e) => setTagDraft(kind, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault(); // Enter adds the tag instead of submitting the form.
                      addChip(kind, chipFromText(kind, tagDraft[kind] ?? "", options));
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => addChip(kind, chipFromText(kind, tagDraft[kind] ?? "", options))}
                  >
                    Add
                  </Button>
                </div>
                <datalist id={`tags-${kind}-options`}>
                  {Object.entries(options.tags[kind] ?? {}).map(([slug, label]) => (
                    <option key={slug} value={label} />
                  ))}
                </datalist>
                {errors[`tags.${kind}`] && <ErrorText id={`tags.${kind}-error`}>{errors[`tags.${kind}`]}</ErrorText>}
                {edited && (
                  <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
                    <span className="truncate">
                      Source:{" "}
                      {chipsFor(kind, synced?.tags[kind], options)
                        .map((c) => c.label)
                        .join(" · ") || "—"}
                    </span>
                    <button
                      type="button"
                      className={resetClass}
                      onClick={() => setTagChips(kind, () => chipsFor(kind, synced?.tags[kind], options))}
                    >
                      Reset
                    </button>
                  </p>
                )}
              </div>
            );
          })}
          <NativeSelect
            aria-label="Add a tag type"
            className="w-full sm:max-w-60"
            value=""
            onChange={(e) => e.target.value && openKind(e.target.value as TagKind)}
          >
            <option value="">Add a tag type…</option>
            {TAG_KINDS.filter((k) => !shownKinds.includes(k)).map((k) => (
              <option key={k} value={k}>
                {TAG_LABELS[k]}
              </option>
            ))}
          </NativeSelect>
        </div>
      </Section>

      <Section id="editor-advanced" title="Advanced">
        <div className="flex flex-col gap-5 pt-1">
          <div className="flex flex-col gap-2">
            <Label htmlFor="attrs">Extra attributes (JSON)</Label>
            <Textarea
              {...control("attrs")}
              className="font-mono"
              value={attrsText}
              onChange={(e) => setForm((prev) => ({ ...prev, attrsText: e.target.value }))}
            />
            {errors.attrs && <ErrorText id="attrs-error">{errors.attrs}</ErrorText>}
          </div>

          <label className="flex items-center gap-2.5 text-[14.5px] leading-snug">
            <input
              type="checkbox"
              className={checkboxClass}
              checked={archived}
              onChange={(e) => setForm((prev) => ({ ...prev, archived: e.target.checked }))}
            />
            Hide from lists and stats (archived)
          </label>
        </div>
      </Section>

      {formError && (
        <ErrorText role="alert" className="text-[13.5px] leading-snug">
          {formError}
        </ErrorText>
      )}
      <div data-sticky-save className="sticky-save-bar -mt-4 page-bleed-x flex justify-end gap-2">
        <Button type="submit" disabled={pending} className="max-sm:flex-1">
          {pending ? "Saving…" : row ? "Save" : "Create workout"}
        </Button>
      </div>
    </form>
  );
}
