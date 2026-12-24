@AGENTS.md

# Fitness+ Tracker

Personal tracker for Apple Fitness+ workouts. Next.js 16.5 App Router with Cache Components, the React Compiler
and Partial Prefetching; React 19; Tailwind 4; shadcn/ui on Base UI; Supabase (Postgres + RLS, email OTP auth);
Vercel Hobby with two crons. Package manager: pnpm only.

## Commands

- Dev server: `pnpm dev` (port 3000; the preview config is "web" in `.claude/launch.json`)
- All checks (format, lint, types, unit tests; what "done" means): `pnpm check`
- Typecheck: `pnpm typecheck` (runs `next typegen` first) · Lint: `pnpm lint` (oxlint) · Format: `pnpm fmt` (oxfmt)
- Unit tests: `pnpm test`; one file: `pnpm exec vitest run tests/unit/parse.test.ts`
- Database tests (pgTAP, needs the local stack): `pnpm test:db`
- Local Supabase: `pnpm exec supabase start`, `pnpm exec supabase status -o env`
  (API 55321, DB 55322, Studio 55323, Mailpit 55324)
- Regenerate DB types after a schema change: `pnpm db:types`
- Catalog sync CLI: `pnpm sync --preview --files` (read the data source rules below first)
- App icons: edit `assets/brand/*.svg`, then `pnpm icons`; never edit its output by hand

Hooks run oxlint (safe fixes) and oxfmt on every file you edit, and `next typegen` + `tsc --noEmit` when a turn that
edited TypeScript stops. Don't run Prettier or ESLint, and don't hand-format.

## Where things are

- `app/(app)/` the app; `app/login`, `app/about`; `app/api/cron/*` Vercel crons (Bearer `CRON_SECRET`, checked by
  `lib/cron.ts`); `app/api/admin/sync` manual sync.
- `proxy.ts` is Next 16's middleware: it refreshes the session and sends signed-out visitors of member-only pages to
  `/login`. Every page, route handler and server action still checks auth itself (`requireViewer()`,
  `requireAdmin()`, `getViewer()` in `lib/auth.ts`).
- Signed-out visitors browse the catalog. Pages read through `catalogClient(viewer)`: the visitor client (anon role,
  cached for an hour) or the user's. What visitors tick, rate or write stays in localStorage (`lib/local-log.ts`), and
  `lib/local-stats.ts` adds it to the stats. A component gets `facts` (non-null) when it should save locally. Every page
  that visitors can open renders `<ViewerCheck />`. After a write to the catalog, clear `CATALOG_TAG`.
- The workout list grows as the reader scrolls: the page renders the first 50 rows, and `workout-list.tsx` appends the
  rest from `app/api/workouts` (one query per 50 rows). `lib/workout-lists.ts` keeps what was loaded, so Back returns to
  the same place. Every write in the browser that changes a listed row must tell it: `rememberDone()` for one tick,
  `forgetListsAfter(result)` for a bulk change or a catalog write.
- Modalities the reader hides (`profiles.hidden_modalities`, a cookie for visitors) stay out of the workout list and
  Stats, except the headline totals. Those pages build their filter with `withoutHidden()` (`lib/filters/hidden.ts`),
  which steps aside when the filter names a modality or a program. Programs and bulk changes ignore the choice.
- Supabase clients: `lib/supabase/server.ts` (per request, RLS applies), `catalog.ts` (above) and `admin.ts` (secret
  key, bypasses RLS: only the sync, crons and code that already verified an admin). The browser never talks to
  Supabase directly.
- Admin server actions start with `adminClient()` from `lib/admin/action.ts`: server actions are public endpoints.
- Client components call server actions through `attempt()` (`lib/attempt.ts`), outside `startTransition`: a dropped
  connection becomes a toast instead of the error screen, and navigation keeps working meanwhile.
- Env vars: through `lib/env.ts` (`publicEnv`, `serverEnv()`, `cronEnv()`). Only `proxy.ts` and
  `scripts/seatable-sync.ts` read `process.env` directly.
- Catalog sync: `lib/sync/*` (pure, unit-tested), CLI `scripts/seatable-sync.ts`, source mapping in
  `lib/sync/config.ts`.
- Database: `supabase/schemas/*.sql` is the source of truth; `supabase/migrations/` is generated history;
  `supabase/tests/` pgTAP. `lib/filters/workout-filter.ts` mirrors the filter contract in
  `supabase/schemas/50_queries.sql`: change both together.

## Conventions that aren't obvious from the code

- Next.js 16.5 differs from your training data: look up APIs in `node_modules/next/dist/docs/` (search its
  `llms.txt`) before using them; build and dev errors link to `node_modules/next/dist/docs/messages/`.
- Cache Components is on: request-time data (`cookies()`, `headers()`, `searchParams`, `createClient()` from
  `lib/supabase/server.ts`) must render inside a `<Suspense>` boundary, or the route fails to prerender. Call
  `await io()` (from `next/cache`) before `new Date()` or `Math.random()` in a Server Component. Server actions call
  `refresh()` from `next/cache` after a write.
- The React Compiler is on: don't add `useMemo`, `useCallback` or `memo` for performance.
- Never edit a committed migration, `lib/database.types.ts`, `pnpm-lock.yaml`, `.env*` (except `.env.example`)
  or the generated `tests/fixtures/seatable/*.json` (hooks deny it). Schema changes go through `supabase/schemas/`
  and a generated migration (see `.claude/rules/supabase.md`).
- Every change to RLS, grants or an RPC gets a pgTAP test in `supabase/tests/`.
- Styling: colours, radii and fonts exist only as tokens in `app/globals.css`; in `cn(...)` put the `text-*`
  size before any `leading-*`, or `cn` drops the line-height.
- Comments: only what the code can't say (a constraint, a quirk, a contract), in a line or two.
- Leave a blank line between a file's header comment and its first import, or oxfmt moves the comment with it.

## Data source etiquette

The catalog comes from community-maintained SeaTable bases that one person updates by hand every week.

- Keep the credit to the maintainer in `README.md` and on `/about`.
- Never republish or commit raw exports: `.data/` is gitignored; test fixtures are trimmed and scrubbed by
  `pnpm sync --make-fixtures`.
- Sync at most once a week (the cron runs Wednesdays 12:00 UTC) plus rare manual refreshes. During
  development use the saved exports (`--files`); don't download again to debug.

## Local environment and safety

- Use local test accounts only: users created in local Studio, codes read from Mailpit. Never use production
  keys, the production database or anything with `--remote` unless the user asks.
- Docker: touch only this project's stack (project_id `fitness-plus-tracker`, ports 5532x) through
  `pnpm exec supabase start|stop`. Never stop, remove or prune other containers, and never `supabase stop --all`.
- `.env.local` is unreadable to you by design; new variables go in `.env.example` and `lib/env.ts`.

## Before you say a change is done

Run `pnpm check`; also `pnpm test:db` when `supabase/` changed, and `pnpm build` when a module's imports moved between
server and client (only the build catches a client hook in a Server Component); for UI changes, load the page in the preview
and look at it. Report the commands you ran and their results.
