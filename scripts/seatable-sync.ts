/**
 * Catalog sync from the command line.
 *
 *   pnpm sync --download              save both exports to .data/seatable/ (gitignored)
 *   pnpm sync --make-fixtures         write scrubbed test fixtures from the saved exports
 *   pnpm sync --preview [--files]     print what a sync would do
 *   pnpm sync --apply [--files] [--force] [--allow-remote]
 *
 * --files reads the saved exports instead of downloading. Shell variables win over .env.local, and --env <file> wins
 * over the shell. --allow-remote is required to apply to a project that isn't on this machine.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs, parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { isIgnoredColumn, SEATABLE_SOURCES, SKIPPED_WEEKLY_TABLES, type SourceBase } from "../lib/sync/config";
import { runSync, SyncLockedError } from "../lib/sync/run";
import type { SeaTableColumn, SeaTableContent, SeaTableRow, SeaTableTable } from "../lib/sync/seatable-types";
import { FileSourceFetcher, HttpSourceFetcher, readDtable } from "../lib/sync/source";
import { isLocalUrl, resolveSyncTarget } from "../lib/sync/target";

const ROOT = resolve(import.meta.dirname, "..");
const DATA_DIR = join(ROOT, ".data", "seatable");
const FIXTURE_DIR = join(ROOT, "tests", "fixtures", "seatable");
const BASES = Object.keys(SEATABLE_SOURCES) as SourceBase[];
const MAX_WARNINGS = 25;
const exportPath = (base: SourceBase) => join(DATA_DIR, `${base}.dtable`);

const { values } = parseArgs({
  options: {
    download: { type: "boolean", default: false },
    "make-fixtures": { type: "boolean", default: false },
    preview: { type: "boolean", default: false },
    apply: { type: "boolean", default: false },
    files: { type: "boolean", default: false },
    force: { type: "boolean", default: false },
    "allow-remote": { type: "boolean", default: false },
    env: { type: "string" },
  },
});

async function main() {
  if (values.download) await download();
  if (values["make-fixtures"]) await makeFixtures();
  if (values.preview || values.apply) await sync(values.apply ? "apply" : "preview");
  if (!values.download && !values["make-fixtures"] && !values.preview && !values.apply) {
    console.log("Nothing to do. Use --download, --make-fixtures, --preview or --apply.");
  }
}

async function download() {
  await mkdir(DATA_DIR, { recursive: true });
  const fetcher = new HttpSourceFetcher();
  for (const base of BASES) {
    const { bytes } = await fetcher.fetchBase(base);
    readDtable(bytes); // fail early on a broken export
    await writeFile(exportPath(base), bytes);
    console.log(`Saved ${base}: ${(bytes.byteLength / 1024 / 1024).toFixed(1)} MB -> ${exportPath(base)}`);
  }
}

/** Keeps all tables and columns but few rows, with placeholders for prose: the repo must not republish the dataset. */
async function makeFixtures() {
  await mkdir(FIXTURE_DIR, { recursive: true });
  for (const base of BASES) {
    const content = readDtable(new Uint8Array(await readFile(exportPath(base))));
    const trimmed: SeaTableContent = {
      format_version: content.format_version,
      tables: content.tables.map((table) =>
        slimTable(base === "programs" ? trimTable(table, 4, 2) : trimTable(table, 6, 3), base),
      ),
    };
    const file = join(FIXTURE_DIR, `${base}.json`);
    await writeFile(file, `${JSON.stringify(trimmed, null, 1)}\n`);
    const rows = trimmed.tables.reduce((n, t) => n + t.rows.length, 0);
    console.log(`Wrote ${file} (${trimmed.tables.length} tables, ${rows} rows)`);
  }
}

const PROSE_COLUMNS = /^(Description|FAQ|Answer|Tip)$/i;

