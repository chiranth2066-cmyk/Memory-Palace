-- Memory Palace — Supabase schema
-- Paste into Supabase: SQL Editor → New query → Run
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  email text not null,
  palace_name text not null default 'My Memory Palace',
  created_at timestamptz not null default now()
);
create table if not exists public.progress (
  user_id uuid primary key references auth.users(id) on delete cascade,
  current_level int not null default 1,
  best_accuracy numeric not null default 0,
  total_attempts int not null default 0,
  streak_days int not null default 0,
  last_played_on date,
  updated_at timestamptz not null default now()
);
create table if not exists public.attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  level int not null,
  total_cards int not null,
  correct int not null,
  accuracy numeric not null,
  memorise_ms int not null,
  deck jsonb not null,
  recall jsonb not null,
  created_at timestamptz not null default now()
);
create table if not exists public.card_images (
  user_id uuid not null references auth.users(id) on delete cascade,
  card_code text not null,
  person text not null default '',
  action_text text not null default '',
  object_text text not null default '',
  image_note text not null default '',
  primary key (user_id, card_code)
);
create table if not exists public.palace_loci (
  user_id uuid not null references auth.users(id) on delete cascade,
  position int not null,
  name text not null,
  note text not null default '',
  primary key (user_id, position)
);
alter table public.profiles enable row level security;
alter table public.progress enable row level security;
alter table public.attempts enable row level security;
alter table public.card_images enable row level security;
alter table public.palace_loci enable row level security;
create policy "own profile" on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "own progress" on public.progress for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own attempts" on public.attempts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own card images" on public.card_images for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own loci" on public.palace_loci for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- Table privileges: RLS policies decide WHICH rows a signed-in user may
-- touch, but Postgres still needs a GRANT before the authenticated role
-- can read or write a table at all. Without these, sync fails with
-- 42501 "permission denied for table ...". Nothing is granted to anon:
-- signed-out visitors get no access to user data.
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.progress to authenticated;
grant select, insert, update, delete on public.attempts to authenticated;
grant select, insert, update, delete on public.card_images to authenticated;
grant select, insert, update, delete on public.palace_loci to authenticated;
