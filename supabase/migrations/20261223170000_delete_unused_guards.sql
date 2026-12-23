-- Deleting an unused tag or person is refused while a sync is writing, and a tag keeps its aliases until they are removed
-- by hand. Privileges stay as granted: the signatures don't change.

-- Deletes a tag nothing uses: no workout links, no source value or admin override naming it (the sync would only create
-- it again), and no aliases, which record merges and would be lost with it. The row lock keeps a link from being added
-- between the check and the delete. Refused during a sync, which may be about to link a tag it just created.
create or replace function public.admin_delete_unused_tag(p_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_tag public.tags;
begin
  if not (select public.is_admin()) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.sync_runs s
    where s.status = 'running' and s.mode = 'apply' and s.started_at > now() - interval '15 minutes'
  ) then
    raise exception 'sync_running' using errcode = '55006';
  end if;
  select * into v_tag from public.tags where id = p_id for update;
  if v_tag.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.workout_tags wt where wt.tag_id = p_id)
    or exists (
      select 1 from public.workouts w
      where w.overrides -> ('tags.' || v_tag.kind::text) ? v_tag.slug
        or w.synced #> array['tags', v_tag.kind::text] ? v_tag.slug
    )
  then
    raise exception 'in_use' using errcode = '55006';
  end if;
  if exists (select 1 from public.tag_aliases a where a.tag_id = p_id) then
    raise exception 'has_aliases' using errcode = '55006';
  end if;
  delete from public.tags where id = p_id;
end;
$$;

-- The same for a person: for example one a sync created from a misspelled name that the source has since corrected.
create or replace function public.admin_delete_unused_person(p_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_person public.people;
begin
  if not (select public.is_admin()) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.sync_runs s
    where s.status = 'running' and s.mode = 'apply' and s.started_at > now() - interval '15 minutes'
  ) then
    raise exception 'sync_running' using errcode = '55006';
  end if;
  select * into v_person from public.people where id = p_id for update;
  if v_person.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from public.workouts w
    where w.person_id = p_id
      or w.overrides ->> 'person_slug' = v_person.slug
      or w.synced ->> 'person_slug' = v_person.slug
  ) then
    raise exception 'in_use' using errcode = '55006';
  end if;
  delete from public.people where id = p_id;
end;
$$;
