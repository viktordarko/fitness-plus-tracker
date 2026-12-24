-- List queries and statistics.
begin;
create extension if not exists pgtap with schema extensions;
-- Don't depend on a synced catalog; rolled back at the end.
truncate public.program_episodes, public.programs, public.workout_tags, public.bulk_action_items, public.bulk_actions,
  public.user_workouts, public.workout_notes, public.comments, public.workouts, public.people, public.tag_aliases,
  public.tags, public.modalities, public.sync_runs cascade;
select plan(57);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'b@example.test');
insert into public.modalities (slug, name, sort) values ('strength', 'Strength', 1), ('yoga', 'Yoga', 2);
insert into public.people (slug, display_name) values ('kyle', 'Kyle'), ('gregg', 'Gregg');
insert into public.tags (id, kind, slug, label) values
  ('00000000-0000-0000-0000-0000000000f1', 'theme', 'holiday', 'Holiday'),
  ('00000000-0000-0000-0000-0000000000f2', 'theme', 'spooky', 'Spooky'),
  ('00000000-0000-0000-0000-0000000000f3', 'equipment', 'mat', 'Mat');

-- Strength with Kyle 1..8, weekly from Monday 2024-01-01; odd ones 20 min Pop, even ones 30 min Rock.
insert into public.workouts (id, source, modality_id, person_id, release_date, episode, title, duration_min, music_genre)
select ('00000000-0000-0000-0000-00000000000' || ep)::uuid, 'manual', m.id, p.id, date '2024-01-01' + (ep - 1) * 7, ep,
  'Strength ' || ep, case when ep % 2 = 1 then 20 else 30 end, case when ep % 2 = 1 then 'Pop' else 'Rock' end
from public.modalities m, public.people p, generate_series(1, 8) as ep
where m.slug = 'strength' and p.slug = 'kyle';
insert into public.workouts (id, source, modality_id, person_id, release_date, episode, title, release_kind, search_text)
select x.id::uuid, 'manual', m.id, p.id, x.on_date::date, x.ep, x.title, x.kind::public.release_kind, x.title
from public.modalities m, public.people p, (values
  ('00000000-0000-0000-0000-000000000011', '2024-01-01', 1, 'Yoga 100% flow', 'weekly'),
  ('00000000-0000-0000-0000-000000000012', '2024-01-01', 2, 'Yoga 1000 flow', 'weekly'),
  ('00000000-0000-0000-0000-000000000013', '2023-12-25', null, 'Yoga bonus', 'weekly'),
  ('00000000-0000-0000-0000-000000000014', null, null, 'Yoga day one', 'program'),
  ('00000000-0000-0000-0000-000000000015', null, null, 'Yoga day two', 'program')
) as x(id, on_date, ep, title, kind)
where m.slug = 'yoga' and p.slug = 'gregg';
-- Hidden: archived, one of them also gone from the source.
insert into public.workouts (source, modality_id, release_date, episode, title, archived, source_missing_at)
select 'manual', m.id, '2024-01-01', 90 + n, 'Hidden ' || n, true, case when n = 2 then now() end
from public.modalities m, generate_series(1, 2) as n where m.slug = 'strength';
insert into public.workout_tags (workout_id, tag_id) values
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000f1'),
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000f3'),
  ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000f2'),
  ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000000f3');

-- A did Strength 1, 2 and 6 and one program episode; B did everything.
insert into public.user_workouts (user_id, workout_id, is_done, done_on, difficulty, thumb) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', true, '2024-02-29', 'hard', 1),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000002', true, '2024-03-01', null, -1),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000006', true, null, null, null),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000014', true, '2024-01-05', null, null),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000003', false, null, 'easy', 1);
insert into public.user_workouts (user_id, workout_id, is_done, done_on, difficulty, thumb)
select '00000000-0000-0000-0000-0000000000b2', w.id, true, '2024-03-02', 'hard', 1 from public.workouts w;
insert into public.workout_notes (user_id, workout_id, body) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', 'mine'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000002', 'theirs');

