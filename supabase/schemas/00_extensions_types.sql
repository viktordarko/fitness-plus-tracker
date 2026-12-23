-- Extensions and enums. These schema files are the source of truth; the number prefixes only set a reading order.
-- Generate migrations with `pnpm exec supabase db schema declarative sync --name <change> --no-apply`.

create extension if not exists pg_trgm with schema extensions;

create type public.app_role as enum ('user', 'admin');

-- Where a row came from. Admin edits don't change it: they live in `overrides`.
create type public.catalog_source as enum ('seatable', 'manual', 'apple');

-- Weekly library releases vs. episodes that only exist inside a program.
create type public.release_kind as enum ('weekly', 'program');

create type public.modality_kind as enum ('video', 'audio', 'meditation');

create type public.person_role as enum ('trainer', 'guest', 'coach');

create type public.person_status as enum ('active', 'departed');

-- Several SeaTable columns map onto one kind ("Moves", "Types of Poses", "Strikes" -> move).
create type public.tag_kind as enum (
  'theme',
  'equipment',
  'weight',
  'body_focus',
  'muscle_group',
  'move',
  'notable_pose',
  'format',
  'component',
  'style',
  'meditation_theme',
  'cooldown_theme',
  'run_type',
  'location',
  'keyword',
  'substitute'
);

create type public.sync_status as enum ('running', 'previewed', 'succeeded', 'needs_review', 'failed');

create type public.difficulty as enum ('easy', 'medium', 'hard');

create type public.comment_status as enum ('pending', 'published', 'hidden');

create type public.bulk_op as enum ('mark_done', 'mark_undone');
