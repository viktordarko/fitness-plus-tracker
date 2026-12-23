-- Sync: the raw source row moves out of workouts, which every signed-in user can read, into a table only the service role
-- can; runs record why the guard stopped them; a tag merged away mid-run no longer fails the run.
-- Admin: saves check updated_at instead of the source hash, tag merges wait for a running sync, and unused tags and people
-- can be deleted.

create table public.workout_source_raw (
  workout_id uuid primary key references public.workouts (id) on delete cascade,
  raw jsonb not null
);
alter table public.workout_source_raw enable row level security;

insert into public.workout_source_raw (workout_id, raw)
select w.id, w.source_raw from public.workouts w where w.source_raw is not null;

alter table public.workouts drop column source_raw;

alter table public.sync_runs add column guard jsonb;

drop function public.admin_save_workout(uuid, jsonb, jsonb, uuid[], boolean, text);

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

-- Saves one workout's effective columns, overrides and tags in one transaction.
-- p_columns uses workouts column names (lib/sync/rows.ts WorkoutColumns minus tag_ids).
-- Existing rows: p_expected_updated_at must match, so an edit based on an old copy (a sync, another tab or a tag merge
-- changed the row while the form was open) is refused instead of silently overwriting the newer values.
create or replace function public.admin_save_workout(
  p_id uuid,
  p_columns jsonb,
  p_overrides jsonb,
  p_tag_ids uuid[],
  p_archived boolean default false,
  p_expected_updated_at timestamptz default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
  r public.workouts;
begin
  if not (select public.is_admin()) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if jsonb_typeof(p_overrides) is distinct from 'object' then
    raise exception 'invalid_overrides' using errcode = '22023';
  end if;
  r := jsonb_populate_record(null::public.workouts, p_columns);

  if p_id is null then
    insert into public.workouts (
      source, modality_id, person_id, release_kind, release_date, episode, title, duration_min, exact_duration_ms,
      music_genre, description, format_summary, detail_sections, dumbbell_count, prenatal, playlist_url, link_url,
      apple_id, artwork_url, source_notes, attrs, search_text, overrides, archived
    ) values (
      'manual', r.modality_id, r.person_id, coalesce(r.release_kind, 'weekly'), r.release_date, r.episode, r.title,
      r.duration_min, r.exact_duration_ms, r.music_genre, r.description, r.format_summary, coalesce(r.detail_sections, '[]'),
      r.dumbbell_count, coalesce(r.prenatal, false), r.playlist_url, r.link_url, r.apple_id, r.artwork_url,
      r.source_notes, coalesce(r.attrs, '{}'), coalesce(r.search_text, ''), p_overrides, coalesce(p_archived, false)
    )
    returning id into v_id;
  else
    if not exists (select 1 from public.workouts where id = p_id) then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    update public.workouts w set
      modality_id = r.modality_id,
      person_id = r.person_id,
      release_kind = coalesce(r.release_kind, w.release_kind),
      release_date = r.release_date,
      episode = r.episode,
      title = r.title,
      duration_min = r.duration_min,
      exact_duration_ms = r.exact_duration_ms,
      music_genre = r.music_genre,
      description = r.description,
      format_summary = r.format_summary,
      detail_sections = coalesce(r.detail_sections, '[]'),
      dumbbell_count = r.dumbbell_count,
      prenatal = coalesce(r.prenatal, false),
      playlist_url = r.playlist_url,
      link_url = r.link_url,
      apple_id = r.apple_id,
      artwork_url = r.artwork_url,
      source_notes = r.source_notes,
      attrs = coalesce(r.attrs, '{}'),
      search_text = coalesce(r.search_text, ''),
      overrides = p_overrides,
      archived = coalesce(p_archived, false)
    where w.id = p_id and w.updated_at = p_expected_updated_at
    returning w.id into v_id;
    if v_id is null then
      raise exception 'stale_edit' using errcode = '40001';
    end if;
  end if;

  delete from public.workout_tags where workout_id = v_id;
  insert into public.workout_tags (workout_id, tag_id)
  select distinct v_id, t from unnest(coalesce(p_tag_ids, '{}')) as t;

  return v_id;
end;
$$;

-- Merges tag p_from into p_into (same kind): moves workout links, rewrites overrides, and records aliases so the
-- next sync maps the old spelling to the surviving tag. The old tag is deleted.
create or replace function public.admin_merge_tags(p_from uuid, p_into uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_from public.tags;
  v_into public.tags;
  v_moved integer;
  v_overrides integer;
begin
  if not (select public.is_admin()) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  -- A sync writes tag ids it read at its start: deleting one under it would fail the run part-way. Runs older than
  -- 15 minutes are dead (STALE_LOCK_MS in lib/sync/run.ts).
  if exists (
    select 1 from public.sync_runs s
    where s.status = 'running' and s.mode = 'apply' and s.started_at > now() - interval '15 minutes'
  ) then
    raise exception 'sync_running' using errcode = '55006';
  end if;
  select * into v_from from public.tags where id = p_from for update;
  select * into v_into from public.tags where id = p_into for update;
  if v_from.id is null or v_into.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_from.id = v_into.id or v_from.kind <> v_into.kind then
    raise exception 'invalid_merge' using errcode = '22023';
  end if;

  insert into public.workout_tags (workout_id, tag_id)
  select wt.workout_id, v_into.id from public.workout_tags wt where wt.tag_id = v_from.id
  on conflict do nothing;
  get diagnostics v_moved = row_count;

  -- Admin overrides store tag slugs per kind.
  update public.workouts w
  set overrides = jsonb_set(
    w.overrides,
    array['tags.' || v_from.kind::text],
    (
      select coalesce(jsonb_agg(distinct s order by s), '[]'::jsonb)
      from (
        select case when e = v_from.slug then v_into.slug else e end as s
        from jsonb_array_elements_text(w.overrides -> ('tags.' || v_from.kind::text)) as e
      ) x
    )
  )
  where w.overrides -> ('tags.' || v_from.kind::text) ? v_from.slug;
  get diagnostics v_overrides = row_count;

  -- Synced values too (nested: synced -> 'tags' -> kind), so an editor save before the next sync doesn't see a
  -- tag difference and pin it as an override. synced_hash stays, so the next sync still rewrites these rows from
  -- the source.
  update public.workouts w
  set synced = jsonb_set(
    w.synced,
    array['tags', v_from.kind::text],
    (
      select coalesce(jsonb_agg(distinct s order by s), '[]'::jsonb)
      from (
        select case when e = v_from.slug then v_into.slug else e end as s
        from jsonb_array_elements_text(w.synced #> array['tags', v_from.kind::text]) as e
      ) x
    )
  )
  where w.synced #> array['tags', v_from.kind::text] ? v_from.slug;

  -- Future source values: both the old label and the old slug now resolve to the surviving tag.
  insert into public.tag_aliases (kind, source_value, tag_id)
  select v_from.kind, v, v_into.id
  from (select distinct lower(btrim(x)) as v from unnest(array[v_from.label, v_from.slug]) as x) s
  where v <> ''
  on conflict (kind, source_value) do update set tag_id = excluded.tag_id;
  update public.tag_aliases set tag_id = v_into.id where tag_id = v_from.id;

  delete from public.tags where id = v_from.id;

  return jsonb_build_object('moved_links', v_moved, 'rewritten_overrides', v_overrides);
end;
$$;

-- Deletes a tag nothing uses: no workout links, and no source value or admin override naming it (the sync would only
-- create it again). The row lock keeps a link from being added between the check and the delete.
create or replace function public.admin_delete_unused_tag(p_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_tag public.tags;
begin
  if not (select public.is_admin()) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  select * into v_tag from public.tags where id = p_id for update;
  if v_tag.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.workout_tags wt where wt.tag_id = p_id)
    or exists (
      select 1 from public.workouts w
      where w.overrides -> ('tags.' || v_tag.kind::text) ? v_tag.slug
        or w.synced #> array['tags', v_tag.kind::text] ? v_tag.slug
    )
  then
    raise exception 'in_use' using errcode = '55006';
  end if;
  delete from public.tags where id = p_id;
end;
$$;

-- The same for a person: for example one a sync created from a misspelled name that the source has since corrected.
create or replace function public.admin_delete_unused_person(p_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_person public.people;
begin
  if not (select public.is_admin()) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  select * into v_person from public.people where id = p_id for update;
  if v_person.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from public.workouts w
    where w.person_id = p_id
      or w.overrides ->> 'person_slug' = v_person.slug
      or w.synced ->> 'person_slug' = v_person.slug
  ) then
    raise exception 'in_use' using errcode = '55006';
  end if;
  delete from public.people where id = p_id;
end;
$$;
