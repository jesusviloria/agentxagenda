-- ============================================================================
-- Agenda AGENTX — Persistencia de tareas y recurrencias en Supabase
-- Migración aditiva e idempotente (no modifica migraciones previas ni RLS existente)
-- ============================================================================

create table if not exists public.agenda_tasks (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text,
  due_date text check (due_date is null or due_date ~ '^\d{4}-\d{2}-\d{2}$'),
  due_time text check (due_time is null or due_time ~ '^\d{2}:\d{2}$'),
  calendar_id text,
  priority text not null default 'media' check (priority in ('alta', 'media', 'baja')),
  completed boolean not null default false,
  completed_at timestamptz,
  recurrence_rule text check (
    recurrence_rule is null or recurrence_rule in ('daily', 'weekly', 'monthly', 'yearly')
  ),
  recurrence_end_date text check (
    recurrence_end_date is null or recurrence_end_date ~ '^\d{4}-\d{2}-\d{2}$'
  ),
  reminder_minutes_before integer,
  parent_task_id text,
  occurrence_date text check (
    occurrence_date is null or occurrence_date ~ '^\d{4}-\d{2}-\d{2}$'
  ),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_agenda_tasks_user_due
  on public.agenda_tasks (user_id, due_date)
  where deleted_at is null;

create index if not exists idx_agenda_tasks_user_parent
  on public.agenda_tasks (user_id, parent_task_id, occurrence_date)
  where parent_task_id is not null;

create index if not exists idx_agenda_tasks_user_updated
  on public.agenda_tasks (user_id, updated_at desc);

create or replace function public.agenda_tasks_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  if new.updated_at is null or (tg_op = 'UPDATE' and new.updated_at = old.updated_at) then
    new.updated_at = now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_agenda_tasks_updated_at on public.agenda_tasks;
create trigger trg_agenda_tasks_updated_at
  before insert or update on public.agenda_tasks
  for each row execute function public.agenda_tasks_touch_updated_at();

-- ============================================================================
-- Row Level Security (RLS) estricta por usuario autenticado
-- ============================================================================

alter table public.agenda_tasks enable row level security;

drop policy if exists "agenda_tasks_select_own" on public.agenda_tasks;
create policy "agenda_tasks_select_own"
  on public.agenda_tasks for select
  using (auth.uid() = user_id);

drop policy if exists "agenda_tasks_insert_own" on public.agenda_tasks;
create policy "agenda_tasks_insert_own"
  on public.agenda_tasks for insert
  with check (auth.uid() = user_id);

drop policy if exists "agenda_tasks_update_own" on public.agenda_tasks;
create policy "agenda_tasks_update_own"
  on public.agenda_tasks for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "agenda_tasks_delete_own" on public.agenda_tasks;
create policy "agenda_tasks_delete_own"
  on public.agenda_tasks for delete
  using (auth.uid() = user_id);

-- ============================================================================
-- Privilegios SQL mínimos (sin DML para anon ni PUBLIC)
-- ============================================================================

grant select, insert, update, delete
  on table public.agenda_tasks
  to authenticated, service_role;
