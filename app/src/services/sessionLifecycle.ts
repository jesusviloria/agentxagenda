import type { Session } from '@supabase/supabase-js'

export type SessionErrorKind =
  | 'network'
  | 'timeout'
  | 'server_temporary'
  | 'revoked'
  | 'unknown'

export type SessionEnsureStatus =
  | 'valid'
  | 'refreshed'
  | 'no_session'
  | 'offline_preserved'
  | 'offline_expired'
  | 'temporary_error'
  | 'revoked'

export interface SessionEnsureResult {
  status: SessionEnsureStatus
  session: Session | null
  accessToken: string | undefined
  errorKind?: SessionErrorKind
  message?: string
}

export interface MinimalSupabaseAuthClient {
  getSession: () => Promise<{ data: { session: Session | null }; error: unknown }>
  refreshSession: () => Promise<{ data: { session: Session | null }; error: unknown }>
}

export interface SessionLifecycleOptions {
  /** Margen en segundos antes de `expires_at` para renovar preventivamente (default: 90s) */
  refreshMarginSeconds?: number
  /** Debounce en ms para agrupar ráfagas focus/pageshow/visibilitychange al despertar la PWA */
  resumeDebounceMs?: number
  /** Proveedor de conectividad inyectable para pruebas deterministas */
  isOnline?: () => boolean
  /** Reloj inyectable para pruebas deterministas */
  nowMs?: () => number
}

export const DEFAULT_REFRESH_MARGIN_SECONDS = 90
export const DEFAULT_RESUME_DEBOUNCE_MS = 350

export const SESSION_REVOKED_MESSAGE =
  'Tu sesión expiró o fue revocada. Inicia sesión nuevamente para continuar sincronizando. Tus datos locales permanecen intactos.'

function extractErrorMeta(error: unknown): {
  name: string
  code: string
  status: number | null
  message: string
} {
  if (!error || typeof error !== 'object') {
    return {
      name: '',
      code: '',
      status: null,
      message: typeof error === 'string' ? error : '',
    }
  }
  const errObj = error as Record<string, unknown>
  const name = typeof errObj.name === 'string' ? errObj.name : ''
  const code = typeof errObj.code === 'string' ? errObj.code : ''
  const status = typeof errObj.status === 'number' ? errObj.status : null
  const message = typeof errObj.message === 'string' ? errObj.message : ''
  return { name, code, status, message }
}

/**
 * Clasifica errores de autenticación/red para garantizar que NUNCA se cierre la sesión
 * por fallos temporales (offline, timeout, 5xx) y que solo se marque revocada cuando
 * Supabase invalida definitivamente el refresh token o la sesión.
 */
export function classifyAuthError(error: unknown): SessionErrorKind {
  const { name, code, status, message } = extractErrorMeta(error)
  const combined = `${name} ${code} ${message}`.toLowerCase()

  if (
    name === 'AuthRetryableFetchError' ||
    combined.includes('failed to fetch') ||
    combined.includes('networkerror') ||
    combined.includes('network request failed') ||
    combined.includes('load failed') ||
    combined.includes('err_internet_disconnected') ||
    combined.includes('offline')
  ) {
    return 'network'
  }

  if (
    name === 'AbortError' ||
    combined.includes('timeout') ||
    combined.includes('timed out') ||
    combined.includes('etimedout') ||
    status === 408 ||
    status === 504
  ) {
    return 'timeout'
  }

  if (status !== null && (status >= 500 || status === 429 || status === 0)) {
    return 'server_temporary'
  }

  if (
    combined.includes('refresh_token_not_found') ||
    combined.includes('invalid refresh token') ||
    combined.includes('refresh token not found') ||
    combined.includes('already used') ||
    combined.includes('invalid_grant') ||
    combined.includes('session_not_found') ||
    combined.includes('session from session_id claim in jwt does not exist') ||
    combined.includes('user_not_found') ||
    combined.includes('user_banned') ||
    combined.includes('token is expired or invalid') ||
    combined.includes('revoked')
  ) {
    return 'revoked'
  }

  // Errores 400/401/403 explícitos de AuthApiError durante refreshSession sin señal de red
  if (
    (name === 'AuthApiError' || name === 'AuthSessionMissingError') &&
    (status === 400 || status === 401 || status === 403)
  ) {
    return 'revoked'
  }

  return 'unknown'
}

