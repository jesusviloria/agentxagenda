// Supabase Edge Function: push-subscriptions
// Registra (POST) o desactiva (DELETE) la suscripción Web Push del usuario autenticado.
// Valida estrictamente JWT + ALLOWED_APP_ORIGIN (sin comodines '*').

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { buildCorsHeaders, getAllowedOrigin, isOriginAllowed } from '../_shared/cors.ts'

Deno.serve(async (req) => {
  const requestOrigin = req.headers.get('origin')
  const headers = buildCorsHeaders(requestOrigin, 'POST, DELETE, OPTIONS')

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

  const authHeader = req.headers.get('Authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'No autorizado' }), {
      status: 401,
      headers: { ...headers, 'Content-Type': 'application/json' },
    })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  })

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
    const allowedOrigin = getAllowedOrigin()

    if (req.method === 'POST') {
      const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : ''
      const p256dh = typeof body?.keys?.p256dh === 'string' ? body.keys.p256dh.trim() : ''
      const auth = typeof body?.keys?.auth === 'string' ? body.keys.auth.trim() : ''
      const appOrigin =
        typeof body?.appOrigin === 'string' ? body.appOrigin.trim().replace(/\/+$/, '') : ''
      const userAgent = typeof body?.userAgent === 'string' ? body.userAgent.slice(0, 300) : null

      if (!endpoint || !p256dh || !auth || !appOrigin) {
        return new Response(JSON.stringify({ error: 'Suscripción incompleta' }), {
          status: 400,
          headers: { ...headers, 'Content-Type': 'application/json' },
        })
      }

      if (appOrigin !== allowedOrigin) {
        return new Response(JSON.stringify({ error: 'appOrigin no coincide con el origen estable' }), {
          status: 403,
          headers: { ...headers, 'Content-Type': 'application/json' },
        })
      }

      const { error } = await supabase.from('agenda_push_subscriptions').upsert(
        {
          user_id: user.id,
          endpoint,
          p256dh,
          auth,
          app_origin: appOrigin,
          user_agent: userAgent,
          active: true,
          last_seen_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,endpoint' },
      )

      if (error) {
        return new Response(JSON.stringify({ error: error.message }), {
          status: 400,
          headers: { ...headers, 'Content-Type': 'application/json' },
        })
      }

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { ...headers, 'Content-Type': 'application/json' },
      })
    }

    if (req.method === 'DELETE') {
      const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : ''
      if (!endpoint) {
        return new Response(JSON.stringify({ error: 'Endpoint requerido' }), {
          status: 400,
          headers: { ...headers, 'Content-Type': 'application/json' },
        })
      }

      const { error } = await supabase
        .from('agenda_push_subscriptions')
        .update({ active: false })
        .eq('user_id', user.id)
        .eq('endpoint', endpoint)

      if (error) {
        return new Response(JSON.stringify({ error: error.message }), {
          status: 400,
          headers: { ...headers, 'Content-Type': 'application/json' },
        })
      }

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { ...headers, 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ error: 'Método no permitido' }), {
      status: 405,
      headers: { ...headers, 'Content-Type': 'application/json' },
    })
  } catch {
    return new Response(JSON.stringify({ error: 'Solicitud inválida' }), {
      status: 400,
      headers: { ...headers, 'Content-Type': 'application/json' },
    })
  }
})
