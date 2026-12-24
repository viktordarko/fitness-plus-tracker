-- Row Level Security. Catalog: everyone reads, admins write. Personal data: owner only, admins included.
-- The sync uses the service role, which bypasses RLS.

alter table public.profiles enable row level security;
alter table public.modalities enable row level security;
alter table public.people enable row level security;
alter table public.tags enable row level security;
alter table public.tag_aliases enable row level security;
alter table public.workouts enable row level security;
-- No policies: service role only.
alter table public.workout_source_raw enable row level security;
alter table public.workout_tags enable row level security;
alter table public.programs enable row level security;
alter table public.program_episodes enable row level security;
alter table public.sync_runs enable row level security;
alter table public.user_workouts enable row level security;
alter table public.workout_notes enable row level security;
alter table public.comments enable row level security;
alter table public.bulk_actions enable row level security;
alter table public.bulk_action_items enable row level security;

-- profiles
create policy "profiles: read own or admin" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- catalog tables
create policy "modalities: read" on public.modalities for select to anon, authenticated using (true);
create policy "modalities: admin insert" on public.modalities for insert to authenticated with check ((select public.is_admin()));
create policy "modalities: admin update" on public.modalities for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "modalities: admin delete" on public.modalities for delete to authenticated using ((select public.is_admin()));

create policy "people: read" on public.people for select to anon, authenticated using (true);
create policy "people: admin insert" on public.people for insert to authenticated with check ((select public.is_admin()));
create policy "people: admin update" on public.people for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "people: admin delete" on public.people for delete to authenticated using ((select public.is_admin()));

create policy "tags: read" on public.tags for select to anon, authenticated using (true);
create policy "tags: admin insert" on public.tags for insert to authenticated with check ((select public.is_admin()));
create policy "tags: admin update" on public.tags for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "tags: admin delete" on public.tags for delete to authenticated using ((select public.is_admin()));

create policy "tag_aliases: read" on public.tag_aliases for select to authenticated using (true);
create policy "tag_aliases: admin insert" on public.tag_aliases for insert to authenticated with check ((select public.is_admin()));
create policy "tag_aliases: admin update" on public.tag_aliases for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "tag_aliases: admin delete" on public.tag_aliases for delete to authenticated using ((select public.is_admin()));

create policy "workouts: read" on public.workouts for select to anon, authenticated using (true);
create policy "workouts: admin insert" on public.workouts for insert to authenticated with check ((select public.is_admin()));
create policy "workouts: admin update" on public.workouts for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "workouts: admin delete" on public.workouts for delete to authenticated using ((select public.is_admin()));

create policy "workout_tags: read" on public.workout_tags for select to anon, authenticated using (true);
create policy "workout_tags: admin insert" on public.workout_tags for insert to authenticated with check ((select public.is_admin()));
create policy "workout_tags: admin update" on public.workout_tags for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "workout_tags: admin delete" on public.workout_tags for delete to authenticated using ((select public.is_admin()));

create policy "programs: read" on public.programs for select to anon, authenticated using (true);
create policy "programs: admin insert" on public.programs for insert to authenticated with check ((select public.is_admin()));
create policy "programs: admin update" on public.programs for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "programs: admin delete" on public.programs for delete to authenticated using ((select public.is_admin()));

create policy "program_episodes: read" on public.program_episodes for select to anon, authenticated using (true);
create policy "program_episodes: admin insert" on public.program_episodes for insert to authenticated with check ((select public.is_admin()));
create policy "program_episodes: admin update" on public.program_episodes for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "program_episodes: admin delete" on public.program_episodes for delete to authenticated using ((select public.is_admin()));

-- sync audit: only the service role writes
create policy "sync_runs: admin read" on public.sync_runs for select to authenticated using ((select public.is_admin()));

-- personal data: owner only
create policy "user_workouts: own" on public.user_workouts for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "workout_notes: own" on public.workout_notes for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "bulk_actions: own" on public.bulk_actions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "bulk_action_items: own" on public.bulk_action_items for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- comments
create policy "comments: read" on public.comments for select to authenticated
  using (status = 'published' or user_id = (select auth.uid()) or (select public.is_admin()));

create policy "comments: insert own" on public.comments for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "comments: update own or admin" on public.comments for update to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()))
  with check (user_id = (select auth.uid()) or (select public.is_admin()));

create policy "comments: delete own or admin" on public.comments for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- Function privileges, spelled out because Postgres lets PUBLIC run every new function. Triggers need no grant.
revoke execute on function
  public.set_updated_at(), public.comments_enforce_moderation(), public.handle_new_user()
from public, anon, authenticated, service_role;

revoke execute on function
  public.is_admin(),
  public.filter_workouts(jsonb), public.search_workouts(jsonb, date, uuid, integer), public.count_workouts(jsonb),
  public.filter_options(),
  public.set_workout_done(uuid, boolean, date, boolean),
  public.bulk_set_done(jsonb, public.bulk_op, date, boolean, uuid, integer), public.undo_bulk_action(bigint),
  public.save_workout_note(uuid, text, timestamptz),
  public.stats_completion(text, jsonb), public.stats_missing(jsonb), public.stats_release_weeks(date, date, jsonb),
  public.stats_idle_periods(jsonb, integer), public.stats_summary(date)
