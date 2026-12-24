SET local check_function_bodies = off;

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

    -- Episodes added by hand stay until the source lists as many.
    delete from public.program_episodes pe using public.workouts w
    where pe.program_id = v_id and w.id = pe.workout_id
      and (
        w.source = 'seatable'
        or jsonb_array_length(coalesce(v_program -> 'episodes', '[]'))
          >= (select count(*) from public.program_episodes where program_id = v_id)
      );
    insert into public.program_episodes (program_id, workout_id, position, week, week_theme)
    select v_id, (e ->> 'workout_id')::uuid, (e ->> 'position')::smallint, (e ->> 'week')::smallint, e ->> 'week_theme'
    from jsonb_array_elements(coalesce(v_program -> 'episodes', '[]')) as e;
    -- The source numbers only the episodes it lists, so a mixed program is numbered again.
    if exists (
      select 1 from public.program_episodes pe join public.workouts w on w.id = pe.workout_id
      where pe.program_id = v_id and w.source <> 'seatable'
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
