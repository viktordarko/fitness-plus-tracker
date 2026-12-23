-- Per-user data.

create table public.user_workouts (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  workout_id uuid not null references public.workouts (id) on delete restrict,
  is_done boolean not null default false,
  done_on date,
  difficulty public.difficulty,
  thumb smallint check (thumb in (-1, 1)),
  -- The bulk action that last set this row, null after a single toggle. Undo hands the row back to the action before it
  -- (bulk_action_items.prev_last_bulk_action_id). Never an undone action.
  last_bulk_action_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, workout_id),
  constraint user_workouts_done_on_requires_done check (done_on is null or is_done)
);

create index user_workouts_user_done_idx on public.user_workouts (user_id, is_done, workout_id);

create trigger user_workouts_set_updated_at
before update on public.user_workouts
for each row execute function public.set_updated_at();

create table public.workout_notes (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  workout_id uuid not null references public.workouts (id) on delete restrict,
  body text not null check (char_length(body) <= 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, workout_id)
);

create trigger workout_notes_set_updated_at
before update on public.workout_notes
for each row execute function public.set_updated_at();

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null references public.workouts (id) on delete restrict,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  status public.comment_status not null default 'pending',
  moderated_by uuid references public.profiles (id) on delete set null,
  moderated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index comments_workout_idx on public.comments (workout_id, status, created_at);
create index comments_user_idx on public.comments (user_id);

create trigger comments_set_updated_at
before update on public.comments
for each row execute function public.set_updated_at();

-- Non-admins only create pending comments; an edit goes back to moderation.
create or replace function public.comments_enforce_moderation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.moderated_by := null;
    new.moderated_at := null;
  elsif new.workout_id is distinct from old.workout_id
    or new.user_id is distinct from old.user_id
    or new.created_at is distinct from old.created_at then
    -- An approval covers this text on this workout only.
    raise exception 'comment_fields_immutable' using errcode = '42501';
  elsif new.body is distinct from old.body then
    new.status := 'pending';
    new.moderated_by := null;
    new.moderated_at := null;
  else
    new.status := old.status;
    new.moderated_by := old.moderated_by;
    new.moderated_at := old.moderated_at;
  end if;
  return new;
end;
$$;

create trigger comments_enforce_moderation
before insert or update on public.comments
for each row execute function public.comments_enforce_moderation();

create table public.bulk_actions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- Made by the client when the form opens, so a resubmit returns the same action.
  client_key uuid not null,
  op public.bulk_op not null,
  criteria jsonb not null,
  done_on date,
  affected integer not null default 0,
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  constraint bulk_actions_client_key unique (user_id, client_key)
);

create index bulk_actions_user_idx on public.bulk_actions (user_id, id desc);

create table public.bulk_action_items (
  bulk_action_id bigint not null references public.bulk_actions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  workout_id uuid not null references public.workouts (id) on delete restrict,
  prev_existed boolean not null,
  prev_is_done boolean not null,
  prev_done_on date,
  -- user_workouts.last_bulk_action_id before this action; undo restores it.
  prev_last_bulk_action_id bigint references public.bulk_actions (id) on delete set null,
  primary key (bulk_action_id, workout_id)
);

create index bulk_action_items_user_idx on public.bulk_action_items (user_id);
create index bulk_action_items_prev_last_idx on public.bulk_action_items (prev_last_bulk_action_id)
  where prev_last_bulk_action_id is not null;

alter table public.user_workouts
  add constraint user_workouts_last_bulk_action_fkey
  foreign key (last_bulk_action_id) references public.bulk_actions (id) on delete set null;
