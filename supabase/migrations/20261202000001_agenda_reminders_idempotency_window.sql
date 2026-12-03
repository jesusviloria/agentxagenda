-- ============================================================================
-- Agenda AGENTX — Idempotencia estricta, ventana de envío y concurrencia segura
-- Migración aditiva e idempotente (no altera datos de usuario ni políticas RLS)
-- ============================================================================

-- 1. Expirar recordatorios pendientes antiguos (> 15 min) para que nunca se disparen fuera de horario
update public.agenda_reminders
set status = 'cancelled',
    last_error = 'Ventana de envío expirada (>15 min)',
    updated_at = now()
where status = 'pending'
  and scheduled_for < now() - interval '15 minutes';

-- 2. Ampliar el CHECK de agenda_notification_deliveries para permitir reserva atómica ('sending')
alter table public.agenda_notification_deliveries
  drop constraint if exists agenda_notification_deliveries_status_check;

alter table public.agenda_notification_deliveries
  add constraint agenda_notification_deliveries_status_check
  check (status in ('sending', 'sent', 'failed', 'expired'));

-- 3. Trigger de protección a nivel de base de datos en agenda_reminders:
--    a) Impide crear o volver a poner en 'pending' un recordatorio ya expirado (> 15 min).
--    b) Impide revertir un recordatorio 'sent' a 'pending'/'processing' para el mismo scheduled_for.
--    c) Impide reactivar a 'pending' un recordatorio expirado sin reprogramar a un nuevo scheduled_for.
create or replace function public.agenda_reminders_guard_status()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' then
    -- Nunca revertir 'sent' a 'pending' o 'processing' si scheduled_for no cambió
    if old.status = 'sent'
       and new.scheduled_for = old.scheduled_for
       and new.status in ('pending', 'processing') then
      new.status := old.status;
      new.sent_at := old.sent_at;
      new.attempts := old.attempts;
      return new;
    end if;

    -- Nunca reactivar un recordatorio expirado a 'pending' o 'processing' para el mismo scheduled_for
    if old.status = 'cancelled'
       and coalesce(old.last_error, '') like 'Ventana de envío expirada%'
       and new.scheduled_for = old.scheduled_for
       and new.status in ('pending', 'processing') then
      new.status := 'cancelled';
      new.last_error := old.last_error;
      return new;
    end if;
  end if;

  -- Ningún recordatorio ya vencido por más de 15 min puede quedar en 'pending'
  if new.status = 'pending' and new.scheduled_for < now() - interval '15 minutes' then
    new.status := 'cancelled';
    new.last_error := 'Ventana de envío expirada (>15 min)';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_agenda_reminders_guard_status on public.agenda_reminders;
create trigger trg_agenda_reminders_guard_status
  before insert or update on public.agenda_reminders
  for each row execute function public.agenda_reminders_guard_status();

