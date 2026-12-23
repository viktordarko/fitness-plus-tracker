-- Review fixes: comment fields immutable for authors; tag merge also rewrites synced tag slugs.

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
  elsif new.workout_id is distinct from old.workout_id
    or new.user_id is distinct from old.user_id
    or new.created_at is distinct from old.created_at then
    -- An approval covers this text on this workout only.
    raise exception 'comment_fields_immutable' using errcode = '42501';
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

  -- Synced values too (nested: synced -> 'tags' -> kind), so an editor save before the next sync doesn't see a
  -- tag difference and pin it as an override. synced_hash stays: open editors keep working and the next sync
  -- still rewrites these rows from the source.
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
