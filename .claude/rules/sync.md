---
paths:
  - "lib/sync/**"
  - "scripts/seatable-sync.ts"
  - "app/api/cron/**"
  - "app/api/admin/sync/**"
  - "app/**/admin/sync/**"
  - "tests/fixtures/**"
---

# Catalog sync and the data source

The catalog comes from two community-maintained SeaTable bases (Weekly Workouts, Fitness+ Programs). One
person keeps them up to date by hand. Treat their server and their work with care.

- Network: download at most once per working session (`pnpm sync --download` saves both exports to
  `.data/seatable/`), then use `--files` for every preview, apply and fixture run. Never loop or retry
  downloads in a test, script or hook. Production syncs at most weekly: the cron runs Wednesdays 12:00 UTC.
- Never commit, upload or print raw exports. `.data/` stays gitignored; fixtures come from
  `pnpm sync --make-fixtures` (trimmed and scrubbed).
- Keep the credit to the maintainer in `README.md` and `app/about/page.tsx` whenever either changes.
- Everything source-specific (table and column names, base tokens) lives in `lib/sync/config.ts`; parsing,
  normalizing and planning stay pure and unit-tested.
- The guard stops a run for review when the source looks broken. The cron never forces; only an admin
  (`/admin/sync`) or `pnpm sync --apply --force` does.
- Workouts that vanish from the source are marked missing and stay listed until an admin decides. Admin edits are overrides and must
  survive every sync.
- `pnpm sync` without `--env` targets the project in `.env.local`. Ask before `--apply` against anything but
  the local stack.