-- 4. Función atómica para reclamar recordatorios vencidos:
--    - Recupera filas atascadas en 'processing' (> 3 min) sin provocar duplicados
--    - Expira recordatorios 'pending' antiguos (> 15 min)
--    - Reclama únicamente filas dentro de [now() - 15 min, now()] con FOR UPDATE SKIP LOCKED
create or replace function public.claim_due_agenda_reminders(p_limit integer default 50)
returns setof public.agenda_reminders
language plpgsql
security definer
set search_path = public
as $$
begin
  -- 4a. Recuperar recordatorios atascados en 'processing' (> 3 min):
  --     Si ya existe al menos una entrega 'sent' para esa fecha/hora, cerrarlos como 'sent'.
  update public.agenda_reminders r
  set status = 'sent',
      sent_at = coalesce(r.sent_at, now()),
      last_error = null,
      updated_at = now()
  where r.status = 'processing'
    and r.updated_at < now() - interval '3 minutes'
    and exists (
      select 1
      from public.agenda_notification_deliveries d
      where d.reminder_id = r.id
        and d.scheduled_for = r.scheduled_for
        and d.status = 'sent'
    );

  --     Si no hubo entrega 'sent' y ya expiraron (> 15 min), cancelarlos.
  update public.agenda_reminders r
  set status = 'cancelled',
      last_error = 'Ventana de envío expirada (>15 min)',
      updated_at = now()
  where r.status = 'processing'
    and r.updated_at < now() - interval '3 minutes'
    and r.scheduled_for < now() - interval '15 minutes';

  --     Si alcanzaron el máximo de intentos (>= 3), marcarlos como 'failed'.
  update public.agenda_reminders r
  set status = 'failed',
      last_error = coalesce(r.last_error, 'Interrupción tras máximo de intentos en processing'),
      updated_at = now()
  where r.status = 'processing'
    and r.updated_at < now() - interval '3 minutes'
    and r.attempts >= 3;

  --     Si siguen dentro de la ventana válida (< 15 min) y con < 3 intentos, devolver a 'pending' para reintento seguro.
  update public.agenda_reminders r
  set status = 'pending',
      last_error = coalesce(r.last_error, 'Recuperado de processing tras interrupción'),
      updated_at = now()
  where r.status = 'processing'
    and r.updated_at < now() - interval '3 minutes'
    and r.attempts < 3
    and r.scheduled_for >= now() - interval '15 minutes';

  -- 4b. Cancelar automáticamente cualquier recordatorio pendiente ya expirado (> 15 min)
  update public.agenda_reminders
  set status = 'cancelled',
      last_error = 'Ventana de envío expirada (>15 min)',
      updated_at = now()
  where status = 'pending'
    and scheduled_for < now() - interval '15 minutes';

  -- 4c. Reclamar únicamente recordatorios vencidos dentro de la ventana válida [now - 15 min, now]
  return query
  with due as (
    select id
    from public.agenda_reminders
    where status = 'pending'
      and scheduled_for <= now()
      and scheduled_for >= now() - interval '15 minutes'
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

-- 5. Reserva atómica por (reminder_id, subscription_id, scheduled_for) segura ante concurrencia
--    Retorna:
--      'claimed'      -> esta ejecución adquirió el lock exclusivo y debe enviar el push
--      'already_sent' -> ya fue entregado anteriormente (omitir push)
--      'in_flight'    -> otra ejecución concurrente está enviando actualmente (omitir push)
--      'expired'      -> la suscripción expiró previamente para esta entrega (omitir push)
create or replace function public.claim_agenda_notification_delivery(
  p_reminder_id uuid,
  p_subscription_id uuid,
  p_user_id uuid,
  p_scheduled_for timestamptz
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_existing_status text;
begin
  -- Intento 1: insertar reserva atómica protegida por UNIQUE (reminder_id, subscription_id, scheduled_for)
  insert into public.agenda_notification_deliveries (
    reminder_id,
    subscription_id,
    user_id,
    scheduled_for,
    status
  )
  values (
    p_reminder_id,
    p_subscription_id,
    p_user_id,
    p_scheduled_for,
    'sending'
  )
  on conflict (reminder_id, subscription_id, scheduled_for) do nothing
  returning id into v_id;

  if v_id is not null then
    return 'claimed';
  end if;

  -- Intento 2: permitir reintento atómico únicamente si el intento previo quedó en 'failed'
  update public.agenda_notification_deliveries
  set status = 'sending',
      http_status = null,
      error_message = null
  where reminder_id = p_reminder_id
    and subscription_id = p_subscription_id
    and scheduled_for = p_scheduled_for
    and status = 'failed'
  returning id into v_id;

  if v_id is not null then
    return 'claimed';
  end if;

  -- Ya existe registro en 'sent', 'sending' o 'expired': no enviar duplicado
  select status
  into v_existing_status
  from public.agenda_notification_deliveries
  where reminder_id = p_reminder_id
    and subscription_id = p_subscription_id
    and scheduled_for = p_scheduled_for;

  if v_existing_status = 'sent' then
    return 'already_sent';
  elsif v_existing_status = 'expired' then
    return 'expired';
  else
    return 'in_flight';
  end if;
end;
$$;

revoke all on function public.claim_agenda_notification_delivery(uuid, uuid, uuid, timestamptz) from public;
grant execute on function public.claim_agenda_notification_delivery(uuid, uuid, uuid, timestamptz) to service_role;
