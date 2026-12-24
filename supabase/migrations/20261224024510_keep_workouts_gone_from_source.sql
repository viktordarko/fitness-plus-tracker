SET local check_function_bodies = off;

DROP INDEX "public"."workouts_visible_idx";

ALTER TABLE "public"."program_episodes"
  DROP CONSTRAINT "program_episodes_workout_id_fkey";

ALTER TABLE "public"."workouts"
  ADD COLUMN "source_missing_reviewed_at" timestamp WITH time zone;

CREATE OR REPLACE FUNCTION public.admin_data_issues()
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SET search_path TO ''
  AS $function$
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
        where w.release_kind = 'weekly' and w.episode is not null and not w.archived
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
        where w.release_kind = 'weekly' and w.episode is not null and not w.archived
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
      where m.has_trainer and w.person_id is null and not w.archived
    ),
    'no_details', (
      select count(*) from public.workouts w
      where w.description is null and w.detail_sections = '[]'::jsonb and not w.archived
    ),
    'no_apple_id', (
      select count(*) from public.workouts w where w.apple_id is null and not w.archived
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.filter_options()
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  SET search_path TO ''
  AS $function$
  select jsonb_build_object(
    'modalities', (
      select coalesce(jsonb_agg(jsonb_build_object('slug', m.slug, 'name', m.name, 'kind', m.kind) order by m.sort, m.name), '[]')
      from public.modalities m
      where exists (select 1 from public.workouts w where w.modality_id = m.id and not w.archived)
    ),
    'people', (
      select coalesce(jsonb_agg(x order by x ->> 'name'), '[]')
      from (
        select jsonb_build_object(
          'slug', pe.slug, 'name', pe.display_name, 'role', pe.role, 'status', pe.status,
          'modalities', (
            select jsonb_agg(distinct m.slug)
            from public.workouts w join public.modalities m on m.id = w.modality_id
            where w.person_id = pe.id and not w.archived
          )
        ) as x
        from public.people pe
        where exists (select 1 from public.workouts w where w.person_id = pe.id and not w.archived)
      ) s
    ),
    'durations', (
      select coalesce(jsonb_agg(distinct w.duration_min order by w.duration_min), '[]')
      from public.workouts w where w.duration_min is not null and not w.archived
    ),
    'music', (
      select coalesce(jsonb_agg(distinct w.music_genre order by w.music_genre), '[]')
      from public.workouts w where w.music_genre is not null and not w.archived
    ),
    'tags', (
      select coalesce(jsonb_object_agg(k.kind, k.items), '{}')
      from (
        select t.kind, jsonb_agg(jsonb_build_object('slug', t.slug, 'label', t.label, 'count', t.n) order by t.n desc, t.label) as items
        from (
          select t.kind, t.slug, t.label, count(*) as n
          from public.tags t
          join public.workout_tags wt on wt.tag_id = t.id
          join public.workouts w on w.id = wt.workout_id and not w.archived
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
$function$;

CREATE OR REPLACE FUNCTION public.filter_workouts (
  p jsonb DEFAULT '{}'::jsonb
)
  RETURNS SETOF public.workouts
  LANGUAGE sql
  STABLE
  SET search_path TO ''
  AS $function$
  select w.*
  from public.workouts w
  cross join (
    select coalesce(p ->> 'release_kind', case when p ->> 'program' is null then 'weekly' else 'all' end) as release_kind
  ) k
  join public.modalities m on m.id = w.modality_id
  left join public.people pe on pe.id = w.person_id
  where not w.archived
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
$function$;

CREATE OR REPLACE FUNCTION public.sync_apply_programs (
  p_run_id   bigint,
  p_programs jsonb
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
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
$function$;

ALTER TABLE "public"."program_episodes"
  ADD CONSTRAINT "program_episodes_workout_id_fkey" FOREIGN KEY (workout_id) REFERENCES public.workouts(id) ON DELETE CASCADE;

CREATE INDEX workouts_missing_to_check_idx ON public.workouts USING btree (id)
  WHERE ((source_missing_at IS NOT NULL) AND (source_missing_reviewed_at IS NULL) AND (NOT archived));

CREATE INDEX workouts_visible_idx ON public.workouts USING btree (modality_id, release_kind)
  WHERE (NOT archived);
