-- Check-off, single and bulk, and undo.
begin;
create extension if not exists pgtap with schema extensions;
-- Don't depend on a synced catalog; rolled back at the end.
truncate public.program_episodes, public.programs, public.workout_tags, public.bulk_action_items, public.bulk_actions,
  public.user_workouts, public.workout_notes, public.comments, public.workouts, public.people, public.tag_aliases,
  public.tags, public.modalities, public.sync_runs cascade;
select plan(59);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'b@example.test');
insert into public.modalities (slug, name) values ('strength', 'Strength'), ('yoga', 'Yoga');
insert into public.people (slug, display_name) values ('kyle', 'Kyle'), ('gregg', 'Gregg');

-- Kyle Strength 100..110, Gregg Strength 100..102, Kyle Yoga 100.
insert into public.workouts (source, modality_id, person_id, release_date, episode, title)
select 'manual', m.id, p.id, date '2024-01-01' + (ep - 100) * 7, ep, 'Strength with Kyle'
from public.modalities m, public.people p, generate_series(100, 110) as ep
where m.slug = 'strength' and p.slug = 'kyle';
insert into public.workouts (source, modality_id, person_id, release_date, episode, title)
select 'manual', m.id, p.id, date '2024-01-02' + (ep - 100) * 7, ep, 'Strength with Gregg'
from public.modalities m, public.people p, generate_series(100, 102) as ep
where m.slug = 'strength' and p.slug = 'gregg';
insert into public.workouts (source, modality_id, person_id, release_date, episode, title)
select 'manual', m.id, p.id, date '2024-01-03', 100, 'Yoga with Kyle'
from public.modalities m, public.people p where m.slug = 'yoga' and p.slug = 'kyle';

-- A program: two program episodes plus the weekly Yoga with Kyle.
insert into public.workouts (source, modality_id, person_id, release_kind, title)
select 'manual', m.id, p.id, 'program', 'Program day ' || n
from public.modalities m, public.people p, generate_series(1, 2) as n
where m.slug = 'yoga' and p.slug = 'kyle';
insert into public.programs (slug, name, source) values ('perfect-weeks', 'Perfect Weeks', 'manual');
insert into public.program_episodes (program_id, workout_id, position)
select pr.id, w.id, row_number() over (order by w.release_kind, w.title)
from public.programs pr, public.workouts w
where pr.slug = 'perfect-weeks' and (w.release_kind = 'program' or w.title = 'Yoga with Kyle');

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

select throws_ok($$select public.bulk_set_done('{}', 'mark_done')$$, '22023', 'range_required', 'a range is required');
select throws_ok(
  $$select public.bulk_set_done('{"ep_from": 100}', 'mark_done')$$,
  '22023', 'modality_required_for_episode_range', 'episode ranges need a modality'
);

select is(
  (select public.bulk_set_done('{"modality": "strength", "ep_from": 100, "ep_to": 300}', 'mark_done') ->> 'to_change')::int,
  14, 'an episode range spans every trainer of the modality'
);
select is(
  (select public.bulk_set_done('{"modality": "strength", "ep_from": 100, "ep_to": 300}', 'mark_done') ->> 'people_count')::int,
  2, 'preview reports how many trainers the range spans'
);

select is(
  (select public.bulk_set_done('{"modality": "strength", "people": ["kyle"], "ep_from": 100, "ep_to": 300}', 'mark_done') ->> 'to_change')::int,
  11, 'preview for one trainer'
);
select throws_ok(
  $$select public.bulk_set_done('{"modality": "strength", "people": ["kyle"], "ep_from": 100, "ep_to": 300}', 'mark_done', null, false, null)$$,
  '22023', 'client_key_required', 'apply needs a client key'
);
select throws_ok(
  $$select public.bulk_set_done('{"modality": "strength", "people": ["kyle"], "ep_from": 100, "ep_to": 300}', 'mark_done', null, false, '11111111-1111-1111-1111-111111111111', 99)$$,
  '40001', 'stale_preview', 'apply refuses when the preview count is stale'
);

