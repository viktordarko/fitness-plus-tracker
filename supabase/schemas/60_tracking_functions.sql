-- Writes to personal data. SECURITY INVOKER, so the caller's RLS applies.

-- Takes the wanted state, so a repeat changes nothing: a done workout keeps its date, unless p_replace_date sets it to
-- p_done_on (null clears it).
create or replace function public.set_workout_done(
  p_workout_id uuid,
  p_done boolean,
  p_done_on date default null,
  p_replace_date boolean default false
)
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
  -- One day of slack for users ahead of the database's UTC date.
  if p_done and p_done_on > current_date + 1 then
    raise exception 'future_date' using errcode = '22023';
  end if;

  -- One tracking write at a time per user: overlapping bulk changes, undos and ticks would otherwise record each
  -- other's half-done state and undo the wrong rows.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  insert into public.user_workouts as uw (user_id, workout_id, is_done, done_on, last_bulk_action_id)
  values (v_uid, p_workout_id, p_done, case when p_done then p_done_on end, null)
  on conflict (user_id, workout_id) do update set
    is_done = excluded.is_done,
    done_on = case
      when not excluded.is_done then null
      when p_replace_date then excluded.done_on
      when uw.is_done then uw.done_on
      else excluded.done_on
    end,
    last_bulk_action_id = null
  returning * into v_row;

  return v_row;
end;
$$;

-- Bulk mark done/undone over the shared filter; p_dry_run only reports. The criteria need an episode or date range, and
-- an episode range needs a modality, because episode numbers restart per modality.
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

  if v_target and p_done_on > current_date + 1 then
    raise exception 'future_date' using errcode = '22023';
  end if;

  if not p_dry_run then
    if p_client_key is null then
      raise exception 'client_key_required' using errcode = '22023';
    end if;
    -- One tracking write at a time per user (see set_workout_done). Before the lookup, so a second submit of the
    -- same key waits for the first and then finds it.
    perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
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

-- Undoes the caller's latest bulk action. Rows changed by hand since are kept and reported. The others go back to the
-- action that owned them before, so that one can be undone next.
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

  -- One tracking write at a time per user (see set_workout_done).
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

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

-- Saves the caller's note, or deletes it when empty. If the note changed since p_expected_updated_at (null: there was
-- none), nothing is written and the current text comes back.
-- Returns { status: 'saved', updated_at } or { status: 'conflict', body, updated_at }.
create or replace function public.save_workout_note(
  p_workout_id uuid,
  p_body text,
  p_expected_updated_at timestamptz default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_body text := coalesce(p_body, '');
  v_note public.workout_notes;
  v_saved_at timestamptz;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  select * into v_note from public.workout_notes n where n.user_id = v_uid and n.workout_id = p_workout_id;

  -- Already as wanted: a retry whose first answer got lost is not a conflict.
  if coalesce(v_note.body, '') = v_body then
    return jsonb_build_object('status', 'saved', 'updated_at', v_note.updated_at);
  end if;
  if v_note.workout_id is not null and v_note.updated_at is distinct from p_expected_updated_at then
    return jsonb_build_object('status', 'conflict', 'body', v_note.body, 'updated_at', v_note.updated_at);
  end if;

  if v_body = '' then
    delete from public.workout_notes n where n.user_id = v_uid and n.workout_id = p_workout_id;
  else
    insert into public.workout_notes (user_id, workout_id, body)
    values (v_uid, p_workout_id, v_body)
    on conflict (user_id, workout_id) do update set body = excluded.body
    returning updated_at into v_saved_at;
  end if;
  return jsonb_build_object('status', 'saved', 'updated_at', v_saved_at);
end;
$$;
