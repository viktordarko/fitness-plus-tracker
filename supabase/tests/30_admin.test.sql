-- Admin catalog RPCs.
begin;
create extension if not exists pgtap with schema extensions;
-- Don't depend on a synced catalog; rolled back at the end.
truncate public.program_episodes, public.programs, public.workout_tags, public.bulk_action_items, public.bulk_actions,
  public.user_workouts, public.workout_notes, public.comments, public.workouts, public.people, public.tag_aliases,
  public.tags, public.modalities, public.sync_runs cascade;
select plan(47);

-- Seed as the owner (bypasses RLS).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'user@example.test'),
  ('00000000-0000-0000-0000-0000000000cd', 'admin@example.test');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000cd';

insert into public.modalities (id, slug, name) overriding system value values (1, 'strength', 'Strength');
insert into public.tags (id, kind, slug, label) values
  ('00000000-0000-0000-0000-0000000000e1', 'equipment', 'dumbbells', 'Dumbbells'),
  ('00000000-0000-0000-0000-0000000000e2', 'equipment', 'dumbells', 'Dumbells'),
  ('00000000-0000-0000-0000-0000000000e3', 'theme', 'holiday', 'Holiday');
insert into public.tag_aliases (kind, source_value, tag_id) values ('equipment', 'dumbels', '00000000-0000-0000-0000-0000000000e2');

-- A synced row tagged with both spellings, override included.
insert into public.workouts (id, source, source_base, source_table, source_row_id, modality_id, release_date, episode, title,
  synced, synced_hash, overrides)
values ('00000000-0000-0000-0000-000000000201', 'seatable', 'weekly', 't1', 'r1', 1, '2026-11-30', 229, 'Strength with Kyle',
  '{"title": "Strength with Kyle", "tags": {"equipment": ["dumbbells", "dumbells"]}}', 'h1', '{"tags.equipment": ["dumbbells", "dumbells"]}');
insert into public.people (id, slug, display_name) values
  ('00000000-0000-0000-0000-0000000000d1', 'kyle', 'Kyle'),
  ('00000000-0000-0000-0000-0000000000d2', 'kile', 'Kile'),
  ('00000000-0000-0000-0000-0000000000d3', 'gregg', 'Gregg');
insert into public.workout_tags (workout_id, tag_id) values
  ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-0000000000e1'),
  ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-0000000000e2');

-- Regular user
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select throws_ok(
  $$select public.admin_save_workout(null, '{"modality_id": 1, "title": "x"}', '{}', '{}')$$,
  '42501', 'not_admin', 'users cannot save workouts'
);
select throws_ok(
  $$select public.admin_merge_tags('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e1')$$,
  '42501', 'not_admin', 'users cannot merge tags'
);
select throws_ok(
  $$select public.admin_set_search_text('[{"id": "00000000-0000-0000-0000-000000000201", "search_text": "x"}]')$$,
  '42501', 'not_admin', 'users cannot rewrite search text'
);
select throws_ok($$select public.admin_data_issues()$$, '42501', 'not_admin', 'users cannot read data issues');
select throws_ok(
  $$select public.admin_delete_unused_tag('00000000-0000-0000-0000-0000000000e3')$$,
  '42501', 'not_admin', 'users cannot delete tags'
);
select throws_ok(
  $$select public.admin_delete_unused_person('00000000-0000-0000-0000-0000000000d2')$$,
  '42501', 'not_admin', 'users cannot delete people'
);
reset role;

-- Admin
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000cd","role":"authenticated"}';

-- Manual create
create temporary table t_new as
select public.admin_save_workout(
  null,
  '{"modality_id": 1, "title": "Manual one", "episode": 1, "release_date": "2026-12-01", "search_text": "Manual one"}',
  '{"title": "Manual one"}',
  array['00000000-0000-0000-0000-0000000000e3']::uuid[]
) as id;
select is((select source::text from public.workouts where id = (select id from t_new)), 'manual', 'creates a manual row');
select is((select count(*) from public.workout_tags where workout_id = (select id from t_new)), 1::bigint, 'with its tags');

