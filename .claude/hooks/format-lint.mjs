#!/usr/bin/env node
// PostToolUse on Edit|Write: lints and formats the edited file and reports the problems left. The edit already
// happened, so `decision: "block"` only sends feedback. Also records TypeScript edits for typecheck-on-stop.mjs.

import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { basename, dirname, extname } from "node:path";
import { binFor, clip, emit, locate, readHookInput, typecheckMarker } from "./lib.mjs";

const LINT_EXT = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"]);
const FORMAT_EXT = new Set([
  ...LINT_EXT,
  ".json",
  ".jsonc",
  ".json5",
  ".css",
  ".md",
  ".yml",
  ".yaml",
  ".toml",
  ".html",
]);
const TYPE_EXT = new Set([".ts", ".tsx", ".mts", ".cts"]);
const SKIP = [
  /^node_modules\//,
  /^\.next\//,
  /^coverage\//,
  /^supabase\/\.temp\//,
  /^lib\/database\.types\.ts$/,
  /(^|\/)pnpm-lock\.yaml$/,
];

const input = readHookInput();
const file = input?.tool_input?.file_path;
if (typeof file !== "string" || !file) process.exit(0);

const hit = locate(file);
if (!hit || !existsSync(hit.abs) || SKIP.some((re) => re.test(hit.rel))) process.exit(0);

const { root, rel } = hit;
const ext = extname(rel).toLowerCase();
const run = (bin, args) =>
  spawnSync(bin, args, { cwd: root, encoding: "utf8", timeout: 20_000, shell: process.platform === "win32" });

if (TYPE_EXT.has(ext) || basename(rel) === "tsconfig.json") {
  try {
    const marker = typecheckMarker(input.session_id);
    mkdirSync(dirname(marker), { recursive: true });
    appendFileSync(marker, `${root}\t${rel}\n`);
  } catch {
    // Never fail the edit over the marker.
  }
}

const problems = [];
let errors = 0;
let warnings = 0;

// --fix applies safe fixes only, so it never removes an import Claude is about to use.
const oxlint = LINT_EXT.has(ext) ? binFor(root, "oxlint") : null;
if (oxlint) {
  const res = run(oxlint, ["--fix", "--format=agent", "--no-error-on-unmatched-pattern", rel]);
  const lines = `${res.stdout ?? ""}`.split("\n").filter((l) => /: (error|warning)\b/.test(l));
  errors += lines.filter((l) => /: error\b/.test(l)).length;
  warnings += lines.filter((l) => /: warning\b/.test(l)).length;
  problems.push(...lines);
  if (res.error || (res.status !== 0 && res.status !== 1) || (res.status === 1 && lines.length === 0)) {
    const detail = res.error?.message ?? `${res.stderr ?? ""}${res.stdout ?? ""}`.trim();
    problems.push(`oxlint could not lint ${rel}: ${detail || `exit ${res.status}`}`);
    errors += 1;
  }
}

// Format last, so lint fixes get formatted too.
const oxfmt = FORMAT_EXT.has(ext) ? binFor(root, "oxfmt") : null;
if (oxfmt) {
  const res = run(oxfmt, ["--no-error-on-unmatched-pattern", rel]);
  if (res.error || res.status !== 0) {
    const detail = res.error?.message ?? `${res.stderr ?? ""}${res.stdout ?? ""}`.trim();
    problems.push(`oxfmt could not format ${rel} (usually a syntax error):\n${detail}`);
    errors += 1;
  }
}

if (errors > 0) {
  emit({
    decision: "block",
    reason: clip(
      `oxlint/oxfmt found ${errors} error(s) and ${warnings} warning(s) in ${rel}. Fix them:\n${problems.join("\n")}`,
    ),
  });
} else if (warnings > 0) {
  emit({
    hookSpecificOutput: {
      hookEventName: "PostToolUse",
      additionalContext: clip(
        `oxlint reports ${warnings} warning(s) in ${rel}; fix those your change introduced:\n${problems.join("\n")}`,
      ),
    },
  });
}
process.exit(0);
