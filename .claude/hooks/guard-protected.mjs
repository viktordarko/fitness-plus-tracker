#!/usr/bin/env node
// PreToolUse on Edit|Write: denies edits to local secrets, committed migrations and generated files.
// Exit 0 with no output means "no opinion": the normal permission flow decides.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { emit, locate, readHookInput, real } from "./lib.mjs";

const input = readHookInput();
const file = input?.tool_input?.file_path;
if (typeof file !== "string" || !file) process.exit(0);

function deny(reason) {
  emit({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason },
  });
  process.exit(0);
}

// Check the resolved name too: the path may be a symlink to a secret.
const name = basename(file.replaceAll("\\", "/"));
const isSecret = (n) => /^\.env(\..+)?$/i.test(n) && n.toLowerCase() !== ".env.example";
if (isSecret(name) || isSecret(basename(real(file)))) {
  deny(
    `${name} holds local secrets and is off-limits to Claude. Add new variables to .env.example and lib/env.ts, and ask the user to set the value in ${name}.`,
  );
}

const hit = locate(file);
if (!hit) process.exit(0);
const { root, rel } = hit;
// macOS volumes ignore case, and `rel` has the stored case only for files that exist.
const key = rel.toLowerCase();

if (key === "lib/database.types.ts") {
  deny(
    "lib/database.types.ts is generated. Change supabase/schemas/*.sql, generate and apply a migration, then run `pnpm db:types`.",
  );
}

if (/^tests\/fixtures\/seatable\/[^/]+\.json$/.test(key)) {
  deny(
    "The SeaTable fixtures are generated from the saved exports by `pnpm sync --make-fixtures`. Change the generator in scripts/seatable-sync.ts instead, or build a small inline table with the helpers in tests/unit/helpers.ts.",
  );
}

if (key === "pnpm-lock.yaml") {
  deny("pnpm-lock.yaml is written by pnpm. Use `pnpm add`, `pnpm remove` or `pnpm update` instead of editing it.");
}

if (/^supabase\/migrations\/[^/]+\.sql$/.test(key) && committed(root, rel)) {
  deny(
    `${rel} is committed migration history (it may already be applied locally or in production) and must not change. ` +
      "Edit supabase/schemas/*.sql and generate a new migration with " +
      "`pnpm exec supabase db schema declarative sync --name <change> --no-apply`; for data changes the diff can't see, " +
      "create one with `pnpm exec supabase migration new <name>`.",
  );
}

process.exit(0);

/** Whether the path is in HEAD, or just exists when git can't answer (no repo, no commits). */
function committed(cwd, path) {
  const res = spawnSync("git", ["ls-tree", "--name-only", "HEAD", "--", path], {
    cwd,
    encoding: "utf8",
    timeout: 5_000,
  });
  if (res.status === 0) return res.stdout.trim() === path;
  return existsSync(hit.abs);
}
