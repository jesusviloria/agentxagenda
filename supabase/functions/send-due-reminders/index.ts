// Supabase Edge Function: send-due-reminders
// - Modo Cron ('dispatch_due'): servidor a servidor protegido por cabecera x-cron-secret
// - Modo Prueba ('test'): protegido por JWT + validación estricta de ALLOWED_APP_ORIGIN
// Protecciones contra duplicados, concurrencia y envíos fuera de horario:
// 1. claim_due_agenda_reminders recupera 'processing' atascados (> 3 min), expira > 15 min y reclama con FOR UPDATE SKIP LOCKED.
// 2. Verifica estado vigente contra agenda_events / agenda_tasks antes de despachar.
// 3. Reserva atómica en PostgreSQL vía claim_agenda_notification_delivery (UNIQUE + estado 'sending') ANTES de llamar a webpush.
// 4. Manejo aislado por recordatorio para que ningún fallo deje filas huérfanas en 'processing'.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import { buildCorsHeaders, isOriginAllowed } from '../_shared/cors.ts'

const MAX_DELIVERY_LATENESS_MS = 15 * 60_000

function configureVapid() {
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  const subject = Deno.env.get('VAPID_SUBJECT') || 'mailto:soporte@agenda-agentx.local'
  if (!publicKey || !privateKey) {
    throw new Error('Faltan secretos VAPID_PUBLIC_KEY o VAPID_PRIVATE_KEY en Supabase Secrets')
  }
  webpush.setVapidDetails(subject, publicKey, privateKey)
}

