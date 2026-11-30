// Supabase Edge Function: reminders-sync
// Sincroniza de forma idempotente la cola local de recordatorios (upsert / cancel) del usuario autenticado.
// Valida estrictamente JWT + ALLOWED_APP_ORIGIN.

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

    let processed = 0
    for (const op of operations.slice(0, 100)) {
      if (!op?.idempotencyKey || !op?.itemId) continue

      if (op.action === 'cancel' || !op.scheduledForIso) {
        await supabase
          .from('agenda_reminders')
          .update({ status: 'cancelled' })
          .eq('user_id', user.id)
          .eq('idempotency_key', op.idempotencyKey)
        processed += 1
        continue
      }

      const scheduledDate = new Date(op.scheduledForIso)
      if (Number.isNaN(scheduledDate.getTime())) continue

      const { error } = await supabase.from('agenda_reminders').upsert(
        {
          user_id: user.id,
          idempotency_key: op.idempotencyKey,
          item_type: op.itemType === 'task' ? 'task' : 'event',
          item_id: op.itemId,
          title: String(op.title || 'Agenda AGENTX').slice(0, 160),
          body: String(op.body || '').slice(0, 300),
          target_url:
            typeof op.targetUrl === 'string' && op.targetUrl.startsWith('/')
              ? op.targetUrl
              : '/',
          timezone: 'America/Bogota',
          scheduled_for: scheduledDate.toISOString(),
          status: 'pending',
          last_error: null,
        },
        { onConflict: 'user_id,idempotency_key' },
      )

      if (!error) processed += 1
    }

    return new Response(JSON.stringify({ ok: true, processed }), {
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