export function isSessionTokenExpired(
  session: Pick<Session, 'expires_at'> | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!session || typeof session.expires_at !== 'number') return true
  return session.expires_at * 1000 <= nowMs
}

export function isSessionTokenExpiringSoon(
  session: Pick<Session, 'expires_at'> | null | undefined,
  nowMs: number = Date.now(),
  marginSeconds: number = DEFAULT_REFRESH_MARGIN_SECONDS,
): boolean {
  if (!session || typeof session.expires_at !== 'number') return true
  return session.expires_at * 1000 <= nowMs + Math.max(0, marginSeconds) * 1000
}

export interface BrowserLifecycleCallbacks {
  onSessionRecovered?: (session: Session, result: SessionEnsureResult) => void
  onSessionRevoked?: (result: SessionEnsureResult) => void
  onTemporaryError?: (result: SessionEnsureResult) => void
}

export interface SessionLifecycleController {
  ensureValidSession: (reason?: string) => Promise<SessionEnsureResult>
  getValidAccessToken: (reason?: string) => Promise<string | undefined>
  isRefreshInFlight: () => boolean
  attachBrowserLifecycleListeners: (callbacks: BrowserLifecycleCallbacks) => () => void
}

/**
 * Coordinador single-flight sobre `supabase.auth` (sin crear mecanismos paralelos):
 * - Reutiliza una única renovación en vuelo cuando coinciden eventos de PWA y sincronización.
 * - Garantiza que nunca se entreguen access tokens expirados a operaciones protegidas.
 * - Distingue errores temporales de revocaciones reales sin ejecutar signOut() por red/timeout.
 */
