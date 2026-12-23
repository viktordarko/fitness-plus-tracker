/** Turns a SeaTable content.json into normalized workouts, programs, people and tags. Pure: no I/O. */

import {
  COLUMN_MAP,
  DEFAULT_PROGRAM_MODALITY,
  DEFAULT_TAG_ALIASES,
  DELETED_OPTIONS,
  isIgnoredColumn,
  NON_PERSON_VALUES,
  PROGRAM_COLUMN_MAP,
  PROGRAM_MODALITY,
  SKIPPED_WEEKLY_TABLES,
  TABLE_COLUMN_MAP,
  WEEKLY_TABLES,
  type ColumnTarget,
  type ModalityConfig,
} from "./config";
import { targetFields } from "./guard";
import {
  appleIdFromLink,
  cleanText,
  firstImage,
  longText,
  looksLikeUrl,
  normalizeUrl,
  parseDate,
  parseDumbbell,
  parseDurationMinutes,
  parseEpisode,
  slugify,
} from "./normalize";
import type { SeaTableColumn, SeaTableContent, SeaTableRow, SeaTableTable } from "./seatable-types";
import type {
  AttrValue,
  DetailSection,
  ParseResult,
  ParseWarning,
  ParsedProgram,
  ParsedWorkout,
  PersonRef,
  SourceKey,
  TagKind,
  TagLabel,
  TagSlugs,
  WorkoutFields,
} from "./types";

export interface AliasRow {
  kind: TagKind;
  source_value: string;
  slug: string;
  label: string;
}

export interface TagResolver {
  resolve(kind: TagKind, value: string): { slug: string; label: string } | null;
}

/** Rows from the tag_aliases table win over the built-in aliases. */
export function createTagResolver(dbAliases: AliasRow[] = []): TagResolver {
  const fromDb = new Map(
    dbAliases.map((a) => [`${a.kind}|${a.source_value.trim().toLowerCase()}`, { slug: a.slug, label: a.label }]),
  );
  const map = new Map<string, { slug: string; label: string }>();
  for (const a of DEFAULT_TAG_ALIASES) {
    // Merging the canonical tag away leaves an alias under its slug; the built-in spellings follow it.
    const merged = fromDb.get(`${a.kind}|${a.canonical}`);
    map.set(`${a.kind}|${a.value.trim().toLowerCase()}`, merged ?? { slug: a.canonical, label: a.label });
  }
  for (const [key, tag] of fromDb) map.set(key, tag);
  return {
    resolve(kind, value) {
      const trimmed = value.trim();
      if (!trimmed) return null;
      const hit = map.get(`${kind}|${trimmed.toLowerCase()}`);
      if (hit) return hit;
      const slug = slugify(trimmed);
      // A merged tag's alias under its old slug catches every spelling of the old value.
      const bySlug = slug ? map.get(`${kind}|${slug}`) : undefined;
      if (bySlug) return bySlug;
      return slug ? { slug, label: trimmed } : null;
    },
  };
}

interface ResolvedColumn {
  column: SeaTableColumn;
  target: ColumnTarget;
  options: Map<string, string>;
}

class Collector {
  readonly warnings: ParseWarning[] = [];
  readonly tags = new Map<string, TagLabel>();
  readonly people = new Map<string, PersonRef>();
  private readonly warnedColumns = new Set<string>();

  warn(w: ParseWarning) {
    this.warnings.push(w);
  }

  warnColumnOnce(table: string, column: string, message: string) {
    const key = `${table}|${column}`;
    if (this.warnedColumns.has(key)) return;
    this.warnedColumns.add(key);
    this.warn({ code: "unknown_column", table, column, message });
  }

  addTag(kind: TagKind, slug: string, label: string) {
    const key = `${kind}|${slug}`;
    if (!this.tags.has(key)) this.tags.set(key, { kind, slug, label });
  }

  addPerson(person: PersonRef) {
    const existing = this.people.get(person.slug);
    // Someone who leads video workouts stays a trainer.
    const rank = { trainer: 3, coach: 2, guest: 1 } as const;
    if (!existing || rank[person.role] > rank[existing.role]) this.people.set(person.slug, person);
  }
}

