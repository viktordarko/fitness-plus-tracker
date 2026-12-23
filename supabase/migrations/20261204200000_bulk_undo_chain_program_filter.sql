-- 1) Bulk undo keeps the ownership chain. Each bulk_action_items row remembers which bulk action owned the
--    user_workouts row before (prev_last_bulk_action_id); undo hands the row back to it instead of clearing it.
--    Before, undoing B and then an earlier A skipped every row B had touched. Hand toggles still clear the
--    owner, so rows changed by hand since stay skipped. Items recorded before this migration have no previous
--    owner (null), which keeps the old, conservative behaviour for them. A previous owner that is already undone
--    (only possible if an undo raced with a newer bulk action) is not restored, so last_bulk_action_id stays
--    null or a live action. Idempotent: safe to re-apply.
-- 2) filter_workouts: a 'program' key without release_kind matches every release kind (program episodes are
--    release_kind 'program'; the 'weekly' default made the program filter match nothing).

alter table public.bulk_action_items
  add column if not exists prev_last_bulk_action_id bigint references public.bulk_actions (id) on delete set null;

create index if not exists bulk_action_items_prev_last_idx on public.bulk_action_items (prev_last_bulk_action_id)
  where prev_last_bulk_action_id is not null;

create or replace function public.filter_workouts(p jsonb default '{}')
returns setof public.workouts
language sql
stable
set search_path = ''
as $$
  select w.*
  from public.workouts w
  cross join (
    select coalesce(p ->> 'release_kind', case when p ->> 'program' is null then 'weekly' else 'all' end) as release_kind
  ) k
  join public.modalities m on m.id = w.modality_id
  left join public.people pe on pe.id = w.person_id
  left join public.user_workouts uw on uw.workout_id = w.id and uw.user_id = (select auth.uid())
  where not w.archived
    and w.source_missing_at is null
    and (k.release_kind = 'all' or w.release_kind::text = k.release_kind)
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

  -- prev_last_bulk_action_id: who owned the row before, so undoing this action hands it back (see undo_bulk_action).
  insert into public.bulk_action_items (
    bulk_action_id, user_id, workout_id, prev_existed, prev_is_done, prev_done_on, prev_last_bulk_action_id
  )
  select v_action_id, v_uid, f.id, uw.workout_id is not null, coalesce(uw.is_done, false), uw.done_on, uw.last_bulk_action_id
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
      last_bulk_action_id = prev.id
    from public.bulk_action_items i
    left join public.bulk_actions prev on prev.id = i.prev_last_bulk_action_id and prev.undone_at is null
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