-- Synced row
select throws_ok(
  $$select public.admin_save_workout('00000000-0000-0000-0000-000000000201', '{"modality_id": 1, "title": "Edited"}', '{"title": "Edited"}', '{}', false, now() - interval '1 minute')$$,
  '40001', 'stale_edit', 'an edit based on an older copy is refused'
);
select throws_ok(
  $$select public.admin_save_workout('00000000-0000-0000-0000-000000000201', '{"modality_id": 1, "title": "Edited"}', '{"title": "Edited"}', '{}')$$,
  '40001', 'stale_edit', 'and so is one that does not say which copy it is based on'
);
select throws_ok(
  $$select public.admin_save_workout('00000000-0000-0000-0000-000000000209', '{"modality_id": 1, "title": "x"}', '{}', '{}', false, null)$$,
  'P0002', 'not_found', 'unknown id'
);
select throws_ok(
  $$select public.admin_save_workout(null, '{"modality_id": 1, "title": "x"}', '[]', '{}')$$,
  '22023', 'invalid_overrides', 'overrides must be an object'
);
select lives_ok(
  $$select public.admin_save_workout(
      '00000000-0000-0000-0000-000000000201',
      '{"modality_id": 1, "title": "Edited", "episode": 229, "release_date": "2026-11-30",
        "source": "manual", "source_row_id": "hijack", "synced_hash": "forged", "synced": {}}',
      '{"title": "Edited", "tags.equipment": ["dumbbells", "dumbells"]}',
      array['00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2']::uuid[], false,
      (select updated_at from public.workouts where id = '00000000-0000-0000-0000-000000000201'))$$,
  'saves over the copy it was based on'
);
select is((select title from public.workouts where id = '00000000-0000-0000-0000-000000000201'), 'Edited', 'writes the edit');
select results_eq(
  $$select source::text, source_row_id, synced_hash, synced from public.workouts where id = '00000000-0000-0000-0000-000000000201'$$,
  $$values ('seatable', 'r1', 'h1', '{"title": "Strength with Kyle", "tags": {"equipment": ["dumbbells", "dumbells"]}}'::jsonb)$$,
  'never touches sync identity or synced values, whatever p_columns says'
);

-- Tag merge
select throws_ok(
  $$select public.admin_merge_tags('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e3')$$,
  '22023', 'invalid_merge', 'cannot merge across kinds'
);
select throws_ok(
  $$select public.admin_merge_tags('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e1')$$,
  '22023', 'invalid_merge', 'cannot merge a tag into itself'
);
reset role;
insert into public.sync_runs (trigger, mode) values ('cli', 'apply');
set local role authenticated;
select throws_ok(
  $$select public.admin_merge_tags('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e1')$$,
  '55006', 'sync_running', 'cannot merge while a sync is writing tags'
);
reset role;
set local role authenticated;
select throws_ok(
  $$select public.admin_delete_unused_tag('00000000-0000-0000-0000-0000000000e3')$$,
  '55006', 'sync_running', 'nor delete one'
);
select throws_ok(
  $$select public.admin_delete_unused_person('00000000-0000-0000-0000-0000000000d2')$$,
  '55006', 'sync_running', 'nor delete a person'
);
reset role;
update public.sync_runs set started_at = now() - interval '20 minutes';
set local role authenticated;
select is(
  public.admin_merge_tags('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e1') ->> 'rewritten_overrides',
  '1', 'merges a tag the workout already has alongside the target (no duplicate-link error)'
);
select is(
  (select array_agg(tag_id) from public.workout_tags where workout_id = '00000000-0000-0000-0000-000000000201'),
  array['00000000-0000-0000-0000-0000000000e1']::uuid[], 'one link left, to the surviving tag'
);
select is(
  (select overrides -> 'tags.equipment' from public.workouts where id = '00000000-0000-0000-0000-000000000201'),
  '["dumbbells"]'::jsonb, 'override slugs are rewritten and deduplicated'
);
select results_eq(
  $$select synced #> '{tags,equipment}', synced_hash from public.workouts where id = '00000000-0000-0000-0000-000000000201'$$,
  $$values ('["dumbbells"]'::jsonb, 'h1'::text)$$,
  'synced slugs follow the merge (no phantom tag override on the next save); the hash is left for the sync'
);
select is(
  (select array_agg(source_value order by source_value) from public.tag_aliases where tag_id = '00000000-0000-0000-0000-0000000000e1'),
  array['dumbells', 'dumbels'], 'old spelling and its existing aliases now map to the surviving tag'
);
select is((select count(*) from public.tags where id = '00000000-0000-0000-0000-0000000000e2'), 0::bigint, 'old tag is gone');

-- Unused tags and people: e1 is linked, e4 only named by a source value, and e5 has only an alias.
insert into public.tags (id, kind, slug, label) values
  ('00000000-0000-0000-0000-0000000000e4', 'equipment', 'bench', 'Bench'),
  ('00000000-0000-0000-0000-0000000000e5', 'equipment', 'unused', 'Unused');