export function createSessionLifecycleController(
  authClient: MinimalSupabaseAuthClient,
  options: SessionLifecycleOptions = {},
): SessionLifecycleController {
  const refreshMarginSeconds = options.refreshMarginSeconds ?? DEFAULT_REFRESH_MARGIN_SECONDS
  const resumeDebounceMs = options.resumeDebounceMs ?? DEFAULT_RESUME_DEBOUNCE_MS
  const checkOnline =
    options.isOnline ??
    (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
  const getNowMs = options.nowMs ?? (() => Date.now())

  let inFlightEnsure: Promise<SessionEnsureResult> | null = null

  const runEnsure = async (): Promise<SessionEnsureResult> => {
    const now = getNowMs()

    let session: Session | null = null
    try {
      const { data, error } = await authClient.getSession()
      if (error) {
        const kind = classifyAuthError(error)
        if (kind === 'revoked') {
          return {
            status: 'revoked',
            session: null,
            accessToken: undefined,
            errorKind: 'revoked',
            message: SESSION_REVOKED_MESSAGE,
          }
        }
        return {
          status: 'temporary_error',
          session: null,
          accessToken: undefined,
          errorKind: kind,
          message: 'Error temporal al verificar la sesión. Se reintentará automáticamente.',
        }
      }
      session = data.session ?? null
    } catch (err) {
      const kind = classifyAuthError(err)
      return {
        status: kind === 'revoked' ? 'revoked' : 'temporary_error',
        session: null,
        accessToken: undefined,
        errorKind: kind,
        message:
          kind === 'revoked'
            ? SESSION_REVOKED_MESSAGE
            : 'No se pudo consultar la sesión temporalmente. Tus datos locales siguen disponibles.',
      }
    }

    if (!session) {
      return {
        status: 'no_session',
        session: null,
        accessToken: undefined,
      }
    }

    // Token vigente con margen holgado: reutilizar sin disparar renovaciones redundantes
    if (!isSessionTokenExpiringSoon(session, now, refreshMarginSeconds)) {
      return {
        status: 'valid',
        session,
        accessToken: session.access_token,
      }
    }

    const alreadyExpired = isSessionTokenExpired(session, now)

    // Sin conexión: nunca cerrar sesión; solo entregar token si aún no vence
    if (!checkOnline()) {
      return alreadyExpired
        ? {
            status: 'offline_expired',
            session,
            accessToken: undefined,
            errorKind: 'network',
            message:
              'Sin conexión para renovar la sesión. Tus cambios se guardan localmente y se sincronizarán al volver internet.',
          }
        : {
            status: 'offline_preserved',
            session,
            accessToken: session.access_token,
          }
    }

    // Token vencido o por vencer estando en línea: delegar la renovación al SDK de Supabase
    try {
      const { data, error } = await authClient.refreshSession()
      if (!error && data.session) {
        const fresh = data.session
        const freshNow = getNowMs()
        if (isSessionTokenExpired(fresh, freshNow)) {
          return {
            status: 'temporary_error',
            session: fresh,
            accessToken: undefined,
            errorKind: 'unknown',
            message: 'El token renovado ya estaba vencido. Verifica la hora del dispositivo.',
          }
        }
        return {
          status: 'refreshed',
          session: fresh,
          accessToken: fresh.access_token,
        }
      }

      const errorKind = classifyAuthError(error ?? 'refresh_failed')
      if (errorKind === 'revoked') {
        return {
          status: 'revoked',
          session: null,
          accessToken: undefined,
          errorKind: 'revoked',
          message: SESSION_REVOKED_MESSAGE,
        }
      }

      // Error temporal (red, timeout, 5xx): conservar sesión local, nunca entregar token vencido
      return {
        status: 'temporary_error',
        session,
        accessToken: alreadyExpired ? undefined : session.access_token,
        errorKind,
        message: 'Error temporal al renovar la sesión. Se reintentará al estabilizarse la conexión.',
      }
    } catch (err) {
      const errorKind = classifyAuthError(err)
      if (errorKind === 'revoked') {
        return {
          status: 'revoked',
          session: null,
          accessToken: undefined,
          errorKind: 'revoked',
          message: SESSION_REVOKED_MESSAGE,
        }
      }
      return {
        status: 'temporary_error',
        session,
        accessToken: alreadyExpired ? undefined : session.access_token,
        errorKind,
        message: 'Error temporal de red al renovar la sesión. Tus datos locales siguen intactos.',
      }
    }
  }

  const ensureValidSession = (_reason?: string): Promise<SessionEnsureResult> => {
    if (inFlightEnsure) {
      return inFlightEnsure
    }
    const promise = runEnsure().finally(() => {
      if (inFlightEnsure === promise) {
        inFlightEnsure = null
      }
    })
    inFlightEnsure = promise
    return promise
  }

  const getValidAccessToken = async (reason?: string): Promise<string | undefined> => {
    const result = await ensureValidSession(reason)
    return result.accessToken
  }

  const attachBrowserLifecycleListeners = (callbacks: BrowserLifecycleCallbacks): () => void => {
    if (typeof window === 'undefined') return () => {}

    let debounceTimer: number | null = null
    let disposed = false

    const executeRecovery = (reason: string) => {
      if (disposed) return
      void ensureValidSession(reason).then((result) => {
        if (disposed) return
        if ((result.status === 'refreshed' || result.status === 'valid') && result.session) {
          callbacks.onSessionRecovered?.(result.session, result)
        } else if (result.status === 'revoked') {
          callbacks.onSessionRevoked?.(result)
        } else if (result.status === 'temporary_error' || result.status === 'offline_expired') {
          callbacks.onTemporaryError?.(result)
        }
      })
    }

    const scheduleRecovery = (reason: string, immediate: boolean = false) => {
      if (disposed) return
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer)
        debounceTimer = null
      }
      if (immediate || resumeDebounceMs <= 0) {
        executeRecovery(reason)
        return
      }
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null
        executeRecovery(reason)
      }, resumeDebounceMs)
    }

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        scheduleRecovery('visibilitychange')
      }
    }

    const handlePageShow = () => {
      scheduleRecovery('pageshow')
    }

    const handleFocus = () => {
      scheduleRecovery('focus')
    }

    const handleOnline = () => {
      scheduleRecovery('online', true)
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }
    window.addEventListener('pageshow', handlePageShow)
    window.addEventListener('focus', handleFocus)
    window.addEventListener('online', handleOnline)

    return () => {
      disposed = true
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer)
        debounceTimer = null
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
      window.removeEventListener('pageshow', handlePageShow)
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener('online', handleOnline)
    }
  }

  return {
    ensureValidSession,
    getValidAccessToken,
    isRefreshInFlight: () => inFlightEnsure !== null,
    attachBrowserLifecycleListeners,
  }
}
