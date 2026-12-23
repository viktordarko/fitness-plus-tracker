---
name: refresh-fixtures
description: Download the SeaTable exports once and regenerate the scrubbed test fixtures in tests/fixtures/seatable. Run by hand when the source's table structure changed.
disable-model-invocation: true
allowed-tools: Bash(pnpm test) Bash(git diff *)
---

The catalog's source is maintained by one person by hand. This skill makes at most one download. Every
`pnpm sync` command asks the user first (an `ask` rule in `.claude/settings.json`); that is intended.

1. If `.data/seatable/weekly.dtable` and `.data/seatable/programs.dtable` exist and are less than 7 days old
   (`ls -l .data/seatable`), skip the download and say so. Otherwise run `pnpm sync --download` once. If it
   fails, stop and report; don't retry.
2. Run `pnpm sync --make-fixtures`.
3. Run `git diff --stat tests/fixtures/seatable` and summarize what changed (tables, columns, row counts).
   The fixtures must contain placeholder prose only (every description, FAQ answer and tip the generator writes
   starts with `Placeholder`): spot-check a few and stop if real text appears.
4. Run `pnpm sync --preview --files` and `pnpm test`. Report the counts and any failing test.
5. Don't commit. Leave the diff for the user to review.
