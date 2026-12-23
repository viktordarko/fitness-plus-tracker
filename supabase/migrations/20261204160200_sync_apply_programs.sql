
-- Upserts synced programs and replaces their episode lists in one transaction.
-- p_programs: [{ source_table, slug, name, modality_id, synced, episodes: [{ workout_id, position, week, week_theme }] }]
-- Programs of the base that are no longer in the export are marked missing (never deleted).
create or replace function public.sync_apply_programs(p_run_id bigint, p_programs jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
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

    delete from public.program_episodes where program_id = v_id;
    insert into public.program_episodes (program_id, workout_id, position, week, week_theme)
    select v_id, (e ->> 'workout_id')::uuid, (e ->> 'position')::smallint, (e ->> 'week')::smallint, e ->> 'week_theme'
    from jsonb_array_elements(coalesce(v_program -> 'episodes', '[]')) as e;

    v_programs := v_programs + 1;
    v_episodes := v_episodes + jsonb_array_length(coalesce(v_program -> 'episodes', '[]'));
  end loop;

  update public.programs
  set source_missing_at = now(), updated_at = now()
  where source = 'seatable' and source_missing_at is null and not (source_table = any (v_tables));
  get diagnostics v_missing = row_count;

  return jsonb_build_object('programs', v_programs, 'episodes', v_episodes, 'marked_missing', v_missing);
end;
$$;

revoke execute on function public.sync_apply_programs(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.sync_apply_programs(bigint, jsonb) to service_role;
