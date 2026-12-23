/** Mirrors the filter contract of `public.filter_workouts` in supabase/schemas/50_queries.sql: change both. */

import { z } from "zod";
import { isCalendarDate } from "@/lib/cursor";
import { TAG_KINDS } from "@/lib/sync/types";

const slug = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(80);
// Stricter than z.iso.date(): Postgres rejects year 0000, which would crash the list.
const date = z.string().refine(isCalendarDate);
// Postgres text can't hold a NUL character: ?q=a%00b would fail the query.
const withoutNul = (value: string) => !value.includes("\u0000");
const episode = z.coerce.number().int().min(0).max(100_000);

export const workoutFilterSchema = z.object({
  modality: slug.optional(),
  people: z.array(slug).max(50).optional(),
  durations: z.array(z.coerce.number().int().min(1).max(240)).max(20).optional(),
  music: z.array(z.string().min(1).max(80).refine(withoutNul)).max(30).optional(),
  tags: z.partialRecord(z.enum(TAG_KINDS), z.array(slug).max(50)).optional(),
  release_kind: z.enum(["weekly", "program", "all"]).optional(),
  released_from: date.optional(),
  released_to: date.optional(),
  ep_from: episode.optional(),
  ep_to: episode.optional(),
  exclude_eps: z.array(episode).max(500).optional(),
  exclude_ids: z.array(z.uuid()).max(500).optional(),
  status: z.enum(["done", "not_done"]).optional(),
  difficulty: z.enum(["easy", "medium", "hard"]).optional(),
  thumb: z.union([z.literal(-1), z.literal(1)]).optional(),
  program: slug.optional(),
  q: z.string().trim().max(200).refine(withoutNul).optional(),
});

export type WorkoutFilter = z.infer<typeof workoutFilterSchema>;

/** Without what only an account can answer: a visitor's log never reaches the database. */
export function catalogOnly(filter: WorkoutFilter): WorkoutFilter {
  const { status: _status, difficulty: _difficulty, thumb: _thumb, ...catalog } = filter;
  return catalog;
}

type SearchParams = Record<string, string | string[] | undefined>;

const list = (value: string | string[] | undefined) => [
  ...new Set((Array.isArray(value) ? value : value ? value.split(",") : []).map((v) => v.trim()).filter(Boolean)),
];

/** Lenient: invalid params are dropped instead of failing the page. */
export function filterFromSearchParams(params: SearchParams): WorkoutFilter {
  const first = (key: string) => {
    const v = params[key];
    // The form sends an empty "modality=" for "All", next to one carried from the URL.
    return (Array.isArray(v) ? v.find(Boolean) : v) || undefined;
  };
  const tags: Record<string, string[]> = {};
  for (const kind of TAG_KINDS) {
    const values = list(params[`tag.${kind}`]);
    if (values.length) tags[kind] = values;
  }
  const raw = {
    modality: first("modality"),
    people: list(params.people),
    durations: list(params.durations),
    music: list(params.music),
    tags,
    release_kind: first("release_kind"),
    released_from: first("released_from"),
    released_to: first("released_to"),
    ep_from: first("ep_from"),
    ep_to: first("ep_to"),
    exclude_eps: list(params.exclude_eps),
    status: first("status"),
    difficulty: first("difficulty"),
    thumb: first("thumb") === undefined ? undefined : Number(first("thumb")),
    program: first("program"),
    q: first("q"),
  };
  const out: Record<string, unknown> = {};
  const shape = workoutFilterSchema.shape;
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined || (Array.isArray(value) && value.length === 0)) continue;
    if (key === "tags" && Object.keys(value as object).length === 0) continue;
    const parsed = shape[key as keyof typeof shape].safeParse(value);
    if (parsed.success && parsed.data !== undefined && parsed.data !== "") out[key] = parsed.data;
  }
  return out;
}