-- Last two digits of the matching ids, in list order.
create or replace function pg_temp.ids(p jsonb)
returns text language sql as $$
  select coalesce(string_agg(right(s.id::text, 2), ' ' order by s.n), '')
  from public.search_workouts(p) with ordinality as s(id, title, modality_slug, modality_name, person_slug, person_name,
    release_kind, release_date, episode, duration_min, music_genre, artwork_url, apple_id, is_done, done_on, difficulty,
    thumb, has_note, n);
$$;

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

-- Filters
select is(pg_temp.ids('{}'), '08 07 06 05 04 03 02 12 11 01 13', 'weekly releases, newest first, hidden left out');
select is(pg_temp.ids('{"release_kind": "program"}'), '15 14', 'release_kind program');
select is(
  pg_temp.ids('{"release_kind": "all", "modality": "yoga"}'), '12 11 13 15 14', 'release_kind all, and modality; undated last'
);
select is(pg_temp.ids('{"exclude_modalities": ["yoga", "no-such"]}'), '08 07 06 05 04 03 02 01', 'excluded modalities');
select is(pg_temp.ids('{"exclude_modalities": []}'), pg_temp.ids('{}'), 'an empty list excludes nothing');
select is(pg_temp.ids('{"people": ["gregg"]}'), '12 11 13', 'people');
select is(pg_temp.ids('{"people": []}'), pg_temp.ids('{}'), 'an empty list filters nothing');
select is(pg_temp.ids('{"durations": [20]}'), '07 05 03 01', 'durations');
select is(pg_temp.ids('{"durations": [20, 30], "music": ["Rock"]}'), '08 06 04 02', 'music, combined with durations');
select is(pg_temp.ids('{"released_from": "2024-01-08", "released_to": "2024-01-15"}'), '03 02', 'release dates, inclusive');
select is(pg_temp.ids('{"modality": "strength", "ep_from": 3, "ep_to": 5}'), '05 04 03', 'episode range, inclusive');
select is(
  pg_temp.ids('{"modality": "strength", "ep_from": 3, "ep_to": 5, "exclude_eps": [4]}'), '05 03', 'excluded episodes'
);
select is(pg_temp.ids('{"modality": "yoga", "exclude_eps": [1]}'), '12 13', 'excluding episodes keeps rows without one');
select is(
  pg_temp.ids('{"modality": "yoga", "exclude_ids": ["00000000-0000-0000-0000-000000000012"]}'), '11 13', 'excluded ids'
);
select is(pg_temp.ids('{"status": "done"}'), '06 02 01', 'done: the caller''s own ticks only');
select is(pg_temp.ids('{"status": "not_done"}'), '08 07 05 04 03 12 11 13', 'not done: with and without a tracking row');
select is(pg_temp.ids('{"difficulty": "easy"}'), '03', 'difficulty');
select is(pg_temp.ids('{"thumb": 1}'), '03 01', 'thumb');
select is(pg_temp.ids('{"tags": {"theme": ["holiday", "spooky"]}}'), '02 01', 'tags of one kind: any of them');
select is(pg_temp.ids('{"tags": {"theme": ["holiday", "spooky"], "equipment": ["mat"]}}'), '01', 'tags of two kinds: both');
select is(pg_temp.ids('{"tags": {"theme": ["mat"]}}'), '', 'a slug only counts within its kind');
select is(pg_temp.ids('{"q": "bonus"}'), '13', 'search');
select is(pg_temp.ids('{"q": "100%"}'), '11', 'a percent sign is not a wildcard');
select is(pg_temp.ids('{"q": "  "}'), pg_temp.ids('{}'), 'a blank search filters nothing');

-- The caller's own state
select results_eq(
  $$select is_done, done_on, difficulty::text, thumb::integer, has_note from public.search_workouts('{"modality": "strength", "ep_to": 2}')$$,
  $$values (true, date '2024-03-01', null::text, -1, false), (true, date '2024-02-29', 'hard', 1, true)$$,
  'rows carry the caller''s state and notes, not another user''s'
);