select is(
  (select public.bulk_set_done('{"modality": "strength", "people": ["kyle"], "ep_from": 100, "ep_to": 300}', 'mark_done', '2025-06-01', false, '22222222-2222-2222-2222-222222222222', 11) ->> 'affected')::int,
  11, 'apply marks the previewed rows'
);
select is(
  (select public.bulk_set_done('{"modality": "strength", "people": ["kyle"], "ep_from": 100, "ep_to": 300}', 'mark_done', '2025-06-01', false, '22222222-2222-2222-2222-222222222222', 11) ->> 'replayed')::boolean,
  true, 'resubmitting the same client key is a no-op'
);
select is((select count(*) from public.bulk_actions), 1::bigint, 'only one action recorded');
select is((select count(*) from public.user_workouts where is_done and done_on = '2025-06-01'), 11::bigint, 'done rows carry the chosen date');

-- Manual toggles after the bulk
select public.set_workout_done(w.id, false) from public.workouts w join public.people p on p.id = w.person_id
join public.modalities m on m.id = w.modality_id
where p.slug = 'kyle' and m.slug = 'strength' and w.episode in (104, 108);
select is((select count(*) from public.user_workouts where is_done), 9::bigint, 'manual unmarks apply on top of the bulk');

select is(
  (select public.bulk_set_done('{"modality": "strength", "people": ["kyle"], "ep_from": 100, "ep_to": 300, "exclude_eps": [104, 108]}', 'mark_done') ->> 'to_change')::int,
  0, 'exclusions are honoured in the preview'
);

select is(
  (select public.undo_bulk_action((select id from public.bulk_actions)) ->> 'skipped_changed_since')::int,
  2, 'undo skips rows changed by hand since'
);
select is((select count(*) from public.user_workouts where is_done), 0::bigint, 'undo restores the previous state');
select throws_ok(
  $$select public.undo_bulk_action((select id from public.bulk_actions))$$,
  '22023', 'only_latest_action_can_be_undone', 'an action is undone once'
);

-- Undo chain: undoing B hands its rows back to A, so undoing A then restores all 11.
select is(
  (select public.bulk_set_done('{"modality": "strength", "people": ["kyle"], "ep_from": 100, "ep_to": 110}', 'mark_done', '2025-07-01', false, '33333333-3333-3333-3333-333333333333', 11) ->> 'affected')::int,
  11, 'chain: A marks 11 rows done'
);
select is(
  (select public.bulk_set_done('{"modality": "strength", "people": ["kyle"], "ep_from": 105, "ep_to": 110}', 'mark_undone', null, false, '44444444-4444-4444-4444-444444444444', 6) ->> 'affected')::int,
  6, 'chain: B unmarks 6 of them'
);
select throws_ok(
  $$select public.undo_bulk_action((select id from public.bulk_actions where client_key = '33333333-3333-3333-3333-333333333333'))$$,
  '22023', 'only_latest_action_can_be_undone', 'chain: A cannot be undone while B is the latest'
);
select is(
  public.undo_bulk_action((select id from public.bulk_actions where client_key = '44444444-4444-4444-4444-444444444444')),
  '{"restored": 6, "skipped_changed_since": 0}'::jsonb,
  'chain: undo B restores its 6 rows'
);
select is(
  (select count(*) from public.user_workouts uw
   where uw.is_done and uw.done_on = '2025-07-01'
     and uw.last_bulk_action_id = (select id from public.bulk_actions where client_key = '33333333-3333-3333-3333-333333333333')),
  11::bigint, 'chain: after undoing B, A owns all 11 rows again, with its date'
);
select is(
  public.undo_bulk_action((select id from public.bulk_actions where client_key = '33333333-3333-3333-3333-333333333333')),
  '{"restored": 11, "skipped_changed_since": 0}'::jsonb,
  'chain: undo A then restores all 11 rows'
);
select is(
  (select array[count(*), count(*) filter (where not uw.is_done and uw.done_on is null and uw.last_bulk_action_id is null)]
   from public.user_workouts uw),
  array[11, 11]::bigint[], 'chain: all 11 rows are back to not done, no date, no owner'
);

