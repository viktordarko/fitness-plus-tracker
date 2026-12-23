-- Admin catalog editing. SECURITY INVOKER: RLS already limits catalog writes to admins; the explicit check gives a clear error.

-- Saves one workout's effective columns, overrides and tags in one transaction.
-- p_columns uses workouts column names (lib/sync/rows.ts WorkoutColumns minus tag_ids).
-- Existing rows: p_expected_synced_hash must match, so an edit based on stale source values (a sync landed while the
-- form was open) is refused instead of silently overwriting the new source values.
create or replace function public.admin_save_workout(
  p_id uuid,
  p_columns jsonb,
  p_overrides jsonb,
  p_tag_ids uuid[],
  p_archived boolean default false,
  p_expected_synced_hash text default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
  r public.workouts;
begin
  if not (select public.is_admin()) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if jsonb_typeof(p_overrides) is distinct from 'object' then
    raise exception 'invalid_overrides' using errcode = '22023';
  end if;
  r := jsonb_populate_record(null::public.workouts, p_columns);

  if p_id is null then
    insert into public.workouts (
      source, modality_id, person_id, release_kind, release_date, episode, title, duration_min, exact_duration_ms,
      music_genre, description, format_summary, detail_sections, dumbbell_count, prenatal, playlist_url, link_url,
      apple_id, artwork_url, source_notes, attrs, search_text, overrides, archived
    ) values (
      'manual', r.modality_id, r.person_id, coalesce(r.release_kind, 'weekly'), r.release_date, r.episode, r.title,
      r.duration_min, r.exact_duration_ms, r.music_genre, r.description, r.format_summary, coalesce(r.detail_sections, '[]'),
      r.dumbbell_count, coalesce(r.prenatal, false), r.playlist_url, r.link_url, r.apple_id, r.artwork_url,
      r.source_notes, coalesce(r.attrs, '{}'), coalesce(r.search_text, ''), p_overrides, coalesce(p_archived, false)
    )
    returning id into v_id;
  else
    if not exists (select 1 from public.workouts where id = p_id) then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    update public.workouts w set
      modality_id = r.modality_id,
      person_id = r.person_id,
      release_kind = coalesce(r.release_kind, w.release_kind),
      release_date = r.release_date,
      episode = r.episode,
      title = r.title,
      duration_min = r.duration_min,
      exact_duration_ms = r.exact_duration_ms,
      music_genre = r.music_genre,
      description = r.description,
      format_summary = r.format_summary,
      detail_sections = coalesce(r.detail_sections, '[]'),
      dumbbell_count = r.dumbbell_count,
      prenatal = coalesce(r.prenatal, false),
      playlist_url = r.playlist_url,
      link_url = r.link_url,
      apple_id = r.apple_id,
      artwork_url = r.artwork_url,
      source_notes = r.source_notes,
      attrs = coalesce(r.attrs, '{}'),
      search_text = coalesce(r.search_text, ''),
      overrides = p_overrides,
      archived = coalesce(p_archived, false)
    where w.id = p_id and w.synced_hash is not distinct from p_expected_synced_hash
    returning w.id into v_id;
    if v_id is null then
      raise exception 'stale_edit' using errcode = '40001';
    end if;
  end if;

  delete from public.workout_tags where workout_id = v_id;
  insert into public.workout_tags (workout_id, tag_id)
  select distinct v_id, t from unnest(coalesce(p_tag_ids, '{}')) as t;

  return v_id;
end;
$$;

revoke execute on function public.admin_save_workout(uuid, jsonb, jsonb, uuid[], boolean, text) from public, anon;
grant execute on function public.admin_save_workout(uuid, jsonb, jsonb, uuid[], boolean, text) to authenticated;
