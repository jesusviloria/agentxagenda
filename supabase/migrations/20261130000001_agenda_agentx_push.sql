-- ============================================================================
-- Agenda AGENTX — Infraestructura aislada de Notificaciones Web Push (VAPID)
-- Proyecto Supabase dedicado para Agenda AGENTX (no toca AGENTX Comercial)
-- Zona horaria lógica de negocio: America/Bogota (almacenado en timestamptz UTC)
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Suscripciones Web Push por usuario y dispositivo
create table if not exists public.agenda_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  app_origin text not null,
  user_agent text,
  active boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agenda_push_subscriptions_user_endpoint_unique unique (user_id, endpoint)
);

create index if not exists idx_agenda_push_subscriptions_user_active
  on public.agenda_push_subscriptions (user_id, active);

-- 2. Recordatorios programados con clave de idempotencia (event:<id> / task:<id>)
create table if not exists public.agenda_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key text not null,
  item_type text not null check (item_type in ('event', 'task')),
  item_id text not null,
  title text not null,
  body text not null default '',
  target_url text not null default '/',
  timezone text not null default 'America/Bogota',
  scheduled_for timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'sent', 'cancelled', 'failed')),
  attempts integer not null default 0,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agenda_reminders_user_idempotency_unique unique (user_id, idempotency_key)
);

create index if not exists idx_agenda_reminders_due
  on public.agenda_reminders (status, scheduled_for)
  where status = 'pending';

-- 3. Registro auditable de entregas para evitar duplicados por suscripción
create table if not exists public.agenda_notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  reminder_id uuid not null references public.agenda_reminders(id) on delete cascade,
  subscription_id uuid not null references public.agenda_push_subscriptions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  scheduled_for timestamptz not null,
  status text not null check (status in ('sent', 'failed', 'expired')),
  http_status integer,
  error_message text,
  created_at timestamptz not null default now(),
  constraint agenda_deliveries_unique_attempt unique (reminder_id, subscription_id, scheduled_for)
);

-- Trigger de updated_at
create or replace function public.agenda_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_agenda_push_subscriptions_updated_at on public.agenda_push_subscriptions;
create trigger trg_agenda_push_subscriptions_updated_at
  before update on public.agenda_push_subscriptions
  for each row execute function public.agenda_touch_updated_at();

drop trigger if exists trg_agenda_reminders_updated_at on public.agenda_reminders;
create trigger trg_agenda_reminders_updated_at
  before update on public.agenda_reminders
  for each row execute function public.agenda_touch_updated_at();

-- ============================================================================
-- Row Level Security (RLS) estricta por usuario autenticado
-- ============================================================================

alter table public.agenda_push_subscriptions enable row level security;
alter table public.agenda_reminders enable row level security;
alter table public.agenda_notification_deliveries enable row level security;

drop policy if exists "agenda_push_subscriptions_select_own" on public.agenda_push_subscriptions;
create policy "agenda_push_subscriptions_select_own"
  on public.agenda_push_subscriptions for select
  using (auth.uid() = user_id);

drop policy if exists "agenda_push_subscriptions_insert_own" on public.agenda_push_subscriptions;
create policy "agenda_push_subscriptions_insert_own"
  on public.agenda_push_subscriptions for insert
  with check (auth.uid() = user_id);

drop policy if exists "agenda_push_subscriptions_update_own" on public.agenda_push_subscriptions;
create policy "agenda_push_subscriptions_update_own"
  on public.agenda_push_subscriptions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "agenda_push_subscriptions_delete_own" on public.agenda_push_subscriptions;
create policy "agenda_push_subscriptions_delete_own"
  on public.agenda_push_subscriptions for delete
  using (auth.uid() = user_id);

drop policy if exists "agenda_reminders_select_own" on public.agenda_reminders;
create policy "agenda_reminders_select_own"
  on public.agenda_reminders for select
  using (auth.uid() = user_id);

drop policy if exists "agenda_reminders_insert_own" on public.agenda_reminders;
create policy "agenda_reminders_insert_own"
  on public.agenda_reminders for insert
  with check (auth.uid() = user_id);

drop policy if exists "agenda_reminders_update_own" on public.agenda_reminders;
create policy "agenda_reminders_update_own"
  on public.agenda_reminders for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "agenda_reminders_delete_own" on public.agenda_reminders;
create policy "agenda_reminders_delete_own"
  on public.agenda_reminders for delete
  using (auth.uid() = user_id);

drop policy if exists "agenda_deliveries_select_own" on public.agenda_notification_deliveries;
create policy "agenda_deliveries_select_own"
  on public.agenda_notification_deliveries for select
  using (auth.uid() = user_id);

-- ============================================================================
-- Función atómica para reclamar recordatorios vencidos sin duplicados en Cron
-- ============================================================================

create or replace function public.claim_due_agenda_reminders(p_limit integer default 50)
returns setof public.agenda_reminders
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with due as (
    select id
    from public.agenda_reminders
    where status = 'pending'
      and scheduled_for <= now()
    order by scheduled_for asc
    limit greatest(1, least(p_limit, 200))
    for update skip locked
  )
  update public.agenda_reminders r
  set status = 'processing',
      attempts = r.attempts + 1,
      updated_at = now()
  from due
  where r.id = due.id
  returning r.*;
end;
$$;

revoke all on function public.claim_due_agenda_reminders(integer) from public;
grant execute on function public.claim_due_agenda_reminders(integer) to service_role;

-- ============================================================================
-- Plantilla Supabase Cron (ejecutar en SQL Editor tras guardar secretos en Vault)
-- ============================================================================
-- select cron.schedule(
--   'agenda-agentx-send-due-reminders',
--   '* * * * *',
--   $$
--   select net.http_post(
--     url := (select decrypted_secret from vault.decrypted_secrets where name = 'AGENDA_SUPABASE_URL') || '/functions/v1/send-due-reminders',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'AGENDA_CRON_SECRET')
--     ),
--     body := jsonb_build_object('action', 'dispatch_due')
--   );
--   $$
-- );
