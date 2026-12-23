-- Sync: release apple_ids that move between workouts before a batch is written (see lib/sync/apply.ts).
-- apple_id is unique and checked row by row inside sync_apply_workouts, so a swap (A: X->Y, B: Y->X) or a move whose
-- new owner is written first failed the whole batch, and every later sync failed at the same point.

create or replace function public.sync_release_apple_ids(p_ids uuid[])
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_released integer;
begin
  update public.workouts
  set apple_id = null
  where id = any (p_ids) and apple_id is not null;
  get diagnostics v_released = row_count;
  return v_released;
end;
$$;

revoke execute on function public.sync_release_apple_ids(uuid[]) from public, anon, authenticated;
grant execute on function public.sync_release_apple_ids(uuid[]) to service_role;
