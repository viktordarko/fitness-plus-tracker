-- Row-level security and grants.
begin;
create extension if not exists pgtap with schema extensions;
-- Don't depend on a synced catalog; rolled back at the end.
truncate public.program_episodes, public.programs, public.workout_tags, public.bulk_action_items, public.bulk_actions,
  public.user_workouts, public.workout_notes, public.comments, public.workouts, public.people, public.tag_aliases,
  public.tags, public.modalities, public.sync_runs cascade;
select plan(50);

-- Seed as the owner (bypasses RLS).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'b@example.test'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@example.test');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000ad';

insert into public.modalities (slug, name) values ('strength', 'Strength');
insert into public.workouts (id, source, modality_id, release_date, episode, title)
select ('00000000-0000-0000-0000-00000000000' || i)::uuid, 'manual', m.id, date '2026-01-05' + i * 7, i, 'Strength ' || i
from public.modalities m, generate_series(1, 3) as i;

select is((select count(*) from public.profiles where id::text like '00000000-0000-0000-0000-0000000000%'), 3::bigint, 'signup trigger creates a profile per user');
select is((select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'), 'a', 'display name defaults to the email local part');

-- Privileges: a table or function added without its own grants fails here.
select is_empty(
  $$select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity$$,
  'every table has row-level security'
);
select set_eq(
  $$select c.relname || ' ' || p.priv from pg_class c
    cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) as p(priv)
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and has_table_privilege('anon', c.oid, p.priv)$$,
  array['modalities select', 'people select', 'tags select', 'workouts select', 'workout_tags select',
    'programs select', 'program_episodes select'],
  'anon can read the catalog tables, nothing else'
);
select set_eq(
  $$select c.relname || '.' || a.attname from pg_attribute a join pg_class c on c.oid = a.attrelid
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
      and not has_table_privilege('anon', c.oid, 'select')
      and has_column_privilege('anon', c.oid, a.attnum, 'select, insert, update, references')$$,
  array['user_workouts.user_id', 'user_workouts.workout_id', 'user_workouts.is_done', 'user_workouts.done_on',
    'user_workouts.difficulty', 'user_workouts.thumb', 'workout_notes.user_id', 'workout_notes.workout_id'],
  'anon has the personal columns the read functions join, never a note''s text'
);
select set_eq(
  $$select p.proname::text from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')$$,
  array['filter_workouts', 'search_workouts', 'count_workouts', 'filter_options', 'stats_completion', 'stats_missing',
    'stats_release_weeks', 'stats_summary'],
  'anon can run the read functions only'
);
select is_empty(
  $$select c.relname, p.priv from pg_class c
    cross join unnest(array['truncate', 'references', 'trigger']) as p(priv)
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and has_table_privilege('authenticated', c.oid, p.priv)$$,
  'users have row privileges only (truncate would bypass row-level security)'
);
select set_eq(
  $$select a.attname::text from pg_attribute a
    where a.attrelid = 'public.profiles'::regclass and a.attnum > 0 and not a.attisdropped
      and has_column_privilege('authenticated', a.attrelid, a.attnum, 'update')$$,
  array['display_name', 'hidden_modalities'], 'their name and hidden modalities are the only profile columns users can write'
);
select is_empty(
  $$select c.relname, p.priv from pg_class c
    cross join unnest(array['select', 'insert', 'update', 'delete']) as p(priv)
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and not has_table_privilege('service_role', c.oid, p.priv)$$,
  'the service role can read and write every table'
);
select set_eq(
  $$select p.proname::text from pg_proc p
    where p.pronamespace = 'public'::regnamespace and not has_function_privilege('authenticated', p.oid, 'execute')$$,
  array['set_updated_at', 'handle_new_user', 'comments_enforce_moderation', 'ping', 'sync_apply_workouts',
    'sync_apply_programs', 'sync_release_apple_ids'],
  'users can run everything except trigger functions, the health check and the sync'
);

-- Anonymous, with someone's tick and note there to be seen
insert into public.user_workouts (user_id, workout_id, is_done)
values ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000003', true);
insert into public.workout_notes (user_id, workout_id, body)
values ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000003', 'secret');
set local role anon;
select is((select count(*) from public.workouts), 3::bigint, 'anon reads the catalog');
select is(
  (select count(*) from public.search_workouts() s where not s.is_done and not s.has_note),
  3::bigint, 'anon searches it, with nothing done or noted'
);
select is((select (public.stats_summary() ->> 'done')::integer), 0, 'anon stats have nothing done');
select is((select count(*) from public.user_workouts), 0::bigint, 'anon sees no tracking rows');
select is((select count(workout_id) from public.workout_notes), 0::bigint, 'anon sees no notes');
select throws_ok($$select body from public.workout_notes$$, '42501', null, 'anon cannot ask for a note''s text');
select throws_ok($$select 1 from public.profiles$$, '42501', null, 'anon cannot read profiles');
select throws_ok($$select 1 from public.workout_source_raw$$, '42501', null, 'anon cannot read the raw source rows');
select throws_ok($$update public.workouts set title = 'hacked'$$, '42501', null, 'anon cannot edit the catalog');
select throws_ok(
  $$select public.set_workout_done('00000000-0000-0000-0000-000000000001', true)$$,
  '42501', null, 'anon cannot track'
);
reset role;
delete from public.user_workouts;
delete from public.workout_notes;

-- User A
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

select is((select count(*) from public.workouts), 3::bigint, 'users read the catalog');
select throws_ok(
  $$insert into public.workouts (source, modality_id, title) select 'manual', id, 'x' from public.modalities limit 1$$,
  '42501', null, 'users cannot add catalog rows'
);
select is_empty(
  $$update public.workouts set title = 'hacked' returning id$$,
  'users cannot edit catalog rows'
);
select throws_ok(
  $$insert into public.tags (kind, slug, label) values ('theme', 'x', 'X')$$,
  '42501', null, 'users cannot add tags'
);
select is_empty($$delete from public.workouts returning id$$, 'users cannot delete catalog rows');
select is_empty($$update public.modalities set name = 'hacked' returning id$$, 'users cannot rename modalities');
select throws_ok(
  $$select 1 from public.workout_source_raw$$,
  '42501', null, 'users cannot read the raw source rows'
);
select throws_ok(
  $$update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a1'$$,
  '42501', null, 'users cannot change their own role'
);
select lives_ok(
  $$update public.profiles set display_name = 'Alex' where id = '00000000-0000-0000-0000-0000000000a1'$$,
  'users can rename themselves'
);
select results_eq(
  $$update public.profiles set hidden_modalities = '{dance,yoga}' where id = '00000000-0000-0000-0000-0000000000a1'
    returning hidden_modalities$$,
  $$values ('{dance,yoga}'::text[])$$, 'users can hide modalities'
);
select throws_ok(
  $$update public.profiles set hidden_modalities = array_fill('yoga'::text, array[51])$$,
  '23514', null, 'but not an endless list of them'
);
select is_empty(
  $$update public.profiles set hidden_modalities = '{}' where id = '00000000-0000-0000-0000-0000000000b2' returning id$$,
  'nor for someone else'
);
select is((select count(*) from public.profiles), 1::bigint, 'users only see their own profile');

insert into public.workout_notes (workout_id, body) values ('00000000-0000-0000-0000-000000000001', 'felt strong');
insert into public.user_workouts (workout_id, is_done, done_on) values ('00000000-0000-0000-0000-000000000001', true, '2026-02-01');
insert into public.comments (workout_id, body, status) values ('00000000-0000-0000-0000-000000000001', 'Great one', 'published');
select is((select status::text from public.comments), 'pending', 'new comments are forced to pending');

select throws_ok(
  $$insert into public.user_workouts (user_id, workout_id, is_done) values ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000002', true)$$,
  '42501', null, 'users cannot write tracking rows for someone else'
);
select throws_ok(
  $$select public.sync_apply_workouts(1, '[]'::jsonb)$$,
  '42501', null, 'sync RPC is service-role only'
);
select throws_ok(
  $$select public.sync_apply_programs(1, '[]'::jsonb)$$,
  '42501', null, 'the programs RPC is service-role only'
);
select throws_ok($$select public.ping()$$, '42501', null, 'the health check is service-role only');
select is((select count(*) from public.sync_runs), 0::bigint, 'users cannot read sync runs');
reset role;

-- User B
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select is((select count(*) from public.workout_notes), 0::bigint, 'notes are private');
select is((select count(*) from public.user_workouts), 0::bigint, 'tracking is private');
select is((select count(*) from public.comments), 0::bigint, 'pending comments are hidden from others');
reset role;

-- Admin
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select is((select count(*) from public.workout_notes), 0::bigint, 'admins cannot read other users'' notes');
update public.comments set status = 'published';
select lives_ok(
  $$update public.workouts set title = 'Strength 1 (fixed)' where episode = 1$$,
  'admins edit the catalog'
);
select throws_ok(
  $$select 1 from public.workout_source_raw$$,
  '42501', null, 'admins cannot read the raw source rows either'
);
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select is((select count(*) from public.comments), 1::bigint, 'published comments are visible to everyone signed in');
select is_empty($$update public.comments set body = 'hacked' returning id$$, 'users cannot edit someone else''s comment');
select is_empty($$delete from public.comments returning id$$, 'users cannot delete someone else''s comment');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$update public.comments set workout_id = '00000000-0000-0000-0000-000000000002'$$,
  '42501', 'comment_fields_immutable', 'an approved comment cannot be moved to another workout'
);
update public.comments set body = 'Great one, edited';
select is((select status::text from public.comments), 'pending', 'editing a comment sends it back to moderation');
reset role;

select * from finish();
rollback;
