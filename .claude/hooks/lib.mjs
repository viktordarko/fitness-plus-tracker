// Shared helpers for this project's Claude Code hooks. No dependencies, no network.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export function readHookInput() {
  try {
    return JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Canonical absolute path: symlinks resolved and, through the native realpath, the stored letter case (macOS volumes
 * ignore case). Also works for a path that doesn't exist yet.
 */
export function real(path) {
  const missing = [];
  for (let dir = resolve(path); ;) {
    try {
      return join(realpathSync.native(dir), ...missing);
    } catch {
      const parent = dirname(dir);
      if (parent === dir) return resolve(path);
      missing.unshift(basename(dir));
      dir = parent;
    }
  }
}

/** Both paths must be canonical (see `real`). */
export function within(dir, path) {
  const rel = relative(dir, path);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Nearest folder at or above `dir` with a `.git` entry (a file in a worktree). */
function gitTop(dir) {
  for (let d = dir; ; d = dirname(d)) {
    if (existsSync(join(d, ".git"))) return d;
    if (dirname(d) === d) return null;
  }
}

let project;
/** Git top level of CLAUDE_PROJECT_DIR, which stays put while the hook input's `cwd` follows every `cd`. */
export function projectDir() {
  if (project === undefined) {
    const dir = process.env.CLAUDE_PROJECT_DIR ? real(process.env.CLAUDE_PROJECT_DIR) : null;
    project = dir ? (gitTop(dir) ?? dir) : null;
  }
  return project;
}

let trees;
/** This project's checkouts. Git runs only in projectDir(), so a planted .git elsewhere can't add a folder to them. */
export function projectTrees() {
  if (trees) return trees;
  const dir = projectDir();
  trees = dir ? [dir] : [];
  if (!dir) return trees;
  const res = spawnSync("git", ["worktree", "list", "--porcelain", "-z"], {
    cwd: dir,
    encoding: "utf8",
    timeout: 5_000,
  });
  if (res.status === 0) {
    for (const field of res.stdout.split("\0")) {
      if (!field.startsWith("worktree ")) continue;
      const tree = real(field.slice("worktree ".length));
      if (!trees.includes(tree)) trees.push(tree);
    }
  }
  return trees;
}

/** The checkout that holds `file`, worked out from the file and not from Claude's cwd. Null outside this project. */
export function locate(file) {
  const home = projectDir();
  if (!home) return null;
  const abs = real(file);
  const top = gitTop(dirname(abs));
  const root = top && (top === home || projectTrees().includes(top)) ? top : within(home, abs) ? home : null;
  if (!root || root === abs) return null;
  return { root, rel: relative(root, abs).split(sep).join("/"), abs };
}

/** Looks in `root`, then in its parents inside this project: a nested worktree uses the main checkout's install. */
export function binFor(root, name) {
  const file = process.platform === "win32" ? `${name}.cmd` : name;
  for (let dir = root; ;) {
    const bin = join(dir, "node_modules", ".bin", file);
    if (existsSync(bin)) return bin;
    const parent = dirname(dir);
    if (parent === dir || !projectTrees().some((tree) => within(tree, parent))) return null;
    dir = parent;
  }
}

/** Lists the session's TypeScript edits: written by format-lint.mjs, read by typecheck-on-stop.mjs. */
export function typecheckMarker(sessionId) {
  const safe = String(sessionId ?? "unknown").replace(/[^A-Za-z0-9_-]/g, "_");
  return join(tmpdir(), "claude-hooks", `${safe}.typecheck`);
}

/** Claude Code caps hook output at 10,000 characters. */
export function clip(text, max = 4000) {
  return text.length <= max ? text : `${text.slice(0, max)}\n… (${text.length - max} more characters cut)`;
}

export function emit(output) {
  process.stdout.write(`${JSON.stringify(output)}\n`);
}
