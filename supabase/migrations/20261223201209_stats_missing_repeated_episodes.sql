SET local check_function_bodies = off;

DROP FUNCTION "public"."stats_missing"(jsonb);

CREATE OR REPLACE FUNCTION public.stats_missing (
  p jsonb DEFAULT '{}'::jsonb
)
  RETURNS TABLE (
    modality          text,
    modality_slug     text,
    person            text,
    person_slug       text,
    total             integer,
    done              integer,
    missing           integer,
    missing_ranges    text,
    oldest_missing    date,
    newest_missing    date,
    repeated_episodes integer[]
  )
  LANGUAGE sql
  STABLE
  SET search_path TO ''
  AS $function$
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
$function$;

REVOKE ALL ON FUNCTION "public"."stats_missing"(jsonb) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."stats_missing"(jsonb) TO "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."stats_missing"(jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."stats_missing"(jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."stats_missing"(jsonb) TO "service_role";
