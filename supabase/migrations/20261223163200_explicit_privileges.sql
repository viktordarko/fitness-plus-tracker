-- Every privilege the API roles need, granted by name. Supabase projects created since mid-2026 grant them nothing by
-- default, older ones grant them everything; after this migration both kinds end up the same.

-- Function privileges. Postgres lets PUBLIC run every new function, and Supabase projects differ in what they grant the
-- API roles on top, so each function is spelled out. Trigger functions need no grant: firing them checks none.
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

-- Table privileges, spelled out because new Supabase projects no longer grant them to the API roles by default. RLS
-- decides which rows; these decide which operations. anon gets nothing: every page that reads data needs a sign-in.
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
-- RLS lets users update their own profile row, so only display_name is writable and nobody can change their own role.
grant update (display_name) on table public.profiles to authenticated;
