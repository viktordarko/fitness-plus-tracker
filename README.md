# Fitness+ Tracker

Work through the Apple Fitness+ catalog: tick off workouts, rate them, keep notes, and see which episodes and release weeks you're missing.

<p>
  <img src="docs/workouts.png" width="49%" alt="The workout list, newest release week first, with a done toggle on each row">
  <img src="docs/stats.png" width="49%" alt="Stats: totals, and completion bars per modality">
</p>

Anyone can look around. An account (by invitation) stores your log in the database and adds bulk changes:

|                            | Signed out           | Signed in                  |
| -------------------------- | -------------------- | -------------------------- |
| Catalog, search, programs  | Yes                  | Yes                        |
| Ticks, ratings, notes      | In this browser only | In Postgres, on any device |
| Stats                      | From this browser    | Yes, by tag too            |
| Hide modalities            | In this browser only | On any device              |
| Bulk check-off with undo   | No                   | Yes                        |
| Edit the catalog, run sync | No                   | Admins                     |

## How it works

- **Catalog sync.** A weekly job downloads two community-maintained SeaTable bases, plans the changes and applies them. A guard stops the run for review when the source looks broken: a missing table, a field gone blank, many workouts vanishing at once. A workout that leaves the source stays listed until an admin decides to keep, hide or delete it. Admin edits are stored as overrides, so they survive every sync.
- **Access.** Only the server talks to Supabase, and row level security decides what each role sees: visitors read the catalog, users their own log. pgTAP tests check the policies and grants.
- **Bulk check-off.** Mark a series at once ("Strength with Kyle, episodes 100–300") after a preview. Undo works back from the latest change and keeps workouts you changed since.
- **Free-tier friendly.** Signed-out reads are cached for an hour and crawlers are kept out of the catalog, so public traffic barely reaches the database.

Built with Next.js 16 (App Router, Cache Components, React Compiler), React 19, TypeScript, Tailwind CSS 4, shadcn/ui on Base UI, and Supabase (Postgres, email-code sign-in). Hosted on Vercel, tested with Vitest and pgTAP.

## Run it locally

You need Node.js 26, pnpm and Docker.

```bash
pnpm install
pnpm exec supabase start           # Postgres, Auth, Studio and a mail catcher in Docker
cp .env.example .env.local         # fill in from: pnpm exec supabase status -o env
pnpm sync --apply                  # load the catalog
pnpm dev                           # http://localhost:3000
```

To sign in, add a user in [Studio](http://127.0.0.1:55323) (Authentication, Add user), request a code at `/login` and read it in [Mailpit](http://127.0.0.1:55324). To make that user an admin, run this in Studio's SQL editor:

```sql
update public.profiles set role = 'admin' where id = '<user id>';
```

| Command         | What it does                                |
| --------------- | ------------------------------------------- |
| `pnpm check`    | Format check, lint, types and unit tests    |
| `pnpm test:db`  | Database tests, against the local stack     |
| `pnpm db:types` | Regenerates `lib/database.types.ts`         |
| `pnpm icons`    | Rebuilds the app icons from `assets/brand/` |
| `pnpm sync`     | Catalog sync, see below                     |

## Sync the catalog

```bash
pnpm sync --preview            # plan and print counts, write nothing to the catalog
pnpm sync --apply              # apply; --force applies even when the guard trips
pnpm sync --download           # save both exports to .data/seatable/ (gitignored)
pnpm sync --apply --files      # use the saved exports; also works with --preview
```

It writes to the project in `.env.local`. For another one, pass `--env <file>`; a project that isn't on this machine also needs `--allow-remote`. The exit code is 1 on an error and 2 when the run needs review.

In production a cron runs it on Wednesdays at 12:00 UTC, and admins can run it from `/admin/sync`.

## Deploy

The free tiers of Supabase and Vercel are enough.

1. **Database.** `pnpm exec supabase link`, then `pnpm exec supabase db push --remote`. Without `--remote` it targets the local stack. Don't run Supabase's `grant ... on all tables` snippet: it would let users change their own role.
2. **Email.** Set up custom SMTP in the Supabase dashboard (the built-in sender only reaches your own team), then paste `supabase/templates/magic_link.html` into the Magic Link template and set the OTP length to 6.
3. **Accounts.** Turn off new sign-ups, set the Site URL to the Vercel domain, and add users by hand with auto-confirm. Make the first admin with the SQL above.
4. **App.** Import the repo in Vercel and set the variables from `.env.example`. `vercel.json` adds two crons: the weekly sync, and a daily query that keeps the free database from being paused.
5. **Catalog.** Put the production URL and secret key in `.env.hosted` (gitignored), then run `pnpm sync --apply --env .env.hosted --allow-remote`. Signed-out pages show it within the hour.

Later releases: push new migrations before the code that needs them.

## Credits

The catalog comes from the community Fitness+ databases shared on Reddit, which their maintainer updates by hand every week. Thank you for that work. This app downloads them at most once a week (plus rare manual refreshes) and never republishes the exports.

- [Weekly Workouts](https://cloud.seatable.io/dtable/external-links/d08506897d274835bdab/)
- [Fitness+ Programs](https://cloud.seatable.io/dtable/external-links/94ac1051c96a470aacbd/)

An independent, non-commercial project, not affiliated with or endorsed by Apple. Apple, Apple Fitness+ and Apple Health are trademarks of Apple Inc.

## License

The code is under the [MIT License](LICENSE). It doesn't cover the catalog data, including the trimmed samples in `tests/fixtures/seatable/`, which belongs to its respective owners.
