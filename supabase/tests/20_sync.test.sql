-- Sync RPCs.
begin;
create extension if not exists pgtap with schema extensions;
-- Don't depend on a synced catalog; rolled back at the end.
truncate public.program_episodes, public.programs, public.workout_tags, public.bulk_action_items, public.bulk_actions,
  public.user_workouts, public.workout_notes, public.comments, public.workouts, public.people, public.tag_aliases,
  public.tags, public.modalities, public.sync_runs cascade;
select plan(30);

insert into public.modalities (slug, name) values ('strength', 'Strength');
insert into public.tags (id, kind, slug, label) values
  ('00000000-0000-0000-0000-0000000000f1', 'theme', 'holiday', 'Holiday'),
  ('00000000-0000-0000-0000-0000000000f2', 'move', 'squat', 'Squat');
insert into public.sync_runs (trigger, mode) values ('cli', 'apply');

create temporary table t_ctx as
select (select id from public.sync_runs) as run_id, (select id from public.modalities) as modality_id;

create or replace function pg_temp.row_json(p_title text, p_overrides jsonb, p_tags jsonb)
returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'id', '00000000-0000-0000-0000-000000000101',
    'source', 'seatable', 'source_base', 'weekly', 'source_table', 't1', 'source_row_id', 'r1',
    'modality_id', (select modality_id from t_ctx), 'release_kind', 'weekly', 'release_date', '2026-11-30',
    'episode', 300, 'title', p_title, 'synced', jsonb_build_object('title', p_title), 'synced_hash', md5(p_title),
    'expected_overrides', p_overrides, 'search_text', p_title, 'tag_ids', p_tags,
    'source_raw', jsonb_build_object('Name', p_title)
  ));
$$;

select is(
  public.sync_apply_workouts((select run_id from t_ctx), pg_temp.row_json('Strength with Kyle', '{}', '["00000000-0000-0000-0000-0000000000f1"]')) ->> 'written',
  '1', 'inserts a new row'
);
select is((select count(*) from public.workout_tags), 1::bigint, 'writes its tags');
select is(
  (select raw from public.workout_source_raw), '{"Name": "Strength with Kyle"}'::jsonb, 'keeps the raw source row apart'
);

-- Admin edits the title after the sync planned its next write.
update public.workouts set title = 'Admin title', overrides = '{"title": "Admin title"}';

select is(
  public.sync_apply_workouts((select run_id from t_ctx), pg_temp.row_json('Strength with Kyle v2', '{}', '["00000000-0000-0000-0000-0000000000f2"]')) ->> 'skipped_override_changed',
  '1', 'a row whose overrides changed since planning is skipped'
);
select is((select title from public.workouts), 'Admin title', 'the admin edit survives');
select is(
  (select raw from public.workout_source_raw), '{"Name": "Strength with Kyle"}'::jsonb, 'a skipped row keeps its raw row'
);
select is((select tag_id::text from public.workout_tags), '00000000-0000-0000-0000-0000000000f1', 'skipped rows keep their tags');

select is(
  public.sync_apply_workouts((select run_id from t_ctx), pg_temp.row_json('Admin title', '{"title": "Admin title"}', '["00000000-0000-0000-0000-0000000000f2"]')) ->> 'written',
  '1', 'a plan made with the current overrides is applied'
);
select is((select synced ->> 'title' from public.workouts), 'Admin title', 'synced snapshot updated');
select is((select overrides from public.workouts), '{"title": "Admin title"}'::jsonb, 'sync never changes overrides');
select is(
  (select raw from public.workout_source_raw), '{"Name": "Admin title"}'::jsonb, 'a written row updates its raw row'
);
select is(
  public.sync_apply_workouts((select run_id from t_ctx), pg_temp.row_json('Admin title', '{"title": "Admin title"}',
    '["00000000-0000-0000-0000-0000000000f2", "00000000-0000-0000-0000-0000000000f9"]')) ->> 'written',
  '1', 'a tag merged away since the plan does not fail the batch'
);
select is(
  (select array_agg(tag_id::text) from public.workout_tags), array['00000000-0000-0000-0000-0000000000f2'],
  'the tags that still exist are written'
);

