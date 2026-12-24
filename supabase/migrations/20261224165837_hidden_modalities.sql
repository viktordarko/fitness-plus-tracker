SET local check_function_bodies = off;

ALTER TABLE "public"."profiles"
  ADD COLUMN "hidden_modalities" text[] NOT NULL DEFAULT '{}'::text[];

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
      jsonb_typeof(p -> 'exclude_modalities') is distinct from 'array'
      or m.slug not in (select jsonb_array_elements_text(p -> 'exclude_modalities'))
    )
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

ALTER TABLE "public"."profiles"
  ADD CONSTRAINT "profiles_hidden_modalities_check" CHECK ((cardinality(hidden_modalities) <= 50));

REVOKE ALL ("hidden_modalities") ON TABLE "public"."profiles" FROM "authenticated";

GRANT UPDATE ("hidden_modalities") ON TABLE "public"."profiles" TO "authenticated";
