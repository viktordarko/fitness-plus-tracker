-- Catalog. The source keeps one table per modality and per program; here they share one workouts table.

create table public.modalities (
  id smallint generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null unique,
  kind public.modality_kind not null default 'video',
  -- HKWorkoutActivityType name, for matching Apple Health exports.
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
  -- Matches source values; stays the same when the label is renamed.
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text not null,
  sort smallint not null default 0,
  created_at timestamptz not null default now(),
  constraint tags_kind_slug_key unique (kind, slug)
);

-- Maps source spellings onto tags: typos, synonyms, and admin merges, which so survive the next sync.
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
  -- The SeaTable row it came from; null for manual rows.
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
  -- [{ "label": text, "body": text }]
  detail_sections jsonb not null default '[]' check (jsonb_typeof(detail_sections) = 'array'),
  dumbbell_count smallint check (dumbbell_count is null or dumbbell_count between 0 and 2),
  prenatal boolean not null default false,
  playlist_url text,
  link_url text,
  artwork_url text,
  -- The source's Notes column.
  source_notes text,
  -- Modality-specific fields (hills, location, season, ...).
  attrs jsonb not null default '{}' check (jsonb_typeof(attrs) = 'object'),
  -- What the source says. Effective columns = synced merged with overrides.
  synced jsonb not null default '{}' check (jsonb_typeof(synced) = 'object'),
  synced_hash text,
  -- Admin edits by field name; a null value means "cleared on purpose".
  overrides jsonb not null default '{}' check (jsonb_typeof(overrides) = 'object'),
  source_ctime timestamptz,
  source_mtime timestamptz,
  -- The row left the source. It stays listed until an admin hides (archived) or deletes it.
  source_missing_at timestamptz,
  archived boolean not null default false,
  search_text text not null default '',
  search_tsv tsvector generated always as (to_tsvector('english'::regconfig, search_text)) stored,
  last_sync_run_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- When an admin decided about a row that left the source. The sync clears it when the row leaves again.
  source_missing_reviewed_at timestamptz,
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

-- Not unique: the source has real duplicates, listed in /admin/issues.
create index workouts_natural_key_idx on public.workouts (modality_id, person_id, episode, release_date);
create index workouts_release_idx on public.workouts (release_date desc, id);
create index workouts_release_week_idx on public.workouts (release_week);
create index workouts_person_idx on public.workouts (person_id);
create index workouts_search_tsv_idx on public.workouts using gin (search_tsv);
create index workouts_title_trgm_idx on public.workouts using gin (title extensions.gin_trgm_ops);
create index workouts_visible_idx on public.workouts (modality_id, release_kind) where not archived;
-- Counted in the header of every page an admin opens.
create index workouts_missing_to_check_idx on public.workouts (id)
  where source_missing_at is not null and source_missing_reviewed_at is null and not archived;

-- The raw source row, for debugging. Apart from workouts, which everyone can read: the export is never republished.
create table public.workout_source_raw (
  workout_id uuid primary key references public.workouts (id) on delete cascade,
  raw jsonb not null
);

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
  workout_id uuid not null references public.workouts (id) on delete cascade,
  position smallint not null check (position >= 1),
  week smallint check (week is null or week >= 1),
  week_theme text,
  primary key (program_id, workout_id),
  constraint program_episodes_position_key unique (program_id, position) deferrable initially deferred
);

create index program_episodes_workout_idx on public.program_episodes (workout_id);