select is(
  public.sync_apply_programs((select run_id from t_ctx), jsonb_build_array(jsonb_build_object(
    'source_table', 'p1', 'slug', 'three-weeks', 'name', 'Three Weeks', 'modality_id', (select modality_id from t_ctx),
    'episodes', jsonb_build_array(jsonb_build_object('workout_id', '00000000-0000-0000-0000-000000000101', 'position', 1, 'week', 1, 'week_theme', 'Foundations'))
  ))) ->> 'episodes',
  '1', 'programs and their episodes are written'
);

insert into public.workouts (id, source, source_base, source_table, modality_id, release_kind, episode, title)
select '00000000-0000-0000-0000-000000000301', 'manual', 'programs', 'p1', modality_id, 'program', 2, 'Added by hand' from t_ctx;
insert into public.program_episodes (program_id, workout_id, position)
select id, '00000000-0000-0000-0000-000000000301', 2 from public.programs;
create or replace function pg_temp.sync_program(p_episodes jsonb)
returns text[] language plpgsql as $$
begin
  perform public.sync_apply_programs((select run_id from t_ctx), jsonb_build_array(jsonb_build_object(
    'source_table', 'p1', 'slug', 'three-weeks', 'name', 'Three Weeks', 'modality_id', (select modality_id from t_ctx),
    'episodes', p_episodes
  )));
  return array(select w.title from public.program_episodes pe join public.workouts w on w.id = pe.workout_id order by pe.position);
end;
$$;
select is(
  pg_temp.sync_program('[]'), array['Added by hand'],
  'without episodes in the source, a program keeps those added by hand and loses the synced ones'
);
insert into public.workouts (id, source, modality_id, release_kind, episode, title)
select '00000000-0000-0000-0000-000000000302', 'manual', modality_id, 'program', 1, 'First by hand' from t_ctx;
insert into public.program_episodes (program_id, workout_id, position)
select id, '00000000-0000-0000-0000-000000000302', 1 from public.programs;
select is(
  pg_temp.sync_program('[{"workout_id": "00000000-0000-0000-0000-000000000101", "position": 1}]'),
  array['First by hand', 'Added by hand', 'Admin title'],
  'when the source lists only some episodes, those added by hand stay, ordered by episode'
);
delete from public.program_episodes where workout_id = '00000000-0000-0000-0000-000000000302';
update public.workouts set source = 'seatable', source_base = 'programs', source_table = 'p1', source_row_id = 'r302'
where id = '00000000-0000-0000-0000-000000000302';
select is(
  pg_temp.sync_program('[{"workout_id": "00000000-0000-0000-0000-000000000101", "position": 1}, {"workout_id": "00000000-0000-0000-0000-000000000302", "position": 2}]'),
  array['Admin title', 'First by hand'],
  'as many episodes from the source replace those added by hand'
);
update public.workouts set source_missing_at = now() where id = '00000000-0000-0000-0000-000000000302';
select is(
  pg_temp.sync_program('[{"workout_id": "00000000-0000-0000-0000-000000000101", "position": 1}]'),
  array['First by hand', 'Admin title'],
  'an episode gone from the source stays in its program'
);
insert into public.workouts (id, source, source_base, source_table, source_row_id, modality_id, release_kind, episode, title)
select '00000000-0000-0000-0000-000000000303', 'seatable', 'programs', 'p1', 'r303', modality_id, 'program', 3, 'New' from t_ctx;
update public.workouts set episode = 2 where id = '00000000-0000-0000-0000-000000000101';
select is(
  pg_temp.sync_program('[{"workout_id": "00000000-0000-0000-0000-000000000101", "position": 1}, {"workout_id": "00000000-0000-0000-0000-000000000303", "position": 2}]'),
  array['First by hand', 'Admin title', 'New'], 'also when the source lists as many'
);
update public.workouts set source_missing_at = now() where id = '00000000-0000-0000-0000-000000000303';
select is(
  pg_temp.sync_program('[{"workout_id": "00000000-0000-0000-0000-000000000303", "position": 1}]'),
  array['First by hand', 'New'], 'a listed episode whose workout still counts as gone does not fail the run'
);
delete from public.workouts where id = '00000000-0000-0000-0000-000000000303';
update public.workouts set archived = true where id = '00000000-0000-0000-0000-000000000302';
select is(
  pg_temp.sync_program('[{"workout_id": "00000000-0000-0000-0000-000000000101", "position": 1}]'),
  array['Admin title'], 'until an admin hides it'
);
select is(
  (select array_agg(position::int) from public.program_episodes), array[1], 'and the numbers start at one again'
);
select is(
  public.sync_apply_programs((select run_id from t_ctx), '[]') ->> 'marked_missing',
  '1', 'programs no longer in the export are marked missing'
);

