// Utilidad compartida de validación estricta de origen y CORS para Agenda AGENTX.
// Requiere definir el secreto ALLOWED_APP_ORIGIN en Supabase Secrets (sin comodín '*').

export function getAllowedOrigin(): string {
  return (Deno.env.get('ALLOWED_APP_ORIGIN') ?? '').trim().replace(/\/+$/, '')
}

export function isOriginAllowed(
  requestOrigin: string | null,
  options: { allowServerToServer?: boolean } = {},
): boolean {
  const allowedOrigin = getAllowedOrigin()
  if (!allowedOrigin) return false

  if (!requestOrigin) {
    return Boolean(options.allowServerToServer)
  }

  return requestOrigin.trim().replace(/\/+$/, '') === allowedOrigin
}

export function buildCorsHeaders(
  requestOrigin: string | null,
  methods: string,
  extraAllowHeaders: string = '',
): Record<string, string> {
  const allowedOrigin = getAllowedOrigin()
  const normalizedRequest = (requestOrigin ?? '').trim().replace(/\/+$/, '')
  const matched = Boolean(allowedOrigin && normalizedRequest === allowedOrigin)

  const baseAllowHeaders = 'authorization, x-client-info, apikey, content-type'
  const allowHeaders = extraAllowHeaders
    ? `${baseAllowHeaders}, ${extraAllowHeaders}`
    : baseAllowHeaders

  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': allowHeaders,
    'Access-Control-Allow-Methods': methods,
    Vary: 'Origin',
  }

  if (matched) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin
  }

  return headers
}