-- Hand edits in a chain: 102 is unmarked after C and 107 marked after D; undoing D, then C, skips exactly those two.
select is(
  (select public.bulk_set_done('{"modality": "strength", "people": ["kyle"], "ep_from": 100, "ep_to": 110}', 'mark_done', '2025-08-01', false, '55555555-5555-5555-5555-555555555555', 11) ->> 'affected')::int,
  11, 'hand chain: C marks 11 rows done'
);
select public.set_workout_done(w.id, false) from public.workouts w join public.people p on p.id = w.person_id
join public.modalities m on m.id = w.modality_id
where p.slug = 'kyle' and m.slug = 'strength' and w.episode = 102;
select is(
  (select public.bulk_set_done('{"modality": "strength", "people": ["kyle"], "ep_from": 105, "ep_to": 110}', 'mark_undone', null, false, '66666666-6666-6666-6666-666666666666', 6) ->> 'affected')::int,
  6, 'hand chain: D unmarks 6 rows'
);
select public.set_workout_done(w.id, true, '2025-09-09') from public.workouts w join public.people p on p.id = w.person_id
join public.modalities m on m.id = w.modality_id
where p.slug = 'kyle' and m.slug = 'strength' and w.episode = 107;
select is(
  public.undo_bulk_action((select id from public.bulk_actions where client_key = '66666666-6666-6666-6666-666666666666')),
  '{"restored": 5, "skipped_changed_since": 1}'::jsonb,
  'hand chain: undo D skips the row marked by hand since'
);
select is(
  (select count(*) from public.user_workouts uw
   where uw.last_bulk_action_id = (select id from public.bulk_actions where client_key = '55555555-5555-5555-5555-555555555555')),
  9::bigint, 'hand chain: C owns its rows again, except the two edited by hand'
);
select is(
  public.undo_bulk_action((select id from public.bulk_actions where client_key = '55555555-5555-5555-5555-555555555555')),
  '{"restored": 9, "skipped_changed_since": 2}'::jsonb,
  'hand chain: undo C skips both hand-edited rows'
);
select is(
  (select string_agg(w.episode || '@' || uw.done_on, ',' order by w.episode)
   from public.user_workouts uw join public.workouts w on w.id = uw.workout_id
   where uw.is_done),
  '107@2025-09-09', 'hand chain: only the hand-marked row stays done, with its own date'
);

-- Race guard: flagging E undone directly simulates an undo of E that raced with F and skipped the row.
-- Undoing F must not hand the row back to undone E.
select is(
  (select public.bulk_set_done('{"modality": "strength", "people": ["kyle"], "ep_from": 100, "ep_to": 100}', 'mark_done', '2025-10-10', false, '77777777-7777-7777-7777-777777777777', 1) ->> 'affected')::int,
  1, 'race guard: E marks one row done'
);
select is(
  (select public.bulk_set_done('{"modality": "strength", "people": ["kyle"], "ep_from": 100, "ep_to": 100}', 'mark_undone', null, false, '88888888-8888-8888-8888-888888888888', 1) ->> 'affected')::int,
  1, 'race guard: F unmarks it'
);
update public.bulk_actions set undone_at = now() where client_key = '77777777-7777-7777-7777-777777777777';
select is(
  public.undo_bulk_action((select id from public.bulk_actions where client_key = '88888888-8888-8888-8888-888888888888')),
  '{"restored": 1, "skipped_changed_since": 0}'::jsonb,
  'race guard: undo F restores the row'
);
select is(
  (select array[uw.is_done::text, uw.done_on::text, coalesce(uw.last_bulk_action_id::text, 'none')]
   from public.user_workouts uw join public.workouts w on w.id = uw.workout_id
   join public.modalities m on m.id = w.modality_id join public.people p on p.id = w.person_id
   where m.slug = 'strength' and p.slug = 'kyle' and w.episode = 100),
  array['true', '2025-10-10', 'none'], 'race guard: the row gets its state back but no undone owner'
);
select is(
  (select count(*) from public.user_workouts uw
   join public.bulk_actions b on b.id = uw.last_bulk_action_id
   where b.undone_at is not null),
  0::bigint, 'no row is left owned by an undone action'
);

-- Program filter: alone, it spans every release_kind.
select is(
  (public.count_workouts('{"program": "perfect-weeks"}') ->> 'total')::int,
  3, 'a program filter alone matches all of its episodes'
);
select is(
  (public.count_workouts('{"program": "perfect-weeks", "release_kind": "program"}') ->> 'total')::int,
  2, 'an explicit release_kind still narrows a program filter'
);
select is(
  (public.count_workouts('{"modality": "yoga"}') ->> 'total')::int,
  1, 'without a program the list still defaults to weekly releases'
);

