-- Read functions for the list, bulk check-off and stats. SECURITY INVOKER, so RLS applies.
--
-- Filter contract (mirrored by lib/filters/workout-filter.ts, change both):
--   modality text, people text[], durations int[], music text[], tags {kind: slug[]},
--   release_kind 'weekly'|'program'|'all' (default 'weekly', or 'all' with a program), released_from/released_to date,
--   ep_from/ep_to int, exclude_eps int[], exclude_ids uuid[], status 'done'|'not_done',
--   difficulty text, thumb -1|1, program text, q text

-- Don't join user_workouts here: the planner misjudges the filter and scans it once per workout.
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

-- One page of rows with the caller's own state (keyset on release date, then id). The page is cut before the state is
-- looked up, or every tracked workout would slow it down.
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

create or replace function public.count_workouts(p jsonb default '{}')
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'total', count(*),
    'done', count(*) filter (where coalesce(uw.is_done, false))
  )
  from public.filter_workouts(p - 'status') f
  left join public.user_workouts uw on uw.workout_id = f.id and uw.user_id = (select auth.uid())
  where p ->> 'status' is null
     or (p ->> 'status' = 'done' and coalesce(uw.is_done, false))
     or (p ->> 'status' = 'not_done' and not coalesce(uw.is_done, false));
$$;

-- The values the filter UI offers.
create or replace function public.filter_options()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'modalities', (
      select coalesce(jsonb_agg(jsonb_build_object('slug', m.slug, 'name', m.name, 'kind', m.kind) order by m.sort, m.name), '[]')
      from public.modalities m
      where exists (select 1 from public.workouts w where w.modality_id = m.id and not w.archived and w.source_missing_at is null)
    ),
    'people', (
      select coalesce(jsonb_agg(x order by x ->> 'name'), '[]')
      from (
        select jsonb_build_object(
          'slug', pe.slug, 'name', pe.display_name, 'role', pe.role, 'status', pe.status,
          'modalities', (
            select jsonb_agg(distinct m.slug)
            from public.workouts w join public.modalities m on m.id = w.modality_id
            where w.person_id = pe.id and not w.archived and w.source_missing_at is null
          )
        ) as x
        from public.people pe
        where exists (select 1 from public.workouts w where w.person_id = pe.id and not w.archived and w.source_missing_at is null)
      ) s
    ),
    'durations', (
      select coalesce(jsonb_agg(distinct w.duration_min order by w.duration_min), '[]')
      from public.workouts w where w.duration_min is not null and not w.archived and w.source_missing_at is null
    ),
    'music', (
      select coalesce(jsonb_agg(distinct w.music_genre order by w.music_genre), '[]')
      from public.workouts w where w.music_genre is not null and not w.archived and w.source_missing_at is null
    ),
    'tags', (
      select coalesce(jsonb_object_agg(k.kind, k.items), '{}')
      from (
        select t.kind, jsonb_agg(jsonb_build_object('slug', t.slug, 'label', t.label, 'count', t.n) order by t.n desc, t.label) as items
        from (
          select t.kind, t.slug, t.label, count(*) as n
          from public.tags t
          join public.workout_tags wt on wt.tag_id = t.id
          join public.workouts w on w.id = wt.workout_id and not w.archived and w.source_missing_at is null
          group by t.kind, t.slug, t.label
        ) t
        group by t.kind
      ) k
    ),
    'programs', (
      select coalesce(jsonb_agg(jsonb_build_object('slug', pr.slug, 'name', pr.name) order by pr.name), '[]')
      from public.programs pr
      where pr.source_missing_at is null
    )
  );
$$;