insert into public.tag_aliases (kind, source_value, tag_id) values ('equipment', 'unusd', '00000000-0000-0000-0000-0000000000e5');
update public.workouts set synced = jsonb_set(synced, '{tags,equipment}', '["bench"]') where id = '00000000-0000-0000-0000-000000000201';
update public.workouts set person_id = '00000000-0000-0000-0000-0000000000d1' where id = (select id from t_new);
select throws_ok(
  $$select public.admin_delete_unused_tag('00000000-0000-0000-0000-0000000000e1')$$,
  '55006', 'in_use', 'a linked tag cannot be deleted'
);
select throws_ok(
  $$select public.admin_delete_unused_tag('00000000-0000-0000-0000-0000000000e4')$$,
  '55006', 'in_use', 'nor one the source still names'
);
select throws_ok(
  $$select public.admin_delete_unused_tag('00000000-0000-0000-0000-0000000000e5')$$,
  '55006', 'has_aliases', 'nor one that still has aliases'
);
delete from public.tag_aliases where source_value = 'unusd';
select lives_ok(
  $$select public.admin_delete_unused_tag('00000000-0000-0000-0000-0000000000e5')$$, 'an unused tag can'
);
select is(
  (select count(*) from public.tags where id = '00000000-0000-0000-0000-0000000000e5'), 0::bigint, 'and is gone'
);
select throws_ok(
  $$select public.admin_delete_unused_tag('00000000-0000-0000-0000-0000000000e5')$$, 'P0002', 'not_found', 'once'
);
update public.workouts set overrides = overrides || '{"person_slug": "gregg"}' where id = '00000000-0000-0000-0000-000000000201';
select throws_ok(
  $$select public.admin_delete_unused_person('00000000-0000-0000-0000-0000000000d1')$$,
  '55006', 'in_use', 'a person with workouts cannot be deleted'
);
select throws_ok(
  $$select public.admin_delete_unused_person('00000000-0000-0000-0000-0000000000d3')$$,
  '55006', 'in_use', 'nor one an edit names'
);
select lives_ok(
  $$select public.admin_delete_unused_person('00000000-0000-0000-0000-0000000000d2')$$, 'an unused person can'
);
select throws_ok(
  $$select public.admin_delete_unused_person('00000000-0000-0000-0000-0000000000d2')$$, 'P0002', 'not_found', 'once'
);

-- Search text
select is(
  public.admin_set_search_text('[{"id": "00000000-0000-0000-0000-000000000201", "search_text": "Edited\nDumbbells"}]'),
  1, 'rewrites changed search text'
);
select is(
  public.admin_set_search_text('[{"id": "00000000-0000-0000-0000-000000000201", "search_text": "Edited\nDumbbells"}]'),
  0, 'skips rows that already match'
);
select is(
  (select count(*) from public.workouts where search_tsv @@ websearch_to_tsquery('english', 'dumbbells')),
  1::bigint, 'search finds the new text'
);

-- Data issues
insert into public.workouts (source, modality_id, release_date, episode, title) values ('manual', 1, '2026-12-07', 229, 'Strength again');
select is(
  jsonb_array_length(public.admin_data_issues() -> 'episode_reused'), 1, 'flags an episode number used on two dates'
);

-- Workouts that left the source: an admin keeps, hides or deletes them.
reset role;
insert into public.workouts (id, source, source_base, source_table, source_row_id, modality_id, release_date, title, source_missing_at)
select ('00000000-0000-0000-0000-00000000040' || n)::uuid, 'seatable', 'weekly', 't1', 'gone' || n, 1, '2026-12-14', 'Gone ' || n, now()
from generate_series(1, 2) as n;
insert into public.programs (id, slug, name, source) values ('00000000-0000-0000-0000-0000000004a0', 'gone', 'Gone', 'manual');
insert into public.program_episodes (program_id, workout_id, position)
select '00000000-0000-0000-0000-0000000004a0', ('00000000-0000-0000-0000-00000000040' || n)::uuid, n from generate_series(1, 2) as n;
insert into public.workout_tags (workout_id, tag_id)
values ('00000000-0000-0000-0000-000000000402', '00000000-0000-0000-0000-0000000000e1');
insert into public.user_workouts (user_id, workout_id, is_done)
values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000401', true);

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is_empty(
  $$update public.workouts set source_missing_reviewed_at = now() where source_missing_at is not null returning id$$,
  'users cannot decide'
);
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000cd","role":"authenticated"}';
select isnt_empty(
  $$update public.workouts set source_missing_reviewed_at = now() where id = '00000000-0000-0000-0000-000000000401' returning id$$,
  'admins can'
);
select throws_ok(
  $$delete from public.workouts where id = '00000000-0000-0000-0000-000000000401'$$,
  '23503', null, 'a workout in somebody else''s log cannot be deleted'
);
select is(
  (select count(*) from public.program_episodes where workout_id = '00000000-0000-0000-0000-000000000401'), 1::bigint,
  'and stays in its program'
);
select isnt_empty(
  $$delete from public.workouts where id = '00000000-0000-0000-0000-000000000402' returning id$$, 'an unused one can'
);
reset role;
select is_empty(
  $$select 1 from public.workout_tags where workout_id = '00000000-0000-0000-0000-000000000402'$$, 'with its tags'
);
select is_empty(
  $$select 1 from public.program_episodes where workout_id = '00000000-0000-0000-0000-000000000402'$$, 'and its place in a program'
);

select * from finish();
rollback;
