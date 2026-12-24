---
paths:
  - "supabase/**"
  - "lib/supabase/**"
  - "lib/database.types.ts"
---

# Supabase database

The project runs Supabase CLI 3.x with the pg-delta diff engine (`experimental.pgdelta.enabled: true` in
`supabase/config.jsonc`). Under pg-delta, `supabase db diff` ignores `supabase/schemas/`; migrations come from
`supabase db schema declarative sync`.

## Changing the schema

1. Edit `supabase/schemas/*.sql`. Never change the database through Studio, the SQL editor or psql: the sync
   compares schema files with migration history and can't see live changes.
2. Generate: `pnpm exec supabase db schema declarative sync --name <what_changed> --no-apply`. It writes
   `supabase/migrations/<UTC timestamp>_<what_changed>.sql`. Add `--fail-on-destructive` when nothing should be
   dropped. Read the generated SQL before going on (drops, grants, `security definer`).
3. Apply locally: `pnpm exec supabase migration up`.
4. `pnpm db:types`, then `pnpm typecheck`.
5. `pnpm test:db`.

- Committed migrations are history and may already be applied in production: never edit, rename or delete
  them. To undo, change the schema files and generate a new migration that rolls forward.
- A migration you generated in this session and haven't committed can be deleted and regenerated.
- Data changes (insert, update, delete, backfills) are invisible to the sync. Hand-write them in a migration
  created with `pnpm exec supabase migration new <name>`. Local sample data belongs in `supabase/seed.sql`.
- Append new columns at the end of a table.
- The numeric prefixes in `schemas/` group files for reading; pg-delta orders statements by their dependencies.

## Conventions in this schema

- Functions: `set search_path = ''` and fully qualified names (`public.workouts`, `auth.uid()`). SECURITY
  INVOKER unless there's a reason for DEFINER, and then a comment says why.
- RLS policies, grants and revokes live in `90_policies.sql`. Policies use `(select auth.uid())` and
  `(select public.is_admin())`. Catalog: read for everyone, signed out included, write for admins. Personal
  data: owner only, admins included; `anon` gets no rows. Service-only RPCs (sync, crons) revoke execute from
  `public, anon, authenticated`; admin RPCs from `public, anon, service_role`; RPCs that write a user's own data from
  `public, anon`; the read RPCs that visitors use are granted to `anon`.
- Nothing is granted by default, here (`auto_expose_new_tables: false`) or on new cloud projects: every new table,
  sequence or RPC needs explicit grants in `90_policies.sql` and a pgTAP test in `supabase/tests/` (update `plan(n)`).
  Never `grant ... on all tables`: it would let users change `profiles.role`.
- Workouts that leave the source are marked missing and stay listed. Only an admin hides or deletes them (`/admin`),
  and one with history can't be deleted. Admin edits live in `overrides` and must
  survive a sync.

## Safety

- Local stack only. Ask before anything with `--remote`, `supabase link` or `supabase db push`; deploys are the
  user's call.
- `supabase db reset` wipes the local database, including test users created in Studio: ask first.
- Stop only this project's stack (`pnpm exec supabase stop`); never `--all`, never `--no-backup` without asking.
