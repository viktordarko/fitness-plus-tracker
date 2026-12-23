-- Stats for the caller. They take the shared filter and ignore its `status`.

-- p_dim: modality, person, duration, music, year, or a tag kind.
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

-- Missing episodes per modality and person, as ranges ("101–103, 150"). repeated_episodes: numbers that several missing
-- workouts share, once for each workout after the first.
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
  newest_missing date,
  repeated_episodes integer[]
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
  repeated as (
    select n.modality_id, n.person_id, array_agg(n.episode order by n.episode) as episodes
    from (
      select miss.*, row_number() over (partition by miss.modality_id, miss.person_id, miss.episode) as nth from miss
    ) n
    where n.nth > 1
    group by n.modality_id, n.person_id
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
    rt.txt, t.oldest_missing, t.newest_missing, re.episodes
  from totals t
  join public.modalities m on m.id = t.modality_id
  left join public.people pe on pe.id = t.person_id
  left join range_text rt on rt.modality_id is not distinct from t.modality_id and rt.person_id is not distinct from t.person_id
  left join repeated re on re.modality_id is not distinct from t.modality_id and re.person_id is not distinct from t.person_id
  order by m.sort, m.name, pe.display_name nulls last;
$$;

-- Released and done per release week (its Monday).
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

-- Runs of release weeks with nothing done; weeks without releases don't break a run.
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

-- Headline figures, program episodes included. p_today is the caller's local date.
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
