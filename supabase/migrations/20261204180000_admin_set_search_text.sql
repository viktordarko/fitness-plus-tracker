-- Writes recomputed search text (built in TypeScript by lib/sync/rows.ts buildSearchText) for many workouts at once.
-- Used after renaming a person or tag, or merging tags, so search finds the new names without waiting for a sync.
create or replace function public.admin_set_search_text(p_rows jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not (select public.is_admin()) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  update public.workouts w
  set search_text = r.search_text
  from jsonb_to_recordset(p_rows) as r(id uuid, search_text text)
  where w.id = r.id and r.search_text is not null and w.search_text is distinct from r.search_text;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.admin_set_search_text(jsonb) from public, anon;
grant execute on function public.admin_set_search_text(jsonb) to authenticated;