-- Paging
create or replace function pg_temp.pages(p_limit integer)
returns text language plpgsql as $$
declare
  v_ids text[] := '{}';
  v_date date;
  v_id uuid;
  v_row record;
  v_got integer;
begin
  loop
    v_got := 0;
    for v_row in select s.id, s.release_date from public.search_workouts('{"release_kind": "all"}', v_date, v_id, p_limit) s loop
      v_ids := v_ids || right(v_row.id::text, 2);
      v_date := v_row.release_date;
      v_id := v_row.id;
      v_got := v_got + 1;
    end loop;
    exit when v_got = 0 or array_length(v_ids, 1) > 50;
  end loop;
  return array_to_string(v_ids, ' ');
end;
$$;
select is(pg_temp.pages(1), pg_temp.ids('{"release_kind": "all"}'), 'pages of one cover every row once, in order');
select is(pg_temp.pages(3), pg_temp.ids('{"release_kind": "all"}'), 'so do pages of three, across equal dates and undated rows');
select is((select count(*) from public.search_workouts('{}', null, null, 0)), 1::bigint, 'the page size is at least one');

-- Counts
select is(public.count_workouts('{}'), '{"total": 11, "done": 3}'::jsonb, 'total and done');
select is(public.count_workouts('{"status": "done"}'), '{"total": 3, "done": 3}'::jsonb, 'count of done');
select is(public.count_workouts('{"status": "not_done"}'), '{"total": 8, "done": 0}'::jsonb, 'count of not done');

select is(
  public.count_workouts('{"exclude_modalities": ["strength"]}'), '{"total": 3, "done": 0}'::jsonb, 'count without a modality'
);

-- Headline figures
select is(
  public.stats_summary('2024-03-01'),
  '{"total": 13, "done": 4, "done_this_month": 1, "done_this_year": 3, "last_done_on": "2024-03-01", "latest_release": "2024-02-19"}'::jsonb,
  'the summary covers program episodes and follows the caller''s date'
);
select is(
  public.stats_summary('2024-02-29') - 'latest_release',
  '{"total": 13, "done": 4, "done_this_month": 1, "done_this_year": 2, "last_done_on": "2024-02-29"}'::jsonb,
  'a day earlier, still February: later dates are left out'
);
select is(
  public.stats_summary('2025-01-01') -> 'done_this_year', '0'::jsonb, 'a new year starts at zero'
);
select is(public.stats_summary() -> 'total', '13'::jsonb, 'the date is optional');

-- Completion
select results_eq(
  $$select * from public.stats_completion('modality', '{"release_kind": "all"}')$$,
  $$values ('Strength', 8, 3), ('Yoga', 5, 1)$$, 'completion by modality, program episodes included'
);
select results_eq(
  $$select * from public.stats_completion('person')$$, $$values ('Kyle', 8, 3), ('Gregg', 3, 0)$$, 'by trainer'
);
select results_eq(
  $$select * from public.stats_completion('duration')$$,
  $$values ('20 min', 4, 1), ('30 min', 4, 2), ('(none)', 3, 0)$$, 'by duration, rows without one included'
);
select results_eq(
  $$select * from public.stats_completion('year')$$, $$values ('2024', 10, 3), ('2023', 1, 0)$$, 'by year'
);
select results_eq(
  $$select * from public.stats_completion('theme', '{"modality": "strength"}')$$,
  $$values ('(none)', 6, 1), ('Holiday', 1, 1), ('Spooky', 1, 1)$$, 'by a tag kind, untagged rows in one bucket'
);
select results_eq(
  $$select * from public.stats_completion('modality', '{"release_kind": "all", "exclude_modalities": ["yoga"]}')$$,
  $$values ('Strength', 8, 3)$$, 'an excluded modality has no bucket'
);
select is_empty($$select * from public.stats_completion('nonsense')$$, 'an unknown dimension gives nothing');
select is(
  (select sum(total) from public.stats_completion('modality', '{"status": "done"}')), 11::bigint, 'the status filter is ignored'
);