function resolveColumns(
  table: SeaTableTable,
  overrides: Record<string, ColumnTarget> | undefined,
  collector: Collector,
): ResolvedColumn[] {
  const resolved: ResolvedColumn[] = [];
  for (const column of table.columns) {
    if (isIgnoredColumn(column)) continue;
    let target = overrides?.[column.name] ?? COLUMN_MAP[column.name];
    if (!target) {
      const key = slugify(column.name).replace(/-/g, "_");
      collector.warnColumnOnce(
        table.name,
        column.name,
        `Unmapped column "${column.name}" (${column.type}) stored as attrs.${key}`,
      );
      target = {
        to: "attr",
        key,
        as: column.type === "number" ? "number" : column.type === "checkbox" ? "boolean" : "text",
      };
    }
    const options = new Map<string, string>();
    for (const option of column.data?.options ?? []) options.set(option.id, option.name);
    resolved.push({ column, target, options });
  }
  return resolved;
}

/** Select cells hold option ids: replaces them with option names and drops ids of deleted options. */
function cellValue(row: SeaTableRow, col: ResolvedColumn, ctx: RowContext): unknown {
  const value = row[col.column.key];
  if (value === undefined || value === null || value === "") return null;
  if (col.column.type === "single-select") {
    return typeof value === "string" ? optionName(value, row, col, ctx) : null;
  }
  if (col.column.type === "multiple-select") {
    if (!Array.isArray(value)) return null;
    return value
      .filter((v): v is string => typeof v === "string")
      .map((v) => optionName(v, row, col, ctx))
      .filter((v) => v !== null);
  }
  return value;
}

function optionName(id: string, row: SeaTableRow, col: ResolvedColumn, ctx: RowContext): string | null {
  const name = col.options.get(id);
  if (name !== undefined) return name;
  if (DELETED_OPTIONS.has(`${ctx.table.name}|${col.column.name}|${id}`)) return null;
  ctx.collector.warn({
    code: "invalid_value",
    table: ctx.table.name,
    column: col.column.name,
    rowId: row._id,
    message: `Ignored option id "${id}": the column no longer has that option`,
  });
  return null;
}

function asStringList(value: unknown): string[] {
  if (Array.isArray(value))
    return value
      .filter((v): v is string => typeof v === "string")
      .map((v) => v.trim())
      .filter(Boolean);
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
}