function trimTable(table: SeaTableTable, headCount: number, tailCount: number): SeaTableTable {
  // The newest rows include next week's placeholders; `odd` rows have unusual dumbbell values.
  const head = table.rows.slice(0, headCount);
  const tail = table.rows.slice(-tailCount);
  const dumbbellColumns = table.columns.filter((c) => /dumbbell/i.test(c.name));
  const optionName = (c: SeaTableColumn, id: unknown) => c.data?.options?.find((o) => o.id === id)?.name ?? "";
  const odd = table.rows
    .filter((r) => dumbbellColumns.some((c) => [r[c.key]].flat().some((id) => /^\dh$|"/.test(optionName(c, id)))))
    .slice(0, 2);
  const picked = [...new Map([...head, ...odd, ...tail].map((r) => [r._id, r])).values()];
  const longTextKeys = new Set(table.columns.filter((c) => c.type === "long-text").map((c) => c.key));
  const proseKeys = new Map(
    table.columns.filter((c) => c.type === "text" && PROSE_COLUMNS.test(c.name)).map((c) => [c.key, c.name]),
  );
  const rows = picked.map((row, index) => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) {
      if (longTextKeys.has(key) && value && typeof value === "object") {
        const text = `Placeholder text ${index + 1} for ${table.name}.\n\nSecond paragraph.`;
        out[key] = { text, preview: text.slice(0, 40) };
      } else if (proseKeys.has(key) && typeof value === "string" && value) {
        out[key] = `Placeholder ${proseKeys.get(key)!.toLowerCase()} ${index + 1} for ${table.name}.`;
      } else {
        out[key] = value;
      }
    }
    return out as SeaTableRow;
  });
  return { _id: table._id, name: table.name, columns: table.columns, rows };
}

/** Drops what the parser doesn't read, such as creator ids, column descriptions and permissions. */
function slimTable(table: SeaTableTable, base: SourceBase): SeaTableTable {
  const rows = base === "weekly" && SKIPPED_WEEKLY_TABLES.has(table.name) ? [] : table.rows;
  const read = table.columns.filter((c) => !isIgnoredColumn(c));
  const columns = table.columns.map((c): SeaTableColumn => {
    const out: SeaTableColumn = { key: c.key, name: c.name, type: c.type };
    if (c.data?.options && read.includes(c) && rows.length) {
      const used = new Set(rows.flatMap((r) => [r[c.key]].flat()));
      out.data = { options: c.data.options.filter((o) => used.has(o.id)).map(({ id, name }) => ({ id, name })) };
    }
    return out;
  });
  const slimRows = rows.map((row) => {
    const out: SeaTableRow = { _id: row._id, _ctime: row._ctime, _mtime: row._mtime };
    for (const c of read) if (row[c.key] != null && row[c.key] !== "") out[c.key] = row[c.key];
    return out;
  });
  return { _id: table._id, name: table.name, columns, rows: slimRows };
}

async function sync(mode: "preview" | "apply") {
  const fileName = values.env ?? ".env.local";
  const envFile = resolve(ROOT, fileName);
  if (!existsSync(envFile)) throw new Error(`Env file not found: ${fileName}`);
  const { url, key } = resolveSyncTarget({
    shell: process.env,
    file: parseEnv(await readFile(envFile, "utf8")),
    fileName,
    fileWins: values.env !== undefined,
  });
  const host = new URL(url).host;
  if (mode === "apply" && !isLocalUrl(url) && !values["allow-remote"]) {
    throw new Error(`Refusing to write to ${host}, which is not on this machine. Add --allow-remote if you mean it.`);
  }
  const db = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  let fetcher;
  if (values.files) {
    const missing = BASES.filter((b) => !existsSync(exportPath(b)));
    if (missing.length) throw new Error(`Missing saved exports for ${missing.join(", ")}. Run with --download first.`);
    fetcher = new FileSourceFetcher(Object.fromEntries(BASES.map((b) => [b, exportPath(b)])));
  } else {
    fetcher = new HttpSourceFetcher();
  }

  console.log(
    `${mode === "apply" ? "Applying" : "Previewing"} sync against ${host}${values.force ? " (forced)" : ""}...`,
  );
  const started = Date.now();
  const result = await runSync(db, fetcher, { trigger: "cli", mode, force: values.force });
  console.log(`Run #${result.runId}: ${result.status} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  console.table(result.counts);
  if (result.guard.tripped) console.log(`Guard tripped:\n  - ${result.guard.reasons.join("\n  - ")}`);
  console.log(`Warnings: ${result.warnings.total}`, result.warnings.byCode);
  for (const w of result.warnings.items.slice(0, MAX_WARNINGS)) {
    console.log(
      `  [${w.code}] ${w.table}${w.column ? ` / ${w.column}` : ""}${w.rowId ? ` #${w.rowId}` : ""}: ${w.message}`,
    );
  }
  if (result.warnings.total > MAX_WARNINGS) console.log(`  … and ${result.warnings.total - MAX_WARNINGS} more`);
  if (result.diffSample.overrideConflicts.length) {
    console.log("Overridden fields whose source value changed:", result.diffSample.overrideConflicts.slice(0, 10));
  }
  if (result.error) {
    console.error(`Error: ${result.error}`);
    process.exitCode = 1;
  }
  if (result.status === "needs_review") process.exitCode = 2;
}

main().catch((error) => {
  if (error instanceof SyncLockedError) console.error(error.message);
  else console.error(error);
  process.exitCode = 1;
});
