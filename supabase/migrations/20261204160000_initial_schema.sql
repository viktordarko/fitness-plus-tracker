-- Initial schema: concatenation of supabase/schemas/*.sql in file order (source of truth).

-- >>> supabase/schemas/00_extensions_types.sql
-- Extensions and enum types shared by every other schema file.
-- Files in supabase/schemas/ are applied in name order; `supabase db diff` turns them into migrations.

create extension if not exists pg_trgm with schema extensions;

create type public.app_role as enum ('user', 'admin');

-- Where a catalog row came from. Admin edits never change this; they live in `overrides`.
create type public.catalog_source as enum ('seatable', 'manual', 'apple');

-- Weekly library releases vs. episodes that only exist inside a program.
create type public.release_kind as enum ('weekly', 'program');

create type public.modality_kind as enum ('video', 'audio', 'meditation');

create type public.person_role as enum ('trainer', 'guest', 'coach');

create type public.person_status as enum ('active', 'departed');

-- Controlled vocabularies. Several SeaTable columns with different names map onto one kind
-- (e.g. "Types of Moves", "Moves", "Types of Poses", "Strikes" -> move).
create type public.tag_kind as enum (
  'theme',
  'equipment',
  'weight',
  'body_focus',
  'muscle_group',
  'move',
  'notable_pose',
  'format',
  'component',
  'style',
  'meditation_theme',
  'cooldown_theme',
  'run_type',
  'location',
  'keyword',
  'substitute'
);

create type public.sync_status as enum ('running', 'previewed', 'succeeded', 'needs_review', 'failed');

create type public.difficulty as enum ('easy', 'medium', 'hard');

create type public.comment_status as enum ('pending', 'published', 'hidden');

create type public.bulk_op as enum ('mark_done', 'mark_undone');

-- >>> supabase/schemas/10_profiles.sql
-- One profile per auth user. Role changes only through the service role (scripts/make-admin.ts).

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 1 and 80),
  role public.app_role not null default 'user',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

-- Creates the profile row when Supabase Auth creates a user.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(split_part(coalesce(new.email, ''), '@', 1), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Used inside RLS policies. SECURITY DEFINER so it can read profiles without recursing through RLS.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.role = 'admin' from public.profiles p where p.id = (select auth.uid())),
    false
  );
$$;

-- >>> supabase/schemas/20_catalog.sql
-- Catalog: one unified workouts table (the source keeps one table per modality and per program),
-- people and modalities as entities, and a controlled tag vocabulary with aliases.

create table public.modalities (
  id smallint generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null unique,
  kind public.modality_kind not null default 'video',
  -- HKWorkoutActivityType name, used later to match Apple Health exports.
  healthkit_activity_type text,
  has_trainer boolean not null default true,
  sort smallint not null default 0,
  seatable_table text unique
);

create table public.people (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  display_name text not null,
  full_name text,
  role public.person_role not null default 'trainer',
  status public.person_status not null default 'active',
  apple_contributor_id text unique,
  bio text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger people_set_updated_at
before update on public.people
for each row execute function public.set_updated_at();

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  kind public.tag_kind not null,
  -- Matching key for incoming source values; stays stable when the label is renamed.
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text not null,
  sort smallint not null default 0,
  created_at timestamptz not null default now(),
  constraint tags_kind_slug_key unique (kind, slug)
);

-- Maps a raw source value (lowercased, trimmed) onto a canonical tag. Fixes typos and synonyms
-- at import time, and records tag merges done in the admin so they survive the next sync.
create table public.tag_aliases (
  kind public.tag_kind not null,
  source_value text not null check (source_value = lower(btrim(source_value)) and source_value <> ''),
  tag_id uuid not null references public.tags (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (kind, source_value)
);

create index tag_aliases_tag_id_idx on public.tag_aliases (tag_id);

create table public.workouts (
  id uuid primary key default gen_random_uuid(),
  source public.catalog_source not null,
  -- Sync identity: which SeaTable base/table/row this came from. Null for manual rows.
  source_base text check (source_base in ('weekly', 'programs')),
  source_table text,
  source_row_id text,
  -- fitness.apple.com workout id == HealthKit HKAppleFitnessPlusCatalogIdentifier.
  apple_id text unique check (apple_id ~ '^[0-9]+$'),
  modality_id smallint not null references public.modalities (id),
  person_id uuid references public.people (id) on delete set null,
  release_kind public.release_kind not null default 'weekly',
  release_date date,
  release_week date generated always as ((date_trunc('week', release_date::timestamp))::date) stored,
  episode integer check (episode is null or episode >= 0),
  title text not null check (char_length(title) between 1 and 200),
  duration_min smallint check (duration_min is null or duration_min between 1 and 240),
  exact_duration_ms integer check (exact_duration_ms is null or exact_duration_ms > 0),
  music_genre text,
  description text,
  format_summary text,
  -- Long-form details from the source's per-modality columns: [{ "label": text, "body": text }].
  detail_sections jsonb not null default '[]' check (jsonb_typeof(detail_sections) = 'array'),
  dumbbell_count smallint check (dumbbell_count is null or dumbbell_count between 0 and 2),
  prenatal boolean not null default false,
  playlist_url text,
  link_url text,
  artwork_url text,
  -- Errata and remarks the source keeps in its Notes column.
  source_notes text,
  -- Remaining modality-specific scalar fields (hills, podcast_available, location, season, ...).
  attrs jsonb not null default '{}' check (jsonb_typeof(attrs) = 'object'),
  -- Raw source row with column names resolved, for debugging and re-mapping.
  source_raw jsonb,
  -- Normalized values the source wants (see lib/sync). Effective columns = synced merged with overrides.
  synced jsonb not null default '{}' check (jsonb_typeof(synced) = 'object'),
  synced_hash text,
  -- Admin edits, keyed by field name. A key present with null means "deliberately cleared".
  overrides jsonb not null default '{}' check (jsonb_typeof(overrides) = 'object'),
  source_ctime timestamptz,
  source_mtime timestamptz,
  -- Set when a sync no longer sees the source row. Never hard-deleted: user history references it.
  source_missing_at timestamptz,
  archived boolean not null default false,
  search_text text not null default '',
  search_tsv tsvector generated always as (to_tsvector('english'::regconfig, search_text)) stored,
  last_sync_run_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workouts_source_key unique (source_base, source_table, source_row_id),
  constraint workouts_source_fields check (
    (source = 'seatable' and source_base is not null and source_table is not null and source_row_id is not null)
    or (source <> 'seatable')
  ),
  constraint workouts_weekly_has_date check (release_kind <> 'weekly' or release_date is not null)
);

create trigger workouts_set_updated_at
before update on public.workouts
for each row execute function public.set_updated_at();

-- Natural key (checked, not enforced: the source has a few genuine duplicates, surfaced in /admin/data-issues).
create index workouts_natural_key_idx on public.workouts (modality_id, person_id, episode, release_date);
create index workouts_release_idx on public.workouts (release_date desc, id);
create index workouts_release_week_idx on public.workouts (release_week);
create index workouts_person_idx on public.workouts (person_id);
create index workouts_search_tsv_idx on public.workouts using gin (search_tsv);
create index workouts_title_trgm_idx on public.workouts using gin (title extensions.gin_trgm_ops);
create index workouts_visible_idx on public.workouts (modality_id, release_kind) where not archived and source_missing_at is null;

create table public.workout_tags (
  workout_id uuid not null references public.workouts (id) on delete cascade,
  tag_id uuid not null references public.tags (id) on delete cascade,
  primary key (workout_id, tag_id)
);

create index workout_tags_tag_idx on public.workout_tags (tag_id, workout_id);

create table public.programs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  source public.catalog_source not null,
  source_base text check (source_base = 'programs'),
  source_table text unique,
  apple_id text unique check (apple_id ~ '^[0-9]+$'),
  modality_id smallint references public.modalities (id),
  description text,
  artwork_url text,
  synced jsonb not null default '{}' check (jsonb_typeof(synced) = 'object'),
  overrides jsonb not null default '{}' check (jsonb_typeof(overrides) = 'object'),
  source_missing_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger programs_set_updated_at
before update on public.programs
for each row execute function public.set_updated_at();

create table public.program_episodes (
  program_id uuid not null references public.programs (id) on delete cascade,
  workout_id uuid not null references public.workouts (id) on delete restrict,
  position smallint not null check (position >= 1),
  week smallint check (week is null or week >= 1),
  week_theme text,
  primary key (program_id, workout_id),
  constraint program_episodes_position_key unique (program_id, position) deferrable initially deferred
);

create index program_episodes_workout_idx on public.program_episodes (workout_id);

-- >>> supabase/schemas/30_sync.sql
-- Audit log of catalog syncs. The partial unique index doubles as a global lock: only one run at a time.

create table public.sync_runs (
  id bigint generated always as identity primary key,
  trigger text not null check (trigger in ('manual', 'cron', 'cli')),
  mode text not null check (mode in ('preview', 'apply')),
  status public.sync_status not null default 'running',
  forced boolean not null default false,
  started_by uuid references auth.users (id) on delete set null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  source_info jsonb,
  counts jsonb,
  diff_sample jsonb,
  warnings jsonb,
  error text
);

create unique index sync_runs_single_running_idx on public.sync_runs ((true)) where status = 'running';
create index sync_runs_started_idx on public.sync_runs (started_at desc);

alter table public.workouts
  add constraint workouts_last_sync_run_fkey
  foreign key (last_sync_run_id) references public.sync_runs (id) on delete set null;

-- Applies one batch of planned workout rows in a single transaction (called by lib/sync with the service role).
-- Each row carries the full effective column set plus `expected_overrides`: the update is skipped when an admin
-- changed the row's overrides after the plan was made, so a concurrent admin edit is never overwritten.
create or replace function public.sync_apply_workouts(p_run_id bigint, p_rows jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_requested int := jsonb_array_length(p_rows);
begin
  with x as (
    select *
    from jsonb_to_recordset(p_rows) as r(
      id uuid,
      source public.catalog_source,
      source_base text,
      source_table text,
      source_row_id text,
      apple_id text,
      modality_id smallint,
      person_id uuid,
      release_kind public.release_kind,
      release_date date,
      episode integer,
      title text,
      duration_min smallint,
      exact_duration_ms integer,
      music_genre text,
      description text,
      format_summary text,
      detail_sections jsonb,
      dumbbell_count smallint,
      prenatal boolean,
      playlist_url text,
      link_url text,
      artwork_url text,
      source_notes text,
      attrs jsonb,
      source_raw jsonb,
      synced jsonb,
      synced_hash text,
      expected_overrides jsonb,
      source_ctime timestamptz,
      source_mtime timestamptz,
      search_text text,
      tag_ids jsonb
    )
  ),
  up as (
    insert into public.workouts as w (
      id, source, source_base, source_table, source_row_id, apple_id, modality_id, person_id,
      release_kind, release_date, episode, title, duration_min, exact_duration_ms, music_genre,
      description, format_summary, detail_sections, dumbbell_count, prenatal, playlist_url, link_url,
      artwork_url, source_notes, attrs, source_raw, synced, synced_hash, overrides, source_ctime,
      source_mtime, source_missing_at, search_text, last_sync_run_id
    )
    select
      x.id, x.source, x.source_base, x.source_table, x.source_row_id, x.apple_id, x.modality_id, x.person_id,
      x.release_kind, x.release_date, x.episode, x.title, x.duration_min, x.exact_duration_ms, x.music_genre,
      x.description, x.format_summary, coalesce(x.detail_sections, '[]'), x.dumbbell_count, coalesce(x.prenatal, false),
      x.playlist_url, x.link_url, x.artwork_url, x.source_notes, coalesce(x.attrs, '{}'), x.source_raw,
      coalesce(x.synced, '{}'), x.synced_hash, coalesce(x.expected_overrides, '{}'), x.source_ctime,
      x.source_mtime, null, coalesce(x.search_text, ''), p_run_id
    from x
    on conflict (id) do update set
      source = excluded.source,
      source_base = excluded.source_base,
      source_table = excluded.source_table,
      source_row_id = excluded.source_row_id,
      apple_id = excluded.apple_id,
      modality_id = excluded.modality_id,
      person_id = excluded.person_id,
      release_kind = excluded.release_kind,
      release_date = excluded.release_date,
      episode = excluded.episode,
      title = excluded.title,
      duration_min = excluded.duration_min,
      exact_duration_ms = excluded.exact_duration_ms,
      music_genre = excluded.music_genre,
      description = excluded.description,
      format_summary = excluded.format_summary,
      detail_sections = excluded.detail_sections,
      dumbbell_count = excluded.dumbbell_count,
      prenatal = excluded.prenatal,
      playlist_url = excluded.playlist_url,
      link_url = excluded.link_url,
      artwork_url = excluded.artwork_url,
      source_notes = excluded.source_notes,
      attrs = excluded.attrs,
      source_raw = excluded.source_raw,
      synced = excluded.synced,
      synced_hash = excluded.synced_hash,
      source_ctime = excluded.source_ctime,
      source_mtime = excluded.source_mtime,
      source_missing_at = null,
      search_text = excluded.search_text,
      last_sync_run_id = excluded.last_sync_run_id
    -- `excluded.overrides` carries expected_overrides; sync never writes overrides itself.
    where w.overrides = excluded.overrides
    returning w.id
  )
  select coalesce(array_agg(up.id), '{}') into v_ids from up;

  delete from public.workout_tags wt where wt.workout_id = any (v_ids);

  insert into public.workout_tags (workout_id, tag_id)
  select distinct r.id, t.tag_id::uuid
  from jsonb_to_recordset(p_rows) as r(id uuid, tag_ids jsonb)
  cross join lateral jsonb_array_elements_text(coalesce(r.tag_ids, '[]')) as t(tag_id)
  where r.id = any (v_ids);

  return jsonb_build_object(
    'requested', v_requested,
    'written', coalesce(array_length(v_ids, 1), 0),
    'skipped_override_changed', v_requested - coalesce(array_length(v_ids, 1), 0)
  );
end;
$$;

-- Keeps the database awake on the free tier (called daily by /api/cron/keepalive) and checks connectivity.
create or replace function public.ping()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'at', now(), 'workouts', (select count(*) from public.workouts));
$$;

-- >>> supabase/schemas/40_tracking.sql
-- Per-user data: completion, ratings, private notes, public comments (moderated), bulk actions for undo.

create table public.user_workouts (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  workout_id uuid not null references public.workouts (id) on delete restrict,
  is_done boolean not null default false,
  done_on date,
  difficulty public.difficulty,
  thumb smallint check (thumb in (-1, 1)),
  -- The bulk action that last set is_done/done_on; cleared by single toggles. Drives safe undo.
  last_bulk_action_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, workout_id),
  constraint user_workouts_done_on_requires_done check (done_on is null or is_done)
);

create index user_workouts_user_done_idx on public.user_workouts (user_id, is_done, workout_id);

create trigger user_workouts_set_updated_at
before update on public.user_workouts
for each row execute function public.set_updated_at();

create table public.workout_notes (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  workout_id uuid not null references public.workouts (id) on delete restrict,
  body text not null check (char_length(body) <= 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, workout_id)
);

create trigger workout_notes_set_updated_at
before update on public.workout_notes
for each row execute function public.set_updated_at();

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null references public.workouts (id) on delete restrict,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  status public.comment_status not null default 'pending',
  moderated_by uuid references public.profiles (id) on delete set null,
  moderated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index comments_workout_idx on public.comments (workout_id, status, created_at);
create index comments_user_idx on public.comments (user_id);

create trigger comments_set_updated_at
before update on public.comments
for each row execute function public.set_updated_at();

-- Non-admins can only create pending comments, and editing a comment sends it back to moderation.
create or replace function public.comments_enforce_moderation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.moderated_by := null;
    new.moderated_at := null;
  elsif new.body is distinct from old.body then
    new.status := 'pending';
    new.moderated_by := null;
    new.moderated_at := null;
  else
    new.status := old.status;
    new.moderated_by := old.moderated_by;
    new.moderated_at := old.moderated_at;
  end if;
  return new;
end;
$$;

create trigger comments_enforce_moderation
before insert or update on public.comments
for each row execute function public.comments_enforce_moderation();

create table public.bulk_actions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- Generated by the client when the bulk sheet opens: a resubmit returns the same action.
  client_key uuid not null,
  op public.bulk_op not null,
  criteria jsonb not null,
  done_on date,
  affected integer not null default 0,
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  constraint bulk_actions_client_key unique (user_id, client_key)
);

create index bulk_actions_user_idx on public.bulk_actions (user_id, id desc);

create table public.bulk_action_items (
  bulk_action_id bigint not null references public.bulk_actions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  workout_id uuid not null references public.workouts (id) on delete restrict,
  prev_existed boolean not null,
  prev_is_done boolean not null,
  prev_done_on date,
  primary key (bulk_action_id, workout_id)
);

create index bulk_action_items_user_idx on public.bulk_action_items (user_id);

alter table public.user_workouts
  add constraint user_workouts_last_bulk_action_fkey
  foreign key (last_bulk_action_id) references public.bulk_actions (id) on delete set null;

-- >>> supabase/schemas/50_queries.sql
-- Read functions shared by the list, bulk check-off and stats. All are SECURITY INVOKER, so RLS applies.
--
-- Filter contract (mirrored by lib/filters/workout-filter.ts):
--   modality text, people text[], durations int[], music text[], tags {kind: slug[]},
--   release_kind 'weekly'|'program'|'all' (default 'weekly'), released_from/released_to date,
--   ep_from/ep_to int, exclude_eps int[], exclude_ids uuid[], status 'done'|'not_done',
--   difficulty text, thumb -1|1, program text, q text

create or replace function public.filter_workouts(p jsonb default '{}')
returns setof public.workouts
language sql
stable
set search_path = ''
as $$
  select w.*
  from public.workouts w
  join public.modalities m on m.id = w.modality_id
  left join public.people pe on pe.id = w.person_id
  left join public.user_workouts uw on uw.workout_id = w.id and uw.user_id = (select auth.uid())
  where not w.archived
    and w.source_missing_at is null
    and (coalesce(p ->> 'release_kind', 'weekly') = 'all' or w.release_kind::text = coalesce(p ->> 'release_kind', 'weekly'))
    and (p ->> 'modality' is null or m.slug = p ->> 'modality')
    and (
      jsonb_typeof(p -> 'people') is distinct from 'array' or jsonb_array_length(p -> 'people') = 0
      or pe.slug in (select jsonb_array_elements_text(p -> 'people'))
    )
    and (
      jsonb_typeof(p -> 'durations') is distinct from 'array' or jsonb_array_length(p -> 'durations') = 0
      or w.duration_min in (select (jsonb_array_elements_text(p -> 'durations'))::smallint)
    )
    and (
      jsonb_typeof(p -> 'music') is distinct from 'array' or jsonb_array_length(p -> 'music') = 0
      or w.music_genre in (select jsonb_array_elements_text(p -> 'music'))
    )
    and (p ->> 'released_from' is null or w.release_date >= (p ->> 'released_from')::date)
    and (p ->> 'released_to' is null or w.release_date <= (p ->> 'released_to')::date)
    and (p ->> 'ep_from' is null or w.episode >= (p ->> 'ep_from')::integer)
    and (p ->> 'ep_to' is null or w.episode <= (p ->> 'ep_to')::integer)
    and (
      jsonb_typeof(p -> 'exclude_eps') is distinct from 'array' or w.episode is null
      or w.episode not in (select (jsonb_array_elements_text(p -> 'exclude_eps'))::integer)
    )
    and (
      jsonb_typeof(p -> 'exclude_ids') is distinct from 'array'
      or w.id not in (select (jsonb_array_elements_text(p -> 'exclude_ids'))::uuid)
    )
    and (
      p ->> 'status' is null
      or (p ->> 'status' = 'done' and coalesce(uw.is_done, false))
      or (p ->> 'status' = 'not_done' and not coalesce(uw.is_done, false))
    )
    and (p ->> 'difficulty' is null or uw.difficulty::text = p ->> 'difficulty')
    and (p ->> 'thumb' is null or uw.thumb = (p ->> 'thumb')::smallint)
    and (
      p ->> 'program' is null
      or exists (
        select 1
        from public.program_episodes pep
        join public.programs pr on pr.id = pep.program_id
        where pep.workout_id = w.id and pr.slug = p ->> 'program'
      )
    )
    and (
      jsonb_typeof(p -> 'tags') is distinct from 'object'
      or not exists (
        select 1
        from jsonb_each(p -> 'tags') as f(kind, slugs)
        where jsonb_typeof(f.slugs) = 'array'
          and jsonb_array_length(f.slugs) > 0
          and not exists (
            select 1
            from public.workout_tags wt
            join public.tags t on t.id = wt.tag_id
            where wt.workout_id = w.id
              and t.kind::text = f.kind
              and t.slug in (select jsonb_array_elements_text(f.slugs))
          )
      )
    )
    and (
      nullif(btrim(p ->> 'q'), '') is null
      or w.search_tsv @@ websearch_to_tsquery('english'::regconfig, p ->> 'q')
      or w.title ilike '%' || replace(replace(replace(btrim(p ->> 'q'), '\', '\\'), '%', '\%'), '_', '\_') || '%'
    );
$$;

-- One page of list rows (keyset pagination on release date, then id), with the caller's own state.
create or replace function public.search_workouts(
  p jsonb default '{}',
  p_after_date date default null,
  p_after_id uuid default null,
  p_limit integer default 50
)
returns table (
  id uuid,
  title text,
  modality_slug text,
  modality_name text,
  person_slug text,
  person_name text,
  release_kind public.release_kind,
  release_date date,
  episode integer,
  duration_min smallint,
  music_genre text,
  artwork_url text,
  apple_id text,
  is_done boolean,
  done_on date,
  difficulty public.difficulty,
  thumb smallint,
  has_note boolean
)
language sql
stable
set search_path = ''
as $$
  select
    f.id,
    f.title,
    m.slug,
    m.name,
    pe.slug,
    pe.display_name,
    f.release_kind,
    f.release_date,
    f.episode,
    f.duration_min,
    f.music_genre,
    f.artwork_url,
    f.apple_id,
    coalesce(uw.is_done, false),
    uw.done_on,
    uw.difficulty,
    uw.thumb,
    exists (
      select 1 from public.workout_notes n
      where n.workout_id = f.id and n.user_id = (select auth.uid())
    )
  from public.filter_workouts(p) f
  join public.modalities m on m.id = f.modality_id
  left join public.people pe on pe.id = f.person_id
  left join public.user_workouts uw on uw.workout_id = f.id and uw.user_id = (select auth.uid())
  where p_after_id is null
     or (coalesce(f.release_date, '0001-01-01'::date), f.id)
        < (coalesce(p_after_date, '0001-01-01'::date), p_after_id)
  order by coalesce(f.release_date, '0001-01-01'::date) desc, f.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

create or replace function public.count_workouts(p jsonb default '{}')
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'total', count(*),
    'done', count(*) filter (where coalesce(uw.is_done, false))
  )
  from public.filter_workouts(p - 'status') f
  left join public.user_workouts uw on uw.workout_id = f.id and uw.user_id = (select auth.uid())
  where p ->> 'status' is null
     or (p ->> 'status' = 'done' and coalesce(uw.is_done, false))
     or (p ->> 'status' = 'not_done' and not coalesce(uw.is_done, false));
$$;

-- Distinct values available for the filter UI (only for visible workouts).
create or replace function public.filter_options()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'modalities', (
      select coalesce(jsonb_agg(jsonb_build_object('slug', m.slug, 'name', m.name, 'kind', m.kind) order by m.sort, m.name), '[]')
      from public.modalities m
      where exists (select 1 from public.workouts w where w.modality_id = m.id and not w.archived and w.source_missing_at is null)
    ),
    'people', (
      select coalesce(jsonb_agg(x order by x ->> 'name'), '[]')
      from (
        select jsonb_build_object(
          'slug', pe.slug, 'name', pe.display_name, 'role', pe.role, 'status', pe.status,
          'modalities', (
            select jsonb_agg(distinct m.slug)
            from public.workouts w join public.modalities m on m.id = w.modality_id
            where w.person_id = pe.id and not w.archived and w.source_missing_at is null
          )
        ) as x
        from public.people pe
        where exists (select 1 from public.workouts w where w.person_id = pe.id and not w.archived and w.source_missing_at is null)
      ) s
    ),
    'durations', (
      select coalesce(jsonb_agg(distinct w.duration_min order by w.duration_min), '[]')
      from public.workouts w where w.duration_min is not null and not w.archived and w.source_missing_at is null
    ),
    'music', (
      select coalesce(jsonb_agg(distinct w.music_genre order by w.music_genre), '[]')
      from public.workouts w where w.music_genre is not null and not w.archived and w.source_missing_at is null
    ),
    'tags', (
      select coalesce(jsonb_object_agg(k.kind, k.items), '{}')
      from (
        select t.kind, jsonb_agg(jsonb_build_object('slug', t.slug, 'label', t.label, 'count', t.n) order by t.n desc, t.label) as items
        from (
          select t.kind, t.slug, t.label, count(*) as n
          from public.tags t
          join public.workout_tags wt on wt.tag_id = t.id
          join public.workouts w on w.id = wt.workout_id and not w.archived and w.source_missing_at is null
          group by t.kind, t.slug, t.label
        ) t
        group by t.kind
      ) k
    ),
    'programs', (
      select coalesce(jsonb_agg(jsonb_build_object('slug', pr.slug, 'name', pr.name) order by pr.name), '[]')
      from public.programs pr
      where pr.source_missing_at is null
    )
  );
$$;

-- >>> supabase/schemas/60_tracking_functions.sql
-- Write paths for per-user completion. SECURITY INVOKER: every statement runs under the caller's RLS.

-- Single toggle. Sends the desired state (not "toggle"), so replaying it offline is idempotent.
create or replace function public.set_workout_done(p_workout_id uuid, p_done boolean, p_done_on date default null)
returns public.user_workouts
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.user_workouts;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  insert into public.user_workouts as uw (user_id, workout_id, is_done, done_on, last_bulk_action_id)
  values (v_uid, p_workout_id, p_done, case when p_done then p_done_on end, null)
  on conflict (user_id, workout_id) do update set
    is_done = excluded.is_done,
    done_on = case
      when not excluded.is_done then null
      when excluded.done_on is not null then excluded.done_on
      else uw.done_on
    end,
    last_bulk_action_id = null
  returning * into v_row;

  return v_row;
end;
$$;

-- Bulk mark done/undone over the shared filter. With p_dry_run it only reports what would change.
-- Criteria must contain a range (episodes or release dates); an episode range also needs a modality,
-- because episode numbers restart per trainer and modality.
create or replace function public.bulk_set_done(
  p_criteria jsonb,
  p_op public.bulk_op,
  p_done_on date default null,
  p_dry_run boolean default true,
  p_client_key uuid default null,
  p_expected_change_count integer default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_target boolean := (p_op = 'mark_done');
  v_existing public.bulk_actions;
  v_action_id bigint;
  v_summary jsonb;
  v_change integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_criteria ->> 'ep_from' is null and p_criteria ->> 'ep_to' is null
     and p_criteria ->> 'released_from' is null and p_criteria ->> 'released_to' is null then
    raise exception 'range_required' using errcode = '22023',
      hint = 'Give an episode range or a release-date range.';
  end if;

  if (p_criteria ->> 'ep_from' is not null or p_criteria ->> 'ep_to' is not null)
     and p_criteria ->> 'modality' is null then
    raise exception 'modality_required_for_episode_range' using errcode = '22023';
  end if;

  if not p_dry_run then
    if p_client_key is null then
      raise exception 'client_key_required' using errcode = '22023';
    end if;
    select * into v_existing from public.bulk_actions b
    where b.user_id = v_uid and b.client_key = p_client_key;
    if found then
      return jsonb_build_object('action_id', v_existing.id, 'affected', v_existing.affected, 'replayed', true);
    end if;
  end if;

  -- `p_criteria - 'status'`: the bulk target set ignores the list's done/not-done view filter.
  with m as (
    select f.id, f.person_id, f.episode, f.release_date, coalesce(uw.is_done, false) as cur_done
    from public.filter_workouts(p_criteria - 'status') f
    left join public.user_workouts uw on uw.workout_id = f.id and uw.user_id = v_uid
  ),
  by_person as (
    select
      pe.display_name as person,
      count(*) as matching,
      count(*) filter (where m.cur_done is distinct from v_target) as to_change,
      min(m.episode) as ep_min,
      max(m.episode) as ep_max,
      min(m.release_date) as date_min,
      max(m.release_date) as date_max
    from m
    left join public.people pe on pe.id = m.person_id
    group by pe.display_name
  )
  select jsonb_build_object(
    'matching', coalesce(sum(b.matching), 0),
    'to_change', coalesce(sum(b.to_change), 0),
    'already', coalesce(sum(b.matching - b.to_change), 0),
    'people_count', count(*) filter (where b.person is not null),
    'by_person', coalesce(jsonb_agg(jsonb_build_object(
      'person', b.person, 'matching', b.matching, 'to_change', b.to_change,
      'ep_min', b.ep_min, 'ep_max', b.ep_max, 'date_min', b.date_min, 'date_max', b.date_max
    ) order by b.person nulls last), '[]')
  )
  into v_summary
  from by_person b;

  v_change := (v_summary ->> 'to_change')::integer;

  if p_dry_run then
    return v_summary || jsonb_build_object('dry_run', true);
  end if;

  if p_expected_change_count is not null and p_expected_change_count <> v_change then
    raise exception 'stale_preview' using errcode = '40001',
      detail = format('expected %s changes, found %s', p_expected_change_count, v_change);
  end if;

  insert into public.bulk_actions (user_id, client_key, op, criteria, done_on, affected)
  values (v_uid, p_client_key, p_op, p_criteria, case when v_target then p_done_on end, v_change)
  returning id into v_action_id;

  insert into public.bulk_action_items (bulk_action_id, user_id, workout_id, prev_existed, prev_is_done, prev_done_on)
  select v_action_id, v_uid, f.id, uw.workout_id is not null, coalesce(uw.is_done, false), uw.done_on
  from public.filter_workouts(p_criteria - 'status') f
  left join public.user_workouts uw on uw.workout_id = f.id and uw.user_id = v_uid
  where coalesce(uw.is_done, false) is distinct from v_target;

  insert into public.user_workouts as uw (user_id, workout_id, is_done, done_on, last_bulk_action_id)
  select v_uid, i.workout_id, v_target, case when v_target then p_done_on end, v_action_id
  from public.bulk_action_items i
  where i.bulk_action_id = v_action_id
  on conflict (user_id, workout_id) do update set
    is_done = excluded.is_done,
    done_on = case when excluded.is_done then coalesce(uw.done_on, excluded.done_on) else null end,
    last_bulk_action_id = excluded.last_bulk_action_id;

  return v_summary || jsonb_build_object('action_id', v_action_id, 'affected', v_change, 'replayed', false);
end;
$$;

-- Undo the caller's most recent bulk action. Rows changed by hand since then are left alone and reported.
create or replace function public.undo_bulk_action(p_action_id bigint)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_latest bigint;
  v_restored integer;
  v_total integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select b.id into v_latest
  from public.bulk_actions b
  where b.user_id = v_uid and b.undone_at is null
  order by b.id desc
  limit 1;

  if v_latest is null or v_latest <> p_action_id then
    raise exception 'only_latest_action_can_be_undone' using errcode = '22023';
  end if;

  select count(*) into v_total from public.bulk_action_items i where i.bulk_action_id = p_action_id;

  with restored as (
    update public.user_workouts uw set
      is_done = i.prev_is_done,
      done_on = case when i.prev_is_done then i.prev_done_on end,
      last_bulk_action_id = null
    from public.bulk_action_items i
    where i.bulk_action_id = p_action_id
      and uw.user_id = v_uid
      and uw.workout_id = i.workout_id
      and uw.last_bulk_action_id = p_action_id
    returning 1
  )
  select count(*) into v_restored from restored;

  update public.bulk_actions set undone_at = now() where id = p_action_id;

  return jsonb_build_object('restored', v_restored, 'skipped_changed_since', v_total - v_restored);
end;
$$;

-- >>> supabase/schemas/70_stats.sql
-- Analytics for the signed-in user. All take the shared filter and ignore its `status` key.

-- Completion grouped by one dimension: modality, person, duration, music, year, or any tag kind.
create or replace function public.stats_completion(p_dim text, p jsonb default '{}')
returns table (bucket text, total integer, done integer)
language sql
stable
set search_path = ''
as $$
  with d as (
    select f.*, coalesce(uw.is_done, false) as is_done
    from public.filter_workouts(p - 'status') f
    left join public.user_workouts uw on uw.workout_id = f.id and uw.user_id = (select auth.uid())
  ),
  b as (
    select
      case p_dim
        when 'modality' then m.name
        when 'person' then coalesce(pe.display_name, '(none)')
        when 'duration' then coalesce(d.duration_min::text || ' min', '(none)')
        when 'music' then coalesce(d.music_genre, '(none)')
        when 'year' then coalesce(extract(year from d.release_date)::integer::text, '(none)')
      end as bucket,
      d.is_done
    from d
    join public.modalities m on m.id = d.modality_id
    left join public.people pe on pe.id = d.person_id
    where p_dim in ('modality', 'person', 'duration', 'music', 'year')
    union all
    select coalesce(t.label, '(none)') as bucket, d.is_done
    from d
    left join (
      public.workout_tags wt
      join public.tags t on t.id = wt.tag_id and t.kind::text = p_dim
    ) on wt.workout_id = d.id
    where p_dim not in ('modality', 'person', 'duration', 'music', 'year')
      and p_dim in (select unnest(enum_range(null::public.tag_kind))::text)
  )
  select b.bucket, count(*)::integer, (count(*) filter (where b.is_done))::integer
  from b
  group by b.bucket
  order by count(*) desc, b.bucket;
$$;

-- Missing episodes per modality and person, compressed into ranges such as "101–103, 150".
create or replace function public.stats_missing(p jsonb default '{}')
returns table (
  modality text,
  modality_slug text,
  person text,
  person_slug text,
  total integer,
  done integer,
  missing integer,
  missing_ranges text,
  oldest_missing date,
  newest_missing date
)
language sql
stable
set search_path = ''
as $$
  with d as (
    select f.id, f.modality_id, f.person_id, f.episode, f.release_date, coalesce(uw.is_done, false) as is_done
    from public.filter_workouts(p - 'status') f
    left join public.user_workouts uw on uw.workout_id = f.id and uw.user_id = (select auth.uid())
    where f.release_kind = 'weekly'
  ),
  miss as (
    select d.modality_id, d.person_id, d.episode,
      d.episode - dense_rank() over (partition by d.modality_id, d.person_id order by d.episode) as grp
    from d
    where not d.is_done and d.episode is not null
  ),
  ranges as (
    select miss.modality_id, miss.person_id, min(miss.episode) as lo, max(miss.episode) as hi
    from miss
    group by miss.modality_id, miss.person_id, miss.grp
  ),
  range_text as (
    select r.modality_id, r.person_id,
      string_agg(case when r.lo = r.hi then r.lo::text else r.lo::text || '–' || r.hi::text end, ', ' order by r.lo) as txt
    from ranges r
    group by r.modality_id, r.person_id
  ),
  totals as (
    select d.modality_id, d.person_id,
      count(*)::integer as total,
      (count(*) filter (where d.is_done))::integer as done,
      min(d.release_date) filter (where not d.is_done) as oldest_missing,
      max(d.release_date) filter (where not d.is_done) as newest_missing
    from d
    group by d.modality_id, d.person_id
  )
  select m.name, m.slug, pe.display_name, pe.slug, t.total, t.done, t.total - t.done,
    rt.txt, t.oldest_missing, t.newest_missing
  from totals t
  join public.modalities m on m.id = t.modality_id
  left join public.people pe on pe.id = t.person_id
  left join range_text rt on rt.modality_id is not distinct from t.modality_id and rt.person_id is not distinct from t.person_id
  order by m.sort, m.name, pe.display_name nulls last;
$$;

-- Released vs done per release week (Monday), for the calendar heatmap.
create or replace function public.stats_release_weeks(p_from date default null, p_to date default null, p jsonb default '{}')
returns table (week_start date, released integer, done integer)
language sql
stable
set search_path = ''
as $$
  select f.release_week, count(*)::integer, (count(*) filter (where coalesce(uw.is_done, false)))::integer
  from public.filter_workouts(p - 'status') f
  left join public.user_workouts uw on uw.workout_id = f.id and uw.user_id = (select auth.uid())
  where f.release_kind = 'weekly'
    and f.release_week is not null
    and (p_from is null or f.release_week >= p_from)
    and (p_to is null or f.release_week <= p_to)
  group by f.release_week
  order by f.release_week;
$$;

-- Runs of consecutive release weeks in which nothing was done (weeks without releases are skipped).
create or replace function public.stats_idle_periods(p jsonb default '{}', p_min_weeks integer default 2)
returns table (from_week date, to_week date, weeks integer, released integer)
language sql
stable
set search_path = ''
as $$
  with w as (
    select s.week_start, s.released, s.done,
      row_number() over (order by s.week_start) as rn_all
    from public.stats_release_weeks(null, null, p) s
  ),
  idle as (
    select w.*, w.rn_all - row_number() over (order by w.week_start) as grp
    from w
    where w.done = 0
  )
  select min(idle.week_start), max(idle.week_start), count(*)::integer, sum(idle.released)::integer
  from idle
  group by idle.grp
  having count(*) >= greatest(coalesce(p_min_weeks, 2), 1)
  order by min(idle.week_start) desc;
$$;

create or replace function public.stats_summary()
returns jsonb
language sql
stable
set search_path = ''
as $$
  with d as (
    select f.id, f.release_date, uw.is_done, uw.done_on
    from public.filter_workouts('{}'::jsonb) f
    left join public.user_workouts uw on uw.workout_id = f.id and uw.user_id = (select auth.uid())
  )
  select jsonb_build_object(
    'total', count(*),
    'done', count(*) filter (where coalesce(d.is_done, false)),
    'done_this_month', count(*) filter (where d.done_on >= date_trunc('month', current_date)::date),
    'done_this_year', count(*) filter (where d.done_on >= date_trunc('year', current_date)::date),
    'last_done_on', max(d.done_on),
    'latest_release', max(d.release_date)
  )
  from d;
$$;

-- >>> supabase/schemas/90_policies.sql
-- Row Level Security. Catalog: readable by signed-in users, writable by admins. Personal data: owner only
-- (admins included: notes stay private). Sync writes go through the service role, which bypasses RLS.

alter table public.profiles enable row level security;
alter table public.modalities enable row level security;
alter table public.people enable row level security;
alter table public.tags enable row level security;
alter table public.tag_aliases enable row level security;
alter table public.workouts enable row level security;
alter table public.workout_tags enable row level security;
alter table public.programs enable row level security;
alter table public.program_episodes enable row level security;
alter table public.sync_runs enable row level security;
alter table public.user_workouts enable row level security;
alter table public.workout_notes enable row level security;
alter table public.comments enable row level security;
alter table public.bulk_actions enable row level security;
alter table public.bulk_action_items enable row level security;

-- profiles
create policy "profiles: read own or admin" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- catalog tables
create policy "modalities: read" on public.modalities for select to authenticated using (true);
create policy "modalities: admin insert" on public.modalities for insert to authenticated with check ((select public.is_admin()));
create policy "modalities: admin update" on public.modalities for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "modalities: admin delete" on public.modalities for delete to authenticated using ((select public.is_admin()));

create policy "people: read" on public.people for select to authenticated using (true);
create policy "people: admin insert" on public.people for insert to authenticated with check ((select public.is_admin()));
create policy "people: admin update" on public.people for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "people: admin delete" on public.people for delete to authenticated using ((select public.is_admin()));

create policy "tags: read" on public.tags for select to authenticated using (true);
create policy "tags: admin insert" on public.tags for insert to authenticated with check ((select public.is_admin()));
create policy "tags: admin update" on public.tags for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "tags: admin delete" on public.tags for delete to authenticated using ((select public.is_admin()));

create policy "tag_aliases: read" on public.tag_aliases for select to authenticated using (true);
create policy "tag_aliases: admin insert" on public.tag_aliases for insert to authenticated with check ((select public.is_admin()));
create policy "tag_aliases: admin update" on public.tag_aliases for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "tag_aliases: admin delete" on public.tag_aliases for delete to authenticated using ((select public.is_admin()));

create policy "workouts: read" on public.workouts for select to authenticated using (true);
create policy "workouts: admin insert" on public.workouts for insert to authenticated with check ((select public.is_admin()));
create policy "workouts: admin update" on public.workouts for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "workouts: admin delete" on public.workouts for delete to authenticated using ((select public.is_admin()));

create policy "workout_tags: read" on public.workout_tags for select to authenticated using (true);
create policy "workout_tags: admin insert" on public.workout_tags for insert to authenticated with check ((select public.is_admin()));
create policy "workout_tags: admin update" on public.workout_tags for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "workout_tags: admin delete" on public.workout_tags for delete to authenticated using ((select public.is_admin()));

create policy "programs: read" on public.programs for select to authenticated using (true);
create policy "programs: admin insert" on public.programs for insert to authenticated with check ((select public.is_admin()));
create policy "programs: admin update" on public.programs for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "programs: admin delete" on public.programs for delete to authenticated using ((select public.is_admin()));

create policy "program_episodes: read" on public.program_episodes for select to authenticated using (true);
create policy "program_episodes: admin insert" on public.program_episodes for insert to authenticated with check ((select public.is_admin()));
create policy "program_episodes: admin update" on public.program_episodes for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "program_episodes: admin delete" on public.program_episodes for delete to authenticated using ((select public.is_admin()));

-- sync audit: admins read; only the service role writes
create policy "sync_runs: admin read" on public.sync_runs for select to authenticated using ((select public.is_admin()));

-- personal data: owner only
create policy "user_workouts: own" on public.user_workouts for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "workout_notes: own" on public.workout_notes for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "bulk_actions: own" on public.bulk_actions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "bulk_action_items: own" on public.bulk_action_items for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- comments: published ones are public to signed-in users; authors see their own; admins moderate
create policy "comments: read" on public.comments for select to authenticated
  using (status = 'published' or user_id = (select auth.uid()) or (select public.is_admin()));

create policy "comments: insert own" on public.comments for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "comments: update own or admin" on public.comments for update to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()))
  with check (user_id = (select auth.uid()) or (select public.is_admin()));

create policy "comments: delete own or admin" on public.comments for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- Function privileges: functions are executable by PUBLIC by default.
revoke execute on function public.sync_apply_workouts(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.sync_apply_workouts(bigint, jsonb) to service_role;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.ping() from public, anon, authenticated;
grant execute on function public.ping() to service_role;
