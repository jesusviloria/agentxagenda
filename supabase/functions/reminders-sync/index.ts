// Supabase Edge Function: reminders-sync
// Sincroniza de forma estrictamente idempotente la cola local de recordatorios del usuario autenticado.
// Reglas críticas de seguridad, concurrencia e idempotencia:
// 1. Valida estrictamente JWT + ALLOWED_APP_ORIGIN.
// 2. NUNCA revierte a 'pending' un recordatorio ya 'sent', 'processing' o 'failed' si scheduled_for no cambió.
// 3. NUNCA programa como 'pending' un recordatorio cuya hora ya pasó (> 2 min de gracia).
// 4. Usa actualizaciones condicionales (optimistic locking) en lugar de upsert ciego para evitar carreras con Cron.
// 5. Preserva el id de agenda_reminders y el historial completo de agenda_notification_deliveries al cancelar o reprogramar.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { buildCorsHeaders, isOriginAllowed } from '../_shared/cors.ts'

interface ReminderOpPayload {
  idempotencyKey: string
  action: 'upsert' | 'cancel'
  itemType: 'event' | 'task'
  itemId: string
  title: string
  body?: string
  scheduledForIso?: string
  targetUrl?: string
}

const PAST_GRACE_MS = 2 * 60_000

Deno.serve(async (req) => {
  const requestOrigin = req.headers.get('origin')
  const headers = buildCorsHeaders(requestOrigin, 'POST, OPTIONS')

  if (req.method === 'OPTIONS') {
    if (!isOriginAllowed(requestOrigin)) {
      return new Response('Origen no permitido', { status: 403, headers })
    }
    return new Response('ok', { headers })
  }

  if (!isOriginAllowed(requestOrigin)) {
    return new Response(JSON.stringify({ error: 'Origen no autorizado' }), {
      status: 403,
      headers: { ...headers, 'Content-Type': 'application/json' },
    })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Método no permitido' }), {
      status: 405,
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

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  )

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    return new Response(JSON.stringify({ error: 'Sesión inválida' }), {
      status: 401,
      headers: { ...headers, 'Content-Type': 'application/json' },
    })
  }

  try {
    const body = await req.json()
    const operations: ReminderOpPayload[] = Array.isArray(body?.operations) ? body.operations : []
    const nowMs = Date.now()

    let processed = 0
    let skipped = 0

    for (const op of operations.slice(0, 100)) {
      if (!op?.idempotencyKey || !op?.itemId) continue

      if (op.action === 'cancel' || !op.scheduledForIso) {
        // Cancelar solo recordatorios aún pendientes o en proceso (preserva historial 'sent' y deliveries)
        const { error } = await supabase
          .from('agenda_reminders')
          .update({ status: 'cancelled', last_error: null })
          .eq('user_id', user.id)
          .eq('idempotency_key', op.idempotencyKey)
          .in('status', ['pending', 'processing'])

        if (!error) processed += 1
        continue
      }

      const scheduledDate = new Date(op.scheduledForIso)
      const scheduledMs = scheduledDate.getTime()
      if (Number.isNaN(scheduledMs)) continue

      // Consultar estado existente para preservar idempotencia estricta
      const { data: existing, error: lookupError } = await supabase
        .from('agenda_reminders')
        .select('id, status, scheduled_for, last_error')
        .eq('user_id', user.id)
        .eq('idempotency_key', op.idempotencyKey)
        .maybeSingle()

      if (lookupError) continue

      const existingMs = existing?.scheduled_for ? Date.parse(existing.scheduled_for) : NaN
      const isSameSchedule = !Number.isNaN(existingMs) && existingMs === scheduledMs

      // 1. NUNCA volver a pasar a 'pending' un recordatorio ya enviado, en proceso o fallido para la misma fecha/hora
      if (
        existing &&
        isSameSchedule &&
        (existing.status === 'sent' ||
          existing.status === 'processing' ||
          existing.status === 'failed')
      ) {
        skipped += 1
        processed += 1
        continue
      }

      // 2. NUNCA programar un recordatorio cuya hora ya pasó más allá del margen de gracia (2 min)
      if (scheduledMs < nowMs - PAST_GRACE_MS) {
        if (existing && (existing.status === 'pending' || existing.status === 'processing')) {
          await supabase
            .from('agenda_reminders')
            .update({
              status: 'cancelled',
              last_error: 'Hora de recordatorio en el pasado',
            })
            .eq('id', existing.id)
            .in('status', ['pending', 'processing'])
        }
        skipped += 1
        processed += 1
        continue
      }

      const safeTitle = String(op.title || 'Agenda AGENTX').slice(0, 160)
      const safeBody = String(op.body || '').slice(0, 300)
      const safeTargetUrl =
        typeof op.targetUrl === 'string' && op.targetUrl.startsWith('/') ? op.targetUrl : '/'
      const nextScheduledIso = scheduledDate.toISOString()

      // 3a. Fila nueva: INSERT protegido contra colisiones concurrentes (sin sobrescribir una fila existente)
      if (!existing) {
        const { error } = await supabase.from('agenda_reminders').insert({
          user_id: user.id,
          idempotency_key: op.idempotencyKey,
          item_type: op.itemType === 'task' ? 'task' : 'event',
          item_id: op.itemId,
          title: safeTitle,
          body: safeBody,
          target_url: safeTargetUrl,
          timezone: 'America/Bogota',
          scheduled_for: nextScheduledIso,
          status: 'pending',
          attempts: 0,
          sent_at: null,
          last_error: null,
        })

        if (!error || error.code === '23505') {
          processed += 1
        }
        continue
      }

      // 3b. Misma fecha/hora: actualización condicional segura ante carreras con Cron
      if (isSameSchedule) {
        if (existing.status === 'pending') {
          const { error } = await supabase
            .from('agenda_reminders')
            .update({
              title: safeTitle,
              body: safeBody,
              target_url: safeTargetUrl,
              last_error: null,
            })
            .eq('id', existing.id)
            .eq('status', 'pending')

          if (!error) processed += 1
          continue
        }

        // Si estaba 'cancelled' por expiración o ya pasó su hora, NUNCA reactivar para la misma fecha/hora
        const wasExpiredCancel =
          typeof existing.last_error === 'string' &&
          (existing.last_error.startsWith('Ventana de envío expirada') ||
            existing.last_error.startsWith('Hora de recordatorio en el pasado'))

        if (existing.status === 'cancelled' && !wasExpiredCancel && scheduledMs > nowMs) {
          const { error } = await supabase
            .from('agenda_reminders')
            .update({
              title: safeTitle,
              body: safeBody,
              target_url: safeTargetUrl,
              status: 'pending',
              attempts: 0,
              sent_at: null,
              last_error: null,
            })
            .eq('id', existing.id)
            .eq('status', 'cancelled')

          if (!error) processed += 1
        } else {
          skipped += 1
          processed += 1
        }
        continue
      }

      // 3c. Reprogramación a una nueva fecha/hora futura: mantiene el mismo id y preserva el historial de deliveries
      const { error } = await supabase
        .from('agenda_reminders')
        .update({
          item_type: op.itemType === 'task' ? 'task' : 'event',
          item_id: op.itemId,
          title: safeTitle,
          body: safeBody,
          target_url: safeTargetUrl,
          timezone: 'America/Bogota',
          scheduled_for: nextScheduledIso,
          status: 'pending',
          attempts: 0,
          sent_at: null,
          last_error: null,
        })
        .eq('id', existing.id)
        .eq('scheduled_for', existing.scheduled_for)

      if (!error) processed += 1
    }

    return new Response(JSON.stringify({ ok: true, processed, skipped }), {
      status: 200,
      headers: { ...headers, 'Content-Type': 'application/json' },
    })
  } catch {
    return new Response(JSON.stringify({ error: 'Error procesando recordatorios' }), {
      status: 400,
      headers: { ...headers, 'Content-Type': 'application/json' },
    })
  }
})