-- apple_id is unique and checked row by row, so a swap needs the ids released first.
create or replace function pg_temp.apple_row(p_id uuid, p_row text, p_apple text, p_episode int)
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'source', 'seatable', 'source_base', 'weekly', 'source_table', 't1', 'source_row_id', p_row,
    'apple_id', p_apple, 'modality_id', (select modality_id from t_ctx), 'release_kind', 'weekly',
    'release_date', '2026-11-30', 'episode', p_episode, 'title', 'Strength', 'synced', '{}'::jsonb, 'synced_hash', p_row,
    'expected_overrides', '{}'::jsonb, 'search_text', 'Strength', 'tag_ids', '[]'::jsonb
  );
$$;

select public.sync_apply_workouts((select run_id from t_ctx), jsonb_build_array(
  pg_temp.apple_row('00000000-0000-0000-0000-000000000201', 'a', '111', 1),
  pg_temp.apple_row('00000000-0000-0000-0000-000000000202', 'b', '222', 2),
  pg_temp.apple_row('00000000-0000-0000-0000-000000000203', 'c', '333', 3)
));

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok(
  $$select public.sync_release_apple_ids(array['00000000-0000-0000-0000-000000000201']::uuid[])$$,
  '42501', null, 'users cannot release apple ids'
);
reset role;
set local role anon;
select throws_ok(
  $$select public.sync_release_apple_ids(array['00000000-0000-0000-0000-000000000201']::uuid[])$$,
  '42501', null, 'anon cannot release apple ids'
);
reset role;

select throws_ok(
  $$select public.sync_apply_workouts((select run_id from t_ctx), jsonb_build_array(
    pg_temp.apple_row('00000000-0000-0000-0000-000000000201', 'a', '222', 1),
    pg_temp.apple_row('00000000-0000-0000-0000-000000000202', 'b', '111', 2)
  ))$$,
  '23505', null, 'swapping apple ids without releasing them fails'
);

set local role service_role;
select is(
  public.sync_release_apple_ids(array[
    '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-000000000101'
  ]::uuid[]),
  2, 'the service role releases apple ids (rows without one are not counted)'
);
reset role;
select is(
  array(select apple_id from public.workouts where id in (
    '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-000000000203'
  ) order by id),
  array[null, null, '333'], 'only the given rows lose their apple id'
);

select is(
  public.sync_apply_workouts((select run_id from t_ctx), jsonb_build_array(
    pg_temp.apple_row('00000000-0000-0000-0000-000000000201', 'a', '222', 1),
    pg_temp.apple_row('00000000-0000-0000-0000-000000000202', 'b', '111', 2)
  )) ->> 'written',
  '2', 'after the release the swap is written'
);
select is(
  array(select apple_id from public.workouts where id in ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000202') order by id),
  array['222', '111'], 'apple ids are swapped'
);

select * from finish();
rollback;
