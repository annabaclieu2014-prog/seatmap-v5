create table if not exists public.classes (
  id text primary key,
  class_name text not null,
  school_year text not null,
  created_at timestamptz not null default now(),
  seats jsonb not null default '{}'::jsonb,
  roles jsonb not null default '[]'::jsonb,
  seat_version integer not null default 0,
  current_week integer not null default 1
);

alter table public.classes
  add column if not exists seats jsonb not null default '{}'::jsonb;

alter table public.classes
  add column if not exists roles jsonb not null default '[]'::jsonb;

alter table public.classes
  add column if not exists seat_version integer not null default 0;

alter table public.classes
  add column if not exists current_week integer not null default 1;