function emptyFields(modality: ModalityConfig, releaseKind: "weekly" | "program"): WorkoutFields {
  return {
    modality_slug: modality.slug,
    person_slug: null,
    release_kind: releaseKind,
    release_date: null,
    episode: null,
    title: modality.titleName,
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
}

function addTagValue(
  tags: Map<TagKind, Set<string>>,
  collector: Collector,
  resolver: TagResolver,
  kind: TagKind,
  raw: string,
  table: string,
  rowId: string,
  column: string,
) {
  if (looksLikeUrl(raw)) {
    collector.warn({ code: "invalid_value", table, column, rowId, message: `Ignored URL-like ${kind} value "${raw}"` });
    return;
  }
  const hit = resolver.resolve(kind, raw);
  if (!hit) return;
  collector.addTag(kind, hit.slug, hit.label);
  if (!tags.has(kind)) tags.set(kind, new Set());
  tags.get(kind)!.add(hit.slug);
}

function toAttr(value: unknown, as: "number" | "boolean" | "text" | "minutes" | undefined): AttrValue {
  switch (as) {
    case "boolean":
      return value === true;
    case "number":
      return typeof value === "number"
        ? value
        : typeof value === "string" && value.trim() !== "" && !Number.isNaN(Number(value))
          ? Number(value)
          : null;
    case "minutes":
      return parseDurationMinutes(value);
    default: {
      if (Array.isArray(value)) return asStringList(value).join(", ") || null;
      if (typeof value === "number" || typeof value === "boolean") return value;
      return longText(value);
    }
  }
}

/** Mirrors the limits on workouts in supabase/schemas/20_catalog.sql that a source cell can break. */
const LIMITS = {
  dumbbells: [0, 2],
  duration: [1, 240],
  episode: [0, 2_147_483_647],
  titleLength: 200,
} as const;

interface RowContext {
  table: SeaTableTable;
  modality: ModalityConfig;
  releaseKind: "weekly" | "program";
  base: "weekly" | "programs";
  columns: ResolvedColumn[];
  resolver: TagResolver;
  collector: Collector;
  titleSuffix?: string;
}

interface RowResult {
  workout: ParsedWorkout;
  weekTheme: string | null;
}

function parseRow(row: SeaTableRow, ctx: RowContext): RowResult {
  const { table, modality, columns, resolver, collector } = ctx;
  const fields = emptyFields(modality, ctx.releaseKind);
  const tags = new Map<TagKind, Set<string>>();
  const details: DetailSection[] = [];
  const raw: Record<string, unknown> = {};
  let person: PersonRef | null = null;
  let weekTheme: string | null = null;
  let dumbbellMax: number | null = null;

  const inRange = (value: number | null, [min, max]: readonly [number, number], column: string, what: string) => {
    if (value === null || (value >= min && value <= max)) return value;
    const message = `Ignored ${what} ${value}: it must be between ${min} and ${max}`;
    collector.warn({ code: "invalid_value", table: table.name, column, rowId: row._id, message });
    return null;
  };

  for (const col of columns) {
    const value = cellValue(row, col, ctx);
    if (value === null || (Array.isArray(value) && value.length === 0)) continue;
    raw[col.column.name] = value;
    const t = col.target;
    switch (t.to) {
      case "release_date":
        fields.release_date = parseDate(value);
        break;
      case "duration_min":
        fields.duration_min = inRange(parseDurationMinutes(value), LIMITS.duration, col.column.name, "duration");
        break;
      case "episode":
        fields.episode = inRange(parseEpisode(value), LIMITS.episode, col.column.name, "episode number");
        break;
      case "music_genre":
        fields.music_genre = cleanText(asStringList(value)[0] ?? null);
        break;
      case "description":
        fields.description = longText(value);
        break;
      case "link": {
        const url = normalizeUrl(value);
        fields.link_url = url;
        fields.apple_id = appleIdFromLink(url);
        break;
      }
      case "playlist_url":
        fields.playlist_url = normalizeUrl(value);
        break;
      case "artwork_url":
        fields.artwork_url = firstImage(value);
        break;
      case "source_notes":
        fields.source_notes = longText(value);
        break;
      case "prenatal":
        fields.prenatal = value === true;
        break;
      case "person": {
        const name = asStringList(value)[0];
        if (name && !NON_PERSON_VALUES.has(name)) {
          const slug = slugify(name);
          if (slug) {
            person = { slug, name, role: t.role };
            collector.addPerson(person);
          }
        } else if (name) {
          fields.attrs.special_host = name;
        }
        break;
      }
      case "dumbbells":
        for (const item of asStringList(value)) {
          const parsed = parseDumbbell(item);
          if (!parsed) continue;
          const count = inRange(parsed.count, LIMITS.dumbbells, col.column.name, "dumbbell count");
          if (count !== null) dumbbellMax = Math.max(dumbbellMax ?? 0, count);
          addTagValue(tags, collector, resolver, "weight", parsed.label, table.name, row._id, col.column.name);
        }
        break;
      case "format":
        if (col.column.type === "single-select" || col.column.type === "multiple-select") {
          for (const item of asStringList(value))
            addTagValue(tags, collector, resolver, "format", item, table.name, row._id, col.column.name);
        } else {
          fields.format_summary = longText(value);
        }
        break;
      case "tag":
        for (const item of asStringList(value)) {
          addTagValue(
            tags,
            collector,
            resolver,
            t.kind,
            `${t.prefix ?? ""}${item}`,
            table.name,
            row._id,
            col.column.name,
          );
        }
        break;
      case "detail": {
        const body = Array.isArray(value) ? asStringList(value).join(", ") : longText(value);
        if (body) details.push({ label: t.label, body });
        break;
      }
      case "attr":
        fields.attrs[t.key] = toAttr(value, t.as);
        break;
      case "week_theme":
        weekTheme = cleanText(asStringList(value)[0] ?? null);
        break;
    }
  }

  fields.person_slug = person?.slug ?? null;
  fields.dumbbell_count = dumbbellMax;
  fields.detail_sections = details;
  const tagObject: TagSlugs = {};
  for (const [kind, set] of [...tags.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    tagObject[kind] = [...set].sort();
  }
  fields.tags = tagObject;
  fields.title = buildTitle(modality, fields, person) + (ctx.titleSuffix ?? "");
  // Code points, like char_length in Postgres.
  const titleChars = Array.from(fields.title);
  if (titleChars.length > LIMITS.titleLength) {
    fields.title = titleChars.slice(0, LIMITS.titleLength).join("").trimEnd();
    collector.warn({
      code: "invalid_value",
      table: table.name,
      rowId: row._id,
      message: `Shortened the title to ${LIMITS.titleLength} characters: "${fields.title}"`,
    });
  }

  const key: SourceKey = { base: ctx.base, table: table._id, rowId: row._id };
  return {
    workout: {
      key,
      tableName: table.name,
      fields,
      person,
      sourceCtime: typeof row._ctime === "string" ? row._ctime : null,
      sourceMtime: typeof row._mtime === "string" ? row._mtime : null,
      raw,
    },
    weekTheme,
  };
}

function buildTitle(modality: ModalityConfig, fields: WorkoutFields, person: PersonRef | null): string {
  if (modality.slug === "time-to-run") {
    const location = typeof fields.attrs.location === "string" ? fields.attrs.location : null;
    if (location) return `Time to Run: ${location}`;
    if (typeof fields.attrs.special_host === "string") return `Time to Run: ${fields.attrs.special_host}`;
  }
  return person ? `${modality.titleName} with ${person.name}` : modality.titleName;
}

/** Drops rows that repeat an id: a batch can't write the same workout twice. */
function uniqueRows(table: SeaTableTable, collector: Collector): SeaTableRow[] {
  const seen = new Set<string>();
  return table.rows.filter((row) => {
    if (!seen.has(row._id)) {
      seen.add(row._id);
      return true;
    }
    collector.warn({
      code: "invalid_value",
      table: table.name,
      rowId: row._id,
      message: "Skipped a row whose id was already used by an earlier row",
    });
    return false;
  });
}

const filledBy = (columns: ResolvedColumn[]) => [
  ...new Set(columns.flatMap((c) => targetFields(c.target, c.column.type))),
];

export function parseWeeklyBase(content: SeaTableContent, resolver: TagResolver = createTagResolver()): ParseResult {
  const collector = new Collector();
  const workouts: ParsedWorkout[] = [];
  const tables: ParseResult["tables"] = [];

  for (const table of content.tables) {
    if (SKIPPED_WEEKLY_TABLES.has(table.name)) {
      // Only episodes would make it a workout table.
      const episode = table.name === "Gym Strength" && table.columns.find((c) => c.name === "Ep");
      const episodes = episode ? table.rows.filter((r) => parseEpisode(r[episode.key]) !== null).length : 0;
      if (episodes > 0) {
        collector.warn({
          code: "skipped_table_has_rows",
          table: table.name,
          message: `"${table.name}" now lists ${episodes} episodes but is not imported yet`,
        });
      }
      continue;
    }
    const modality = WEEKLY_TABLES[table.name];
    if (!modality) {
      collector.warn({
        code: "unknown_table",
        table: table.name,
        message: `Table "${table.name}" (${table.rows.length} rows) is not mapped to a modality`,
      });
      continue;
    }
    const columns = resolveColumns(table, TABLE_COLUMN_MAP[table.name], collector);
    const ctx: RowContext = { table, modality, releaseKind: "weekly", base: "weekly", columns, resolver, collector };
    let parsed = 0;
    for (const row of uniqueRows(table, collector)) {
      const { workout } = parseRow(row, ctx);
      const f = workout.fields;
      if (!f.release_date) {
        collector.warn({
          code: "skipped_row",
          table: table.name,
          rowId: row._id,
          message: "Row has no valid release date",
        });
        continue;
      }
      if (f.episode === null && f.person_slug === null && f.attrs.special_host === undefined) {
        collector.warn({
          code: "skipped_row",
          table: table.name,
          rowId: row._id,
          message: `Placeholder row for ${f.release_date} (no trainer or episode yet)`,
        });
        continue;
      }
      workouts.push(workout);
      parsed += 1;
    }
    tables.push({ id: table._id, name: table.name, rows: table.rows.length, parsed, fields: filledBy(columns) });
  }

  warnDuplicateNaturalKeys(workouts, collector);

  return {
    base: "weekly",
    workouts,
    programs: [],
    tables,
    tags: [...collector.tags.values()],
    people: [...collector.people.values()],
    warnings: collector.warnings,
  };
}

export function parseProgramsBase(content: SeaTableContent, resolver: TagResolver = createTagResolver()): ParseResult {
  const collector = new Collector();
  const workouts: ParsedWorkout[] = [];
  const programs: ParsedProgram[] = [];
  const tables: ParseResult["tables"] = [];

  for (const table of content.tables) {
    // Check the column, not the rows: a program without rows is a real one whose episodes aren't listed yet.
    if (!table.columns.some((c) => c.name === "Ep")) {
      collector.warn({
        code: "unknown_table",
        table: table.name,
        message: `Table "${table.name}" (${table.rows.length} rows) has no "Ep" column, so it is not imported as a program`,
      });
      continue;
    }
    const modalitySlug = PROGRAM_MODALITY[table.name] ?? DEFAULT_PROGRAM_MODALITY;
    const modality = Object.values(WEEKLY_TABLES).find((m) => m.slug === modalitySlug);
    if (!modality) {
      collector.warn({
        code: "unknown_table",
        table: table.name,
        message: `Program modality "${modalitySlug}" is not configured`,
      });
      continue;
    }
    const columns = resolveColumns(table, PROGRAM_COLUMN_MAP, collector);
    const ctx: RowContext = {
      table,
      modality,
      releaseKind: "program",
      base: "programs",
      columns,
      resolver,
      collector,
      titleSuffix: ` • ${table.name}`,
    };
    const rows = uniqueRows(table, collector)
      .map((row) => parseRow(row, ctx))
      .filter(({ workout }) => {
        if (workout.fields.episode === null) {
          collector.warn({
            code: "skipped_row",
            table: table.name,
            rowId: workout.key.rowId,
            message: "Program row has no episode number",
          });
          return false;
        }
        return true;
      })
      .sort((a, b) => (a.workout.fields.episode ?? 0) - (b.workout.fields.episode ?? 0));

    const weekOf = new Map<string, number>();
    for (const r of rows) {
      if (r.weekTheme && !weekOf.has(r.weekTheme)) weekOf.set(r.weekTheme, weekOf.size + 1);
    }

    const program: ParsedProgram = {
      sourceTable: table._id,
      name: table.name,
      slug: slugify(table.name),
      modalitySlug,
      episodes: rows.map((r, index) => ({
        key: r.workout.key,
        position: index + 1,
        week: r.weekTheme ? (weekOf.get(r.weekTheme) ?? null) : null,
        weekTheme: r.weekTheme,
      })),
    };
    for (const r of rows) workouts.push(r.workout);
    programs.push(program);
    tables.push({
      id: table._id,
      name: table.name,
      rows: table.rows.length,
      parsed: rows.length,
      fields: filledBy(columns),
    });
  }

  return {
    base: "programs",
    workouts,
    programs,
    tables,
    tags: [...collector.tags.values()],
    people: [...collector.people.values()],
    warnings: collector.warnings,
  };
}

function warnDuplicateNaturalKeys(workouts: ParsedWorkout[], collector: Collector) {
  const seen = new Map<string, ParsedWorkout>();
  for (const w of workouts) {
    const key = naturalKey(w.fields);
    if (!key) continue;
    const first = seen.get(key);
    if (first) {
      collector.warn({
        code: "duplicate_natural_key",
        table: w.tableName,
        rowId: w.key.rowId,
        message: `Same modality, trainer, episode and date as row ${first.key.rowId}`,
      });
    } else {
      seen.set(key, w);
    }
  }
}

/** For rows re-created under a new id. Program keys end in an integer, weekly keys in a date, so they never collide. */
export function naturalKey(
  f: Pick<WorkoutFields, "modality_slug" | "person_slug" | "episode" | "release_date" | "release_kind">,
  source?: { base: string; table: string } | null,
): string | null {
  if (f.episode === null) return null;
  if (f.release_kind === "program") {
    return source ? ["program", source.base, source.table, f.episode].join("|") : null;
  }
  if (f.release_kind !== "weekly" || !f.release_date) return null;
  return [f.modality_slug, f.person_slug ?? "-", f.episode, f.release_date].join("|");
}

export function sourceKeyString(key: { base: string; table: string; rowId: string }): string {
  return `${key.base}|${key.table}|${key.rowId}`;
}
