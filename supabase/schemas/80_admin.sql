-- Admin catalog editing. SECURITY INVOKER: RLS enforces the admin role, the explicit checks give a clear error.

-- Saves one workout with its overrides and tags. p_columns: WorkoutColumns in lib/sync/rows.ts, minus tag_ids.
-- p_expected_updated_at must match, so an edit made on an old copy is refused.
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

-- Merges tag p_from into p_into (same kind) and records aliases, so later syncs map the old spelling to p_into.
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

-- Likely mistakes in the catalog, for /admin/issues.
create or replace function public.admin_data_issues()
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  if not (select public.is_admin()) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'duplicates', (
      select coalesce(jsonb_agg(d order by d ->> 'release_date' desc), '[]')
      from (
        select jsonb_build_object(
          'modality', m.name, 'person', pe.display_name, 'episode', w.episode, 'release_date', w.release_date,
          'ids', jsonb_agg(w.id order by w.created_at)
        ) as d
        from public.workouts w
        join public.modalities m on m.id = w.modality_id
        left join public.people pe on pe.id = w.person_id
        where w.release_kind = 'weekly' and w.episode is not null and not w.archived and w.source_missing_at is null
        group by m.name, pe.display_name, w.episode, w.release_date
        having count(*) > 1
      ) s
    ),
    'episode_reused', (
      -- Same trainer and episode number on different dates: usually a typo in one of them.
      select coalesce(jsonb_agg(d order by d ->> 'modality', d ->> 'person', (d ->> 'episode')::int), '[]')
      from (
        select jsonb_build_object(
          'modality', m.name, 'person', pe.display_name, 'episode', w.episode,
          'dates', jsonb_agg(w.release_date order by w.release_date), 'ids', jsonb_agg(w.id order by w.release_date)
        ) as d
        from public.workouts w
        join public.modalities m on m.id = w.modality_id
        left join public.people pe on pe.id = w.person_id
        where w.release_kind = 'weekly' and w.episode is not null and not w.archived and w.source_missing_at is null
        group by m.name, pe.display_name, w.episode
        having count(distinct w.release_date) > 1
      ) s
    ),
    'single_use_tags', (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'label', t.label) order by t.kind, t.label), '[]')
      from public.tags t
      where (select count(*) from public.workout_tags wt where wt.tag_id = t.id) = 1
    ),
    'unused_tags', (
      select count(*) from public.tags t where not exists (select 1 from public.workout_tags wt where wt.tag_id = t.id)
    ),
    'no_person', (
      select count(*) from public.workouts w join public.modalities m on m.id = w.modality_id
      where m.has_trainer and w.person_id is null and not w.archived and w.source_missing_at is null
    ),
    'no_details', (
      select count(*) from public.workouts w
      where w.description is null and w.detail_sections = '[]'::jsonb and not w.archived and w.source_missing_at is null
    ),
    'no_apple_id', (
      select count(*) from public.workouts w where w.apple_id is null and not w.archived and w.source_missing_at is null
    )
  );
end;
$$;

-- Stores search text built by buildSearchText (lib/sync/rows.ts), after a person or tag was renamed or merged.
create or replace function public.admin_set_search_text(p_rows jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not (select public.is_admin()) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  update public.workouts w
  set search_text = r.search_text
  from jsonb_to_recordset(p_rows) as r(id uuid, search_text text)
  where w.id = r.id and r.search_text is not null and w.search_text is distinct from r.search_text;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Deletes a tag that nothing uses: no links, no source value or override naming it (a sync would recreate it) and no
-- aliases (they record merges). Refused during a sync, which may be about to link it.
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
  if exists (
    select 1 from public.sync_runs s
    where s.status = 'running' and s.mode = 'apply' and s.started_at > now() - interval '15 minutes'
  ) then
    raise exception 'sync_running' using errcode = '55006';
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
  if exists (select 1 from public.tag_aliases a where a.tag_id = p_id) then
    raise exception 'has_aliases' using errcode = '55006';
  end if;
  delete from public.tags where id = p_id;
end;
$$;

-- The same for a person, for example one created from a misspelled name.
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
  if exists (
    select 1 from public.sync_runs s
    where s.status = 'running' and s.mode = 'apply' and s.started_at > now() - interval '15 minutes'
  ) then
    raise exception 'sync_running' using errcode = '55006';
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
