-- ============================================================================
-- Agenda AGENTX — Privilegios SQL mínimos para tablas de notificaciones push
-- Migración aditiva e idempotente (conserva RLS y políticas existentes intactas)
-- ============================================================================

-- 1. agenda_push_subscriptions: CRUD bajo RLS para authenticated y service_role
grant select, insert, update, delete
  on table public.agenda_push_subscriptions
  to authenticated, service_role;

-- 2. agenda_reminders: CRUD bajo RLS para authenticated y service_role
grant select, insert, update, delete
  on table public.agenda_reminders
  to authenticated, service_role;

-- 3. agenda_notification_deliveries: solo lectura bajo RLS para authenticated;
--    CRUD completo para service_role (usado por send-due-reminders)
grant select
  on table public.agenda_notification_deliveries
  to authenticated;

grant select, insert, update, delete
  on table public.agenda_notification_deliveries
  to service_role;
