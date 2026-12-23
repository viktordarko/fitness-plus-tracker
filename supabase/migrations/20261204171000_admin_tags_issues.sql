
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

-- Things in the catalog worth a look. Cheap enough to compute on page load.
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

revoke execute on function public.admin_merge_tags(uuid, uuid) from public, anon;
grant execute on function public.admin_merge_tags(uuid, uuid) to authenticated;
revoke execute on function public.admin_data_issues() from public, anon;
grant execute on function public.admin_data_issues() to authenticated;
