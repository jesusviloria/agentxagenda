-- ============================================================================
-- Agenda AGENTX — Sincronización multidispositivo completa y perfil de acceso
-- Migración aditiva e idempotente (no modifica migraciones previas ni RLS existente)
-- Tablas: agenda_profiles, agenda_calendars, agenda_events, agenda_inbox_items
-- ============================================================================

-- 1. Perfil de usuario para resolver nombre de usuario (ej. jesusviloria) de forma segura
create table if not exists public.agenda_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9._-]{3,40}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_agenda_profiles_updated_at on public.agenda_profiles;
create trigger trg_agenda_profiles_updated_at
  before insert or update on public.agenda_profiles
  for each row execute function public.agenda_tasks_touch_updated_at();

alter table public.agenda_profiles enable row level security;

drop policy if exists "agenda_profiles_select_own" on public.agenda_profiles;
create policy "agenda_profiles_select_own"
  on public.agenda_profiles for select
  using (auth.uid() = user_id);

drop policy if exists "agenda_profiles_insert_own" on public.agenda_profiles;
create policy "agenda_profiles_insert_own"
  on public.agenda_profiles for insert
  with check (auth.uid() = user_id);

drop policy if exists "agenda_profiles_update_own" on public.agenda_profiles;
create policy "agenda_profiles_update_own"
  on public.agenda_profiles for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "agenda_profiles_delete_own" on public.agenda_profiles;
create policy "agenda_profiles_delete_own"
  on public.agenda_profiles for delete
  using (auth.uid() = user_id);

grant select, insert, update, delete
  on table public.agenda_profiles
  to authenticated, service_role;

-- Asociar el usuario principal existente al nombre de usuario 'jesusviloria' (idempotente)
insert into public.agenda_profiles (user_id, username)
select id, 'jesusviloria'
from auth.users
where id = '7393838b-fb53-4cbb-84a4-8560eb99d008'
on conflict (user_id) do nothing;

-- RPC acotada para resolver username -> email en signInWithPassword sin exponer la tabla a anon
create or replace function public.resolve_agenda_login_email(p_identifier text)
returns text
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_clean text;
  v_email text;
begin
  v_clean := lower(trim(coalesce(p_identifier, '')));
  if v_clean = '' or length(v_clean) > 64 then
    return null;
  end if;

  select u.email
    into v_email
  from public.agenda_profiles p
  join auth.users u on u.id = p.user_id
  where p.username = v_clean
  limit 1;

  return v_email;
end;
$$;

revoke all on function public.resolve_agenda_login_email(text) from public;
grant execute on function public.resolve_agenda_login_email(text) to anon, authenticated;

-- 2. Calendarios personalizados por usuario
create table if not exists public.agenda_calendars (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  color text not null,
  visible boolean not null default true,
  is_default boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_agenda_calendars_user_updated
  on public.agenda_calendars (user_id, updated_at desc);

drop trigger if exists trg_agenda_calendars_updated_at on public.agenda_calendars;
create trigger trg_agenda_calendars_updated_at
  before insert or update on public.agenda_calendars
  for each row execute function public.agenda_tasks_touch_updated_at();

alter table public.agenda_calendars enable row level security;

drop policy if exists "agenda_calendars_select_own" on public.agenda_calendars;
create policy "agenda_calendars_select_own"
  on public.agenda_calendars for select
  using (auth.uid() = user_id);

drop policy if exists "agenda_calendars_insert_own" on public.agenda_calendars;
create policy "agenda_calendars_insert_own"
  on public.agenda_calendars for insert
  with check (auth.uid() = user_id);

drop policy if exists "agenda_calendars_update_own" on public.agenda_calendars;
create policy "agenda_calendars_update_own"
  on public.agenda_calendars for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "agenda_calendars_delete_own" on public.agenda_calendars;
create policy "agenda_calendars_delete_own"
  on public.agenda_calendars for delete
  using (auth.uid() = user_id);

grant select, insert, update, delete
  on table public.agenda_calendars
  to authenticated, service_role;

-- 3. Eventos del calendario por usuario
create table if not exists public.agenda_events (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  start_time text not null check (start_time ~ '^\d{2}:\d{2}$'),
  end_time text not null check (end_time ~ '^\d{2}:\d{2}$'),
  calendar_id text,
  reminder_minutes_before integer,
  notes text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_agenda_events_user_date
  on public.agenda_events (user_id, date)
  where deleted_at is null;

create index if not exists idx_agenda_events_user_updated
  on public.agenda_events (user_id, updated_at desc);

drop trigger if exists trg_agenda_events_updated_at on public.agenda_events;
create trigger trg_agenda_events_updated_at
  before insert or update on public.agenda_events
  for each row execute function public.agenda_tasks_touch_updated_at();

alter table public.agenda_events enable row level security;

drop policy if exists "agenda_events_select_own" on public.agenda_events;
create policy "agenda_events_select_own"
  on public.agenda_events for select
  using (auth.uid() = user_id);

drop policy if exists "agenda_events_insert_own" on public.agenda_events;
create policy "agenda_events_insert_own"
  on public.agenda_events for insert
  with check (auth.uid() = user_id);

drop policy if exists "agenda_events_update_own" on public.agenda_events;
create policy "agenda_events_update_own"
  on public.agenda_events for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "agenda_events_delete_own" on public.agenda_events;
create policy "agenda_events_delete_own"
  on public.agenda_events for delete
  using (auth.uid() = user_id);

grant select, insert, update, delete
  on table public.agenda_events
  to authenticated, service_role;

-- 4. Bandeja de entrada / captura rápida por usuario
create table if not exists public.agenda_inbox_items (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_agenda_inbox_user_updated
  on public.agenda_inbox_items (user_id, updated_at desc);

drop trigger if exists trg_agenda_inbox_updated_at on public.agenda_inbox_items;
create trigger trg_agenda_inbox_updated_at
  before insert or update on public.agenda_inbox_items
  for each row execute function public.agenda_tasks_touch_updated_at();

alter table public.agenda_inbox_items enable row level security;

drop policy if exists "agenda_inbox_items_select_own" on public.agenda_inbox_items;
create policy "agenda_inbox_items_select_own"
  on public.agenda_inbox_items for select
  using (auth.uid() = user_id);

drop policy if exists "agenda_inbox_items_insert_own" on public.agenda_inbox_items;
create policy "agenda_inbox_items_insert_own"
  on public.agenda_inbox_items for insert
  with check (auth.uid() = user_id);

drop policy if exists "agenda_inbox_items_update_own" on public.agenda_inbox_items;
create policy "agenda_inbox_items_update_own"
  on public.agenda_inbox_items for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "agenda_inbox_items_delete_own" on public.agenda_inbox_items;
create policy "agenda_inbox_items_delete_own"
  on public.agenda_inbox_items for delete
  using (auth.uid() = user_id);

grant select, insert, update, delete
  on table public.agenda_inbox_items
  to authenticated, service_role;