Deno.serve(async (req) => {
  const requestOrigin = req.headers.get('origin')
  const headers = buildCorsHeaders(requestOrigin, 'POST, OPTIONS', 'x-cron-secret')

  if (req.method === 'OPTIONS') {
    if (!isOriginAllowed(requestOrigin)) {
      return new Response('Origen no permitido', { status: 403, headers })
    }
    return new Response('ok', { headers })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Método no permitido' }), {
      status: 405,
      headers: { ...headers, 'Content-Type': 'application/json' },
    })
  }

  try {
    configureVapid()
    const payload = await req.json().catch(() => ({}))
    const action = payload?.action ?? 'dispatch_due'

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!

    // 1. Notificación de prueba: origen estable obligatorio + usuario autenticado
    if (action === 'test') {
      if (!isOriginAllowed(requestOrigin)) {
        return new Response(JSON.stringify({ error: 'Origen no autorizado' }), {
          status: 403,
          headers: { ...headers, 'Content-Type': 'application/json' },
        })
      }

      const authHeader = req.headers.get('Authorization')
      if (!authHeader?.startsWith('Bearer ')) {
        return new Response(JSON.stringify({ error: 'No autorizado' }), {
          status: 401,
          headers: { ...headers, 'Content-Type': 'application/json' },
        })
      }

      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      })
      const {
        data: { user },
        error: authError,
      } = await userClient.auth.getUser()

      if (authError || !user) {
        return new Response(JSON.stringify({ error: 'Sesión inválida' }), {
          status: 401,
          headers: { ...headers, 'Content-Type': 'application/json' },
        })
      }

      const admin = createClient(supabaseUrl, serviceRoleKey)
      const { data: subs } = await admin
        .from('agenda_push_subscriptions')
        .select('id, endpoint, p256dh, auth')
        .eq('user_id', user.id)
        .eq('active', true)

      let sent = 0
      for (const sub of subs ?? []) {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            JSON.stringify({
              title: 'Agenda AGENTX',
              body: 'Las notificaciones push reales están funcionando en tu dispositivo.',
              url: '/',
              tag: `agenda-test-${Date.now()}`,
            }),
          )
          sent += 1
        } catch (err: unknown) {
          const statusCode = (err as { statusCode?: number })?.statusCode
          if (statusCode === 404 || statusCode === 410) {
            await admin
              .from('agenda_push_subscriptions')
              .update({ active: false })
              .eq('id', sub.id)
          }
        }
      }

      return new Response(JSON.stringify({ ok: true, sent }), {
        status: 200,
        headers: { ...headers, 'Content-Type': 'application/json' },
      })
    }

    // 2. Despacho programado por Cron: requiere secreto interno CRON_SECRET
    if (!isOriginAllowed(requestOrigin, { allowServerToServer: true })) {
      return new Response(JSON.stringify({ error: 'Origen no autorizado' }), {
        status: 403,
        headers: { ...headers, 'Content-Type': 'application/json' },
      })
    }

    const expectedCronSecret = Deno.env.get('CRON_SECRET')
    const providedCronSecret = req.headers.get('x-cron-secret')
    if (!expectedCronSecret || providedCronSecret !== expectedCronSecret) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: { ...headers, 'Content-Type': 'application/json' },
      })
    }

    const admin = createClient(supabaseUrl, serviceRoleKey)
    const { data: dueReminders, error: claimError } = await admin.rpc(
      'claim_due_agenda_reminders',
      { p_limit: 50 },
    )

    if (claimError) {
      return new Response(JSON.stringify({ error: claimError.message }), {
        status: 500,
        headers: { ...headers, 'Content-Type': 'application/json' },
      })
    }

    let dispatchedCount = 0
    const nowMs = Date.now()

    for (const reminder of dueReminders ?? []) {
      const scheduledMs = Date.parse(reminder.scheduled_for)
      try {
        if (Number.isNaN(scheduledMs) || scheduledMs < nowMs - MAX_DELIVERY_LATENESS_MS) {
          await admin
            .from('agenda_reminders')
            .update({
              status: 'cancelled',
              last_error: 'Ventana de envío expirada (>15 min)',
            })
            .eq('id', reminder.id)
          continue
        }

        // Verificación adicional contra agenda_events / agenda_tasks para no notificar ítems eliminados o completados
        if (reminder.item_type === 'event') {
          const { data: eventRow } = await admin
            .from('agenda_events')
            .select('deleted_at, reminder_minutes_before')
            .eq('user_id', reminder.user_id)
            .eq('id', reminder.item_id)
            .maybeSingle()

          if (eventRow && (eventRow.deleted_at || eventRow.reminder_minutes_before === null)) {
            await admin
              .from('agenda_reminders')
              .update({
                status: 'cancelled',
                last_error: 'Evento eliminado o sin recordatorio activo',
              })
              .eq('id', reminder.id)
            continue
          }
        } else if (reminder.item_type === 'task') {
          const idsToCheck = [reminder.item_id]
          const keyParts = String(reminder.idempotency_key || '').split(':')
          if (keyParts.length >= 3 && keyParts[0] === 'task' && keyParts[1]) {
            idsToCheck.push(keyParts[1])
          }
          const { data: taskRows } = await admin
            .from('agenda_tasks')
            .select('id, deleted_at, completed, reminder_minutes_before')
            .eq('user_id', reminder.user_id)
            .in('id', idsToCheck)

          const shouldCancelTask = (taskRows ?? []).some((row) => {
            if (row.deleted_at) return true
            if (
              row.id === reminder.item_id &&
              (row.completed || row.reminder_minutes_before === null)
            ) {
              return true
            }
            return false
          })

          if (shouldCancelTask) {
            await admin
              .from('agenda_reminders')
              .update({
                status: 'cancelled',
                last_error: 'Tarea completada, eliminada o sin recordatorio activo',
              })
              .eq('id', reminder.id)
            continue
          }
        }

        const { data: subs } = await admin
          .from('agenda_push_subscriptions')
          .select('id, endpoint, p256dh, auth')
          .eq('user_id', reminder.user_id)
          .eq('active', true)

        let deliveredAny = false
        let hasInFlight = false
        let sentNowCount = 0
        let lastError: string | null = null

        for (const sub of subs ?? []) {
          // Reserva atómica en PostgreSQL ANTES de enviar el push (elimina carreras concurrentes)
          const { data: claimStatus, error: deliveryClaimError } = await admin.rpc(
            'claim_agenda_notification_delivery',
            {
              p_reminder_id: reminder.id,
              p_subscription_id: sub.id,
              p_user_id: reminder.user_id,
              p_scheduled_for: reminder.scheduled_for,
            },
          )

          if (deliveryClaimError) {
            lastError = deliveryClaimError.message
            continue
          }

          if (claimStatus === 'already_sent') {
            deliveredAny = true
            continue
          }

          if (claimStatus === 'in_flight') {
            hasInFlight = true
            continue
          }

          if (claimStatus !== 'claimed') {
            // 'expired' u otro estado terminal: no reenviar
            continue
          }

          try {
            await webpush.sendNotification(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              JSON.stringify({
                title: reminder.title,
                body: reminder.body || 'Recordatorio de Agenda AGENTX',
                url: reminder.target_url || '/',
                tag: `${reminder.idempotency_key}:${reminder.scheduled_for}`,
                itemType: reminder.item_type,
                itemId: reminder.item_id,
              }),
            )

            deliveredAny = true
            sentNowCount += 1
            await admin
              .from('agenda_notification_deliveries')
              .update({
                status: 'sent',
                http_status: 201,
                error_message: null,
              })
              .eq('reminder_id', reminder.id)
              .eq('subscription_id', sub.id)
              .eq('scheduled_for', reminder.scheduled_for)
          } catch (err: unknown) {
            const statusCode = (err as { statusCode?: number })?.statusCode ?? 500
            const message = err instanceof Error ? err.message : 'Push delivery error'
            lastError = message

            if (statusCode === 404 || statusCode === 410) {
              await admin
                .from('agenda_push_subscriptions')
                .update({ active: false })
                .eq('id', sub.id)
            }

            await admin
              .from('agenda_notification_deliveries')
              .update({
                status: statusCode === 404 || statusCode === 410 ? 'expired' : 'failed',
                http_status: statusCode,
                error_message: message.slice(0, 300),
              })
              .eq('reminder_id', reminder.id)
              .eq('subscription_id', sub.id)
              .eq('scheduled_for', reminder.scheduled_for)
          }
        }

        if (deliveredAny) {
          if (sentNowCount > 0) dispatchedCount += 1
          await admin
            .from('agenda_reminders')
            .update({ status: 'sent', sent_at: new Date().toISOString(), last_error: null })
            .eq('id', reminder.id)
        } else if (!hasInFlight) {
          const isExpired = scheduledMs < Date.now() - MAX_DELIVERY_LATENESS_MS
          const finalStatus = reminder.attempts >= 3 || isExpired ? 'failed' : 'pending'
          await admin
            .from('agenda_reminders')
            .update({ status: finalStatus, last_error: lastError ?? 'Sin suscripciones activas' })
            .eq('id', reminder.id)
        }
      } catch (reminderErr) {
        const message =
          reminderErr instanceof Error ? reminderErr.message : 'Error inesperado procesando envío'
        const isExpired = Number.isNaN(scheduledMs) || scheduledMs < Date.now() - MAX_DELIVERY_LATENESS_MS
        const finalStatus = reminder.attempts >= 3 || isExpired ? 'failed' : 'pending'
        await admin
          .from('agenda_reminders')
          .update({ status: finalStatus, last_error: message.slice(0, 300) })
          .eq('id', reminder.id)
      }
    }

    return new Response(JSON.stringify({ ok: true, dispatched: dispatchedCount }), {
      status: 200,
      headers: { ...headers, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error interno'
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...headers, 'Content-Type': 'application/json' },
    })
  }
})