-- Single tick
create temporary table t_yoga as select w.id from public.workouts w where w.title = 'Yoga with Kyle';
create or replace function pg_temp.tick(p_done boolean, p_on date default null, p_replace boolean default false)
returns text language sql as $$
  select r.is_done || ' ' || coalesce(r.done_on::text, 'no date')
  from public.set_workout_done((select id from t_yoga), p_done, p_on, p_replace) r;
$$;
select is(pg_temp.tick(true, '2025-03-01'), 'true 2025-03-01', 'a tick records its date');
select is(pg_temp.tick(true, '2025-04-01'), 'true 2025-03-01', 'ticking a done workout again keeps its date');
select is(pg_temp.tick(true), 'true 2025-03-01', 'a tick without a date keeps it too');
select is(pg_temp.tick(true, '2025-04-01', true), 'true 2025-04-01', 'replacing sets the new date');
select is(pg_temp.tick(true, null, true), 'true no date', 'replacing with nothing clears it');
select is(pg_temp.tick(true, '2025-05-01'), 'true no date', 'a repeated tick does not invent a date for an undated one');
select is(pg_temp.tick(false, '2025-05-01'), 'false no date', 'an un-tick drops the date');
select is(pg_temp.tick(true, '2025-06-01'), 'true 2025-06-01', 'the next tick records its own');
select is(pg_temp.tick(true, current_date + 1, true), 'true ' || (current_date + 1), 'tomorrow is allowed: time zones');
select throws_ok(
  $$select pg_temp.tick(true, current_date + 2, true)$$, '22023', 'future_date', 'later dates are refused'
);
select throws_ok(
  $$select public.bulk_set_done('{"modality": "strength", "ep_from": 100}', 'mark_done', current_date + 2)$$,
  '22023', 'future_date', 'and in bulk'
);

-- Someone else's history
select is(
  (select public.bulk_set_done('{"modality": "strength", "people": ["gregg"], "ep_from": 100}', 'mark_done', '2025-11-01', false, '99999999-9999-9999-9999-999999999999', 3) ->> 'affected')::int,
  3, 'A marks 3 more rows'
);
create temporary table t_action as
select id from public.bulk_actions where client_key = '99999999-9999-9999-9999-999999999999';
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select is((select count(*) from public.bulk_actions), 0::bigint, 'B sees none of A''s bulk actions');
select is((select count(*) from public.bulk_action_items), 0::bigint, 'nor their items');
select throws_ok(
  $$select public.undo_bulk_action((select id from t_action))$$,
  '22023', 'only_latest_action_can_be_undone', 'B cannot undo A''s action'
);
select throws_ok(
  $$insert into public.bulk_actions (user_id, client_key, op, criteria)
    values ('00000000-0000-0000-0000-0000000000a1', gen_random_uuid(), 'mark_done', '{}')$$,
  '42501', null, 'B cannot record an action for A'
);
select throws_ok(
  $$insert into public.bulk_action_items (bulk_action_id, user_id, workout_id, prev_existed, prev_is_done)
    values ((select id from t_action), '00000000-0000-0000-0000-0000000000a1', (select id from t_yoga), false, false)$$,
  '42501', null, 'nor add items to one'
);
select is_empty($$update public.user_workouts set is_done = false, done_on = null returning workout_id$$, 'B cannot change A''s rows');
select is(
  (select public.bulk_set_done('{"modality": "strength", "people": ["gregg"], "ep_from": 100}', 'mark_done', null, false, '99999999-9999-9999-9999-999999999999', 3) ->> 'affected')::int,
  3, 'a client key only replays for the user who sent it'
);
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(
  public.undo_bulk_action((select id from t_action)),
  '{"restored": 3, "skipped_changed_since": 0}'::jsonb, 'A can still undo it'
);

reset role;
-- No user
set local role authenticated;
set local request.jwt.claims to '{"role":"authenticated"}';
select throws_ok($$select pg_temp.tick(true)$$, '28000', 'not_authenticated', 'a tick needs a user');
select throws_ok(
  $$select public.bulk_set_done('{"modality": "strength", "ep_from": 100}', 'mark_done')$$,
  '28000', 'not_authenticated', 'and so does a bulk change'
);

reset role;
select * from finish();
rollback;