-- Missing episodes
select results_eq(
  $$select modality, person, total, done, missing, missing_ranges, oldest_missing, newest_missing from public.stats_missing()$$,
  $$values
    ('Strength', 'Kyle', 8, 3, 5, '3–5, 7–8', date '2024-01-15', date '2024-02-19'),
    ('Yoga', 'Gregg', 3, 0, 3, '1–2', date '2023-12-25', date '2024-01-01')$$,
  'missing episodes as ranges; a row without a number counts but has none to show'
);
select is(
  (select missing_ranges from public.stats_missing('{"modality": "strength", "ep_to": 3}')), '3', 'a single episode is not a range'
);
select is(
  (select repeated_episodes from public.stats_missing('{"modality": "strength"}')), null, 'no two missing workouts share a number'
);
reset role;
insert into public.workouts (modality_id, person_id, episode, release_date, title, source)
select modality_id, person_id, episode, release_date, 'Twin ' || episode, 'manual' from public.workouts
where episode in (4, 5) and person_id = (select id from public.people where slug = 'kyle') and release_kind = 'weekly';
set local role authenticated;
select results_eq(
  $$select missing, missing_ranges, repeated_episodes from public.stats_missing('{"modality": "strength"}')$$,
  $$values (7, '3–5, 7–8', array[4, 5])$$, 'numbers that two missing workouts share'
);
reset role;
delete from public.workouts where title like 'Twin %';
set local role authenticated;

-- Release weeks and idle stretches (weeks 1, 2 and 6 of 8 are done)
select results_eq(
  $$select * from public.stats_release_weeks('2024-01-01', '2024-01-14')$$,
  $$values (date '2024-01-01', 3, 1), (date '2024-01-08', 1, 1)$$, 'released and done per week'
);
select results_eq(
  $$select * from public.stats_release_weeks('2024-01-01', '2024-01-14', '{"exclude_modalities": ["yoga"]}')$$,
  $$values (date '2024-01-01', 1, 1), (date '2024-01-08', 1, 1)$$, 'without an excluded modality'
);
select results_eq(
  $$select * from public.stats_idle_periods()$$,
  $$values (date '2024-02-12', date '2024-02-19', 2, 2), (date '2024-01-15', date '2024-01-29', 3, 3)$$,
  'stretches of two or more weeks with nothing done, newest first'
);
select results_eq(
  $$select weeks from public.stats_idle_periods('{}', 3)$$, $$values (3)$$, 'the minimum length is adjustable'
);

-- Filter options
select is(
  (select array_agg(x ->> 'slug') from jsonb_array_elements(public.filter_options() -> 'people') x),
  array['gregg', 'kyle'], 'filter options list trainers by name'
);
select is(public.filter_options() -> 'durations', '[20, 30]'::jsonb, 'and the durations in use');

-- A workout that left the source is listed and counted like any other, until an admin archives it.
reset role;
create temp table t_total as select (public.stats_summary('2024-03-05') ->> 'total')::int as n;
grant select on t_total to authenticated;
insert into public.workouts (id, source, source_base, source_table, source_row_id, modality_id, release_date, episode, title,
  duration_min, source_missing_at)
select '00000000-0000-0000-0000-000000000021', 'seatable', 'weekly', 't1', 'gone', m.id, '2024-04-01', 50, 'Gone', 45, now()
from public.modalities m where m.slug = 'strength';
set local role authenticated;
select is(pg_temp.ids('{"released_from": "2024-04-01"}'), '21', 'a workout gone from the source stays listed');
select is(
  (public.stats_summary('2024-03-05') ->> 'total')::int, (select n + 1 from t_total), 'and in the stats'
);
select ok(public.filter_options() -> 'durations' @> '[45]', 'and in the filter options');

reset role;
select * from finish();
rollback;