from public, anon;
grant execute on function
  public.is_admin(),
  public.filter_workouts(jsonb), public.search_workouts(jsonb, date, uuid, integer), public.count_workouts(jsonb),
  public.filter_options(),
  public.set_workout_done(uuid, boolean, date, boolean),
  public.bulk_set_done(jsonb, public.bulk_op, date, boolean, uuid, integer), public.undo_bulk_action(bigint),
  public.save_workout_note(uuid, text, timestamptz),
  public.stats_completion(text, jsonb), public.stats_missing(jsonb), public.stats_release_weeks(date, date, jsonb),
  public.stats_idle_periods(jsonb, integer), public.stats_summary(date)
to authenticated, service_role;

-- What signed-out pages read.
grant execute on function
  public.filter_workouts(jsonb), public.search_workouts(jsonb, date, uuid, integer), public.count_workouts(jsonb),
  public.filter_options(),
  public.stats_completion(text, jsonb), public.stats_missing(jsonb), public.stats_release_weeks(date, date, jsonb),
  public.stats_summary(date)
to anon;

revoke execute on function public.sync_apply_workouts(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.sync_apply_workouts(bigint, jsonb) to service_role;
revoke execute on function public.sync_apply_programs(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.sync_apply_programs(bigint, jsonb) to service_role;
revoke execute on function public.sync_release_apple_ids(uuid[]) from public, anon, authenticated;
grant execute on function public.sync_release_apple_ids(uuid[]) to service_role;

revoke execute on function public.ping() from public, anon, authenticated;
grant execute on function public.ping() to service_role;

revoke execute on function public.admin_save_workout(uuid, jsonb, jsonb, uuid[], boolean, timestamptz) from public, anon, service_role;
grant execute on function public.admin_save_workout(uuid, jsonb, jsonb, uuid[], boolean, timestamptz) to authenticated;
revoke execute on function public.admin_merge_tags(uuid, uuid) from public, anon, service_role;
grant execute on function public.admin_merge_tags(uuid, uuid) to authenticated;
revoke execute on function public.admin_data_issues() from public, anon, service_role;
grant execute on function public.admin_data_issues() to authenticated;
revoke execute on function public.admin_set_search_text(jsonb) from public, anon, service_role;
grant execute on function public.admin_set_search_text(jsonb) to authenticated;
revoke execute on function public.admin_delete_unused_tag(uuid) from public, anon, service_role;
grant execute on function public.admin_delete_unused_tag(uuid) to authenticated;
revoke execute on function public.admin_delete_unused_person(uuid) from public, anon, service_role;
grant execute on function public.admin_delete_unused_person(uuid) to authenticated;

-- Table privileges, spelled out because new Supabase projects grant none by default.
-- Never "grant ... on all tables": it would let users update profiles.role.
revoke all on table
  public.profiles, public.modalities, public.people, public.tags, public.tag_aliases, public.workouts,
  public.workout_source_raw, public.workout_tags, public.programs, public.program_episodes, public.sync_runs,
  public.user_workouts, public.workout_notes, public.comments, public.bulk_actions, public.bulk_action_items
from anon, authenticated, service_role;
revoke all on sequence public.modalities_id_seq, public.sync_runs_id_seq, public.bulk_actions_id_seq
from anon, authenticated, service_role;

grant select, insert, update, delete on table
  public.profiles, public.modalities, public.people, public.tags, public.tag_aliases, public.workouts,
  public.workout_source_raw, public.workout_tags, public.programs, public.program_episodes, public.sync_runs,
  public.user_workouts, public.workout_notes, public.comments, public.bulk_actions, public.bulk_action_items
to service_role;
grant usage, select on sequence public.modalities_id_seq, public.sync_runs_id_seq, public.bulk_actions_id_seq
to service_role;

grant select on table public.profiles, public.sync_runs to authenticated;
grant select, insert, update, delete on table
  public.modalities, public.people, public.tags, public.tag_aliases, public.workouts, public.workout_tags,
  public.programs, public.program_episodes,
  public.user_workouts, public.workout_notes, public.comments, public.bulk_actions, public.bulk_action_items
to authenticated;
-- Not the whole row: nobody may change their own role.
grant update (display_name, hidden_modalities) on table public.profiles to authenticated;

grant select on table
  public.modalities, public.people, public.tags, public.workouts, public.workout_tags, public.programs,
  public.program_episodes
to anon;
-- The read functions join these. No policy covers anon, so it gets no rows; note bodies aren't even granted.
grant select (user_id, workout_id, is_done, done_on, difficulty, thumb) on table public.user_workouts to anon;
grant select (user_id, workout_id) on table public.workout_notes to anon;
