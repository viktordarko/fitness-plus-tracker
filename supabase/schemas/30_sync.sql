-- Audit log of catalog syncs. The partial unique index is also the lock: one run at a time.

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
  error text,
  -- { "tripped": boolean, "reasons": text[] }
  guard jsonb
);

create unique index sync_runs_single_running_idx on public.sync_runs ((true)) where status = 'running';
create index sync_runs_started_idx on public.sync_runs (started_at desc);

alter table public.workouts
  add constraint workouts_last_sync_run_fkey
  foreign key (last_sync_run_id) references public.sync_runs (id) on delete set null;

-- Applies one batch of planned rows. A row whose overrides no longer match `expected_overrides` is skipped, so the sync
-- never overwrites an admin edit made after the plan.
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
      artwork_url, source_notes, attrs, synced, synced_hash, overrides, source_ctime,
      source_mtime, source_missing_at, search_text, last_sync_run_id
    )
    select
      x.id, x.source, x.source_base, x.source_table, x.source_row_id, x.apple_id, x.modality_id, x.person_id,
      x.release_kind, x.release_date, x.episode, x.title, x.duration_min, x.exact_duration_ms, x.music_genre,
      x.description, x.format_summary, coalesce(x.detail_sections, '[]'), x.dumbbell_count, coalesce(x.prenatal, false),
      x.playlist_url, x.link_url, x.artwork_url, x.source_notes, coalesce(x.attrs, '{}'),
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
  -- A tag merged away since the plan was made no longer exists: skip it. The merge changes the row's hash, so the
  -- next sync writes the surviving tag.
  join public.tags tg on tg.id = t.tag_id::uuid
  where r.id = any (v_ids);

  insert into public.workout_source_raw as sr (workout_id, raw)
  select r.id, r.source_raw
  from jsonb_to_recordset(p_rows) as r(id uuid, source_raw jsonb)
  where r.id = any (v_ids) and r.source_raw is not null
  on conflict (workout_id) do update set raw = excluded.raw;

  return jsonb_build_object(
    'requested', v_requested,
    'written', coalesce(array_length(v_ids, 1), 0),
    'skipped_override_changed', v_requested - coalesce(array_length(v_ids, 1), 0)
  );
end;
$$;

-- Clears apple_id on the given workouts before sync_apply_workouts. The column is unique and checked row by row, so an id
-- moving between rows must be released first.
create or replace function public.sync_release_apple_ids(p_ids uuid[])
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_released integer;
begin
  update public.workouts
  set apple_id = null
  where id = any (p_ids) and apple_id is not null;
  get diagnostics v_released = row_count;
  return v_released;
end;
$$;

-- Upserts programs, replaces their episode lists, and marks programs that left the export as missing.
-- p_programs: [{ source_table, slug, name, modality_id, synced, episodes: [{ workout_id, position, week, week_theme }] }]
create or replace function public.sync_apply_programs(p_run_id bigint, p_programs jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_program jsonb;
  v_id uuid;
  v_slug text;
  v_programs int := 0;
  v_episodes int := 0;
  v_missing int := 0;
  v_tables text[] := array(select jsonb_array_elements(p_programs) ->> 'source_table');
begin
  for v_program in select value from jsonb_array_elements(p_programs) loop
    v_slug := v_program ->> 'slug';
    -- A manual program may already use the slug: keep both by suffixing the synced one.
    if exists (
      select 1 from public.programs
      where slug = v_slug and source_table is distinct from v_program ->> 'source_table'
    ) then
      v_slug := v_slug || '-' || left(md5(v_program ->> 'source_table'), 6);
    end if;

    insert into public.programs as p (slug, name, source, source_base, source_table, modality_id, synced)
    values (
      v_slug,
      v_program ->> 'name',
      'seatable',
      'programs',
      v_program ->> 'source_table',
      (v_program ->> 'modality_id')::smallint,
      coalesce(v_program -> 'synced', '{}')
    )
    on conflict (source_table) do update set
      name = case when p.overrides ? 'name' then p.name else excluded.name end,
      modality_id = case when p.overrides ? 'modality_id' then p.modality_id else excluded.modality_id end,
      synced = excluded.synced,
      source_missing_at = null,
      updated_at = now()
    returning p.id into v_id;

    -- Episodes added by hand stay until the source lists as many. Those gone from the source stay until an admin hides
    -- them, and don't count.
    delete from public.program_episodes pe using public.workouts w
    where pe.program_id = v_id and w.id = pe.workout_id
      and (
        (w.source = 'seatable' and (w.source_missing_at is null or w.archived))
        or (
          w.source <> 'seatable'
          and jsonb_array_length(coalesce(v_program -> 'episodes', '[]')) >= (
            select count(*) from public.program_episodes e join public.workouts ew on ew.id = e.workout_id
            where e.program_id = v_id and ew.source_missing_at is null
          )
        )
        -- Inserted again below, also when the sync couldn't write the workout itself.
        or w.id in (select (x ->> 'workout_id')::uuid from jsonb_array_elements(v_program -> 'episodes') as x)
      );
    insert into public.program_episodes (program_id, workout_id, position, week, week_theme)
    select v_id, (e ->> 'workout_id')::uuid, (e ->> 'position')::smallint, (e ->> 'week')::smallint, e ->> 'week_theme'
    from jsonb_array_elements(coalesce(v_program -> 'episodes', '[]')) as e;
    -- The source numbers only the episodes it lists, so a mixed program is numbered again.
    if exists (
      select 1 from public.program_episodes pe join public.workouts w on w.id = pe.workout_id
      where pe.program_id = v_id and (w.source <> 'seatable' or w.source_missing_at is not null)
    ) then
      update public.program_episodes pe set position = n.position
      from (
        select e.workout_id, row_number() over (order by w.episode nulls last, e.position, e.workout_id) as position
        from public.program_episodes e join public.workouts w on w.id = e.workout_id
        where e.program_id = v_id
      ) n
      where pe.program_id = v_id and pe.workout_id = n.workout_id and pe.position <> n.position;
    end if;

    v_programs := v_programs + 1;
    v_episodes := v_episodes + jsonb_array_length(coalesce(v_program -> 'episodes', '[]'));
  end loop;

  update public.programs
  set source_missing_at = now(), updated_at = now()
  where source = 'seatable' and source_missing_at is null and not (source_table = any (v_tables));
  get diagnostics v_missing = row_count;

  return jsonb_build_object('programs', v_programs, 'episodes', v_episodes, 'marked_missing', v_missing);
end;
$$;

-- Called daily by /api/cron/keepalive, so the free project isn't paused.
create or replace function public.ping()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('ok', true, 'at', now(), 'workouts', (select count(*) from public.workouts));
$$;
