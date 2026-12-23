-- Private notes.
begin;
create extension if not exists pgtap with schema extensions;
-- Don't depend on a synced catalog; rolled back at the end.
truncate public.program_episodes, public.programs, public.workout_tags, public.bulk_action_items, public.bulk_actions,
  public.user_workouts, public.workout_notes, public.comments, public.workouts, public.people, public.tag_aliases,
  public.tags, public.modalities, public.sync_runs cascade;
select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'b@example.test');
insert into public.modalities (slug, name) values ('yoga', 'Yoga');
insert into public.workouts (id, source, modality_id, release_date, title)
select '00000000-0000-0000-0000-000000000001', 'manual', m.id, '2024-01-01', 'Yoga' from public.modalities m;

create or replace function pg_temp.save(p_body text, p_expected timestamptz default null)
returns jsonb language sql as $$
  select public.save_workout_note('00000000-0000-0000-0000-000000000001', p_body, p_expected);
$$;

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

select is(pg_temp.save('') ->> 'status', 'saved', 'saving nothing over nothing is fine');
select is((select count(*) from public.workout_notes), 0::bigint, 'and stores nothing');
select is(pg_temp.save('first') ->> 'status', 'saved', 'a new note');
select is(pg_temp.save('first') ->> 'status', 'saved', 'a retry of the same text is not a conflict');
select is(
  (pg_temp.save('first') ->> 'updated_at')::timestamptz, (select updated_at from public.workout_notes),
  'the answer carries the version to send next time'
);
select is(pg_temp.save('second', now()) ->> 'status', 'saved', 'saving over the version last seen');
select is((select body from public.workout_notes), 'second', 'writes the text');
select is(
  pg_temp.save('from an old tab', now() - interval '1 hour') - 'updated_at',
  '{"status": "conflict", "body": "second"}'::jsonb, 'an older version is a conflict and returns the current text'
);
select is(pg_temp.save('from a blank tab') ->> 'status', 'conflict', 'so is not knowing there was a note');
select is(pg_temp.save('', now() - interval '1 hour') ->> 'status', 'conflict', 'and deleting from an old tab');
select is((select body from public.workout_notes), 'second', 'a conflict writes nothing');

set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select is(pg_temp.save('B''s own') ->> 'status', 'saved', 'another user''s note is not a conflict');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select string_agg(body, ',') from public.workout_notes), 'second', 'and each user keeps their own');

select is(pg_temp.save('', now()) ->> 'status', 'saved', 'an empty text');
select is((select count(*) from public.workout_notes), 0::bigint, 'deletes the note');

reset role;
select * from finish();
rollback;
