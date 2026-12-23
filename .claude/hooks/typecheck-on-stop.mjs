#!/usr/bin/env node
// Stop: typechecks each checkout where this session edited TypeScript, as listed in format-lint.mjs's marker. Errors
// block the stop once; if the next stop still fails, only warn the user, so an unrelated error can't trap the turn.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { binFor, clip, emit, projectDir, projectTrees, readHookInput, typecheckMarker } from "./lib.mjs";

const input = readHookInput();
if (!input) process.exit(0);

const marker = typecheckMarker(input.session_id);
if (!existsSync(marker)) process.exit(0);
const done = () => rmSync(marker, { force: true });

// Each line is `<checkout>\t<path in it>`, or only a path in CLAUDE_PROJECT_DIR (older format).
const home = projectDir();
const edits = new Map();
for (const line of new Set(readFileSync(marker, "utf8").split("\n").filter(Boolean))) {
  const tab = line.indexOf("\t");
  const root = tab >= 0 ? line.slice(0, tab) : home;
  if (!root) continue;
  edits.set(root, [...(edits.get(root) ?? []), tab >= 0 ? line.slice(tab + 1) : line]);
}

function where(root) {
  if (root === home) return "";
  const rel = home ? relative(home, root) : "";
  return rel && !rel.startsWith("..") ? rel : root;
}
const tag = (root) => (root === home ? "" : `[${where(root)}] `);

const shell = process.platform === "win32";
const deadline = Date.now() + 110_000;
const timeout = () => Math.max(5_000, deadline - Date.now());
const edited = [];
const errorLines = [];
const notes = [];

for (const [root, rels] of edits) {
  // A worktree may have been removed since the edit.
  if (!(root === home || projectTrees().includes(root)) || !existsSync(join(root, "tsconfig.json"))) continue;
  edited.push(...rels.map((rel) => `${tag(root)}${rel}`));
  const label = root === home ? "the project" : where(root);

  const tsc = binFor(root, "tsc");
  if (!tsc) {
    notes.push(`no TypeScript install found for ${label}, so its edits were not typechecked (run pnpm install there)`);
    continue;
  }

  // A fresh worktree has no next-env.d.ts or route types, and a new route has no PageProps entry, until typegen runs.
  const next = binFor(root, "next");
  if (next) spawnSync(next, ["typegen"], { cwd: root, encoding: "utf8", timeout: timeout(), shell });

  const res = spawnSync(tsc, ["--noEmit", "-p", "tsconfig.json", "--pretty", "false"], {
    cwd: root,
    encoding: "utf8",
    timeout: timeout(),
    shell,
  });
  if (res.status === 0) continue;

  const out = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  const lines = out.split("\n").filter((l) => /error TS\d+/.test(l));
  if (res.error || lines.length === 0) {
    // tsc itself failed (timeout, crash): tell the user, never trap Claude.
    notes.push(`could not run tsc for ${label}: ${res.error?.message ?? clip(out.trim(), 500)}`);
    continue;
  }
  errorLines.push(...lines.map((l) => `${tag(root)}${l}`));
}

const note = notes.length > 0 ? `Typecheck hook: ${notes.join("; ")}.` : null;

if (errorLines.length === 0) {
  done();
  if (note) emit({ systemMessage: note });
  process.exit(0);
}

const shown = errorLines.slice(0, 30).join("\n");
const more = errorLines.length > 30 ? `\n… and ${errorLines.length - 30} more` : "";

if (input.stop_hook_active) {
  done();
  emit({
    systemMessage: [
      `pnpm typecheck still reports ${errorLines.length} error(s); the Stop hook is not blocking again.`,
      note,
    ]
      .filter(Boolean)
      .join(" "),
  });
  process.exit(0);
}

emit({
  decision: "block",
  reason: clip(
    `pnpm typecheck reports ${errorLines.length} error(s) after this session's TypeScript edits ` +
      `(${edited.slice(0, 10).join(", ")}${edited.length > 10 ? ", …" : ""}). ` +
      `Fix them, or say why they are unrelated to your change:\n${shown}${more}`,
  ),
  ...(note ? { systemMessage: note } : {}),
});
process.exit(0);
