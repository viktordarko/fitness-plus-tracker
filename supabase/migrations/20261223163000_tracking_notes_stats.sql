-- Tracking: a repeated tick keeps the date already recorded, dates can't be in the future, and one user's writes run one
-- at a time. Notes: saving over a newer version is refused. Filters: the caller's own state is looked up per condition,
-- because joining it scanned the user's whole history once per workout. Stats: headline figures cover program episodes
-- and follow the caller's local date.

drop function public.set_workout_done(uuid, boolean, date);
drop function public.stats_summary();

-- The caller's own state is looked up per condition, never joined: the filter above it hides row counts from the
-- planner, which then scanned user_workouts once per workout and got slower with every workout tracked.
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
      or (p ->> 'status' = 'done' and exists (
        select 1 from public.user_workouts uw
        where uw.user_id = (select auth.uid()) and uw.workout_id = w.id and uw.is_done
      ))
      or (p ->> 'status' = 'not_done' and not exists (
        select 1 from public.user_workouts uw
        where uw.user_id = (select auth.uid()) and uw.workout_id = w.id and uw.is_done
      ))
    )
    and (p ->> 'difficulty' is null or exists (
      select 1 from public.user_workouts uw
      where uw.user_id = (select auth.uid()) and uw.workout_id = w.id and uw.difficulty::text = p ->> 'difficulty'
    ))
    and (p ->> 'thumb' is null or exists (
      select 1 from public.user_workouts uw
      where uw.user_id = (select auth.uid()) and uw.workout_id = w.id and uw.thumb = (p ->> 'thumb')::smallint
    ))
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

-- One page of list rows (keyset pagination on release date, then id), with the caller's own state. The page is cut first,
-- so that state is looked up for its rows only.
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
  with page as materialized (
    select f.*
    from public.filter_workouts(p) f
    where p_after_id is null
       or (coalesce(f.release_date, '0001-01-01'::date), f.id)
          < (coalesce(p_after_date, '0001-01-01'::date), p_after_id)
    order by coalesce(f.release_date, '0001-01-01'::date) desc, f.id desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  )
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
  from page f
  join public.modalities m on m.id = f.modality_id
  left join public.people pe on pe.id = f.person_id
  left join public.user_workouts uw on uw.workout_id = f.id and uw.user_id = (select auth.uid())
  order by coalesce(f.release_date, '0001-01-01'::date) desc, f.id desc;
$$;

-- Single toggle. Sends the desired state (not "toggle"), so replaying it offline is idempotent: a workout that is
-- already done keeps its date, or its lack of one. p_replace_date sets the date exactly as given instead (null clears it).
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

-- Undo the caller's most recent bulk action. Rows changed by hand since then are left alone and reported.
-- A restored row goes back to the action that owned it before (null after a hand toggle or for a new row), so
-- after undoing B, the rows B took over from an earlier A belong to A again and undoing A restores them too.
-- Sequentially that earlier owner is never undone (only the latest action can be undone); the join on undone_at
-- keeps the invariant even if an undo of A raced with B, by handing such rows to nobody instead.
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

-- Saves (or, when empty, deletes) the caller's private note on a workout. p_expected_updated_at is the updated_at of
-- the note the caller last saw (null when there was none): if the note has changed since, nothing is written and the
-- current text comes back, so an old tab, another device or a page restored by the Back button can't overwrite it.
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

-- Headline figures over the whole catalog, program episodes included. p_today is the caller's local date: "this month"
-- and "this year" follow the user's calendar, and dates after it are left out.
create or replace function public.stats_summary(p_today date default current_date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with d as (
    select f.id, f.release_date, uw.is_done, uw.done_on
    from public.filter_workouts('{"release_kind": "all"}'::jsonb) f
    left join public.user_workouts uw on uw.workout_id = f.id and uw.user_id = (select auth.uid())
  )
  select jsonb_build_object(
    'total', count(*),
    'done', count(*) filter (where coalesce(d.is_done, false)),
    'done_this_month', count(*) filter (
      where d.done_on between date_trunc('month', p_today::timestamp)::date and p_today
    ),
    'done_this_year', count(*) filter (
      where d.done_on between date_trunc('year', p_today::timestamp)::date and p_today
    ),
    'last_done_on', max(d.done_on) filter (where d.done_on <= p_today),
    'latest_release', max(d.release_date)
  )
  from d;
$$;
