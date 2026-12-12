import { useCallback, useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { SESSION_REVOKED_MESSAGE } from '../services/sessionLifecycle'
import {
  ensureValidSupabaseSession,
  isSupabaseConfigured,
  sessionLifecycle,
  supabase,
} from '../services/supabase'

export type AuthStatus =
  | 'idle'
  | 'signing_in'
  | 'sending'
  | 'awaiting_verification'
  | 'verifying'
  | 'authenticated'
  | 'error'

export type EmailAuthStatus = AuthStatus

const PENDING_EMAIL_SESSION_KEY = 'agenda_agentx_pending_otp_email'

function loadPendingEmail(): string {
  try {
    return window.sessionStorage.getItem(PENDING_EMAIL_SESSION_KEY) ?? ''
  } catch {
    return ''
  }
}

function savePendingEmail(email: string): void {
  try {
    if (email) {
      window.sessionStorage.setItem(PENDING_EMAIL_SESSION_KEY, email)
    } else {
      window.sessionStorage.removeItem(PENDING_EMAIL_SESSION_KEY)
    }
  } catch {
    // Ignorar errores de sessionStorage en modo privado
  }
}

function resolveEmailRedirectUrl(): string {
  const stableUrl = (import.meta.env.VITE_APP_STABLE_URL as string | undefined)
    ?.trim()
    .replace(/\/+$/, '')
  if (typeof window === 'undefined') return stableUrl || ''
  if (stableUrl && window.location.origin === stableUrl) {
    return stableUrl
  }
  return window.location.origin
}

function mapAuthErrorMessage(rawMessage: string): string {
  const lower = rawMessage.toLowerCase()
  if (lower.includes('invalid login credentials') || lower.includes('invalid credentials')) {
    return 'Usuario o contraseña incorrectos.'
  }
  if (lower.includes('email not confirmed')) {
    return 'Tu cuenta requiere confirmar el correo electrónico antes de iniciar sesión.'
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Demasiados intentos seguidos. Espera un minuto antes de intentar nuevamente.'
  }
  if (lower.includes('expired') || lower.includes('invalid') || lower.includes('token')) {
    return 'El código es inválido o expiró. Solicita un nuevo acceso por correo.'
  }
  if (lower.includes('network') || lower.includes('fetch')) {
    return 'Sin conexión para contactar Supabase. Intenta nuevamente cuando tengas internet.'
  }
  return rawMessage || 'No se pudo completar la autenticación.'
}

async function resolveIdentifierToEmail(identifier: string): Promise<string | null> {
  const clean = identifier.trim().toLowerCase()
  if (!clean) return null
  if (clean.includes('@')) return clean
  if (!supabase) return null

  const { data, error } = await supabase.rpc('resolve_agenda_login_email', {
    p_identifier: clean,
  })
  if (error || typeof data !== 'string' || !data.includes('@')) {
    return null
  }
  return data.trim().toLowerCase()
}

export function useAuth() {
  const [session, setSession] = useState<Session | null>(null)
  const [username, setUsername] = useState<string | null>(null)
  const [isInitializing, setIsInitializing] = useState<boolean>(isSupabaseConfigured)
  const [pendingEmail, setPendingEmail] = useState<string>(() => loadPendingEmail())
  const [status, setStatus] = useState<AuthStatus>(() =>
    loadPendingEmail() ? 'awaiting_verification' : 'idle',
  )
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [sessionNotice, setSessionNotice] = useState<string | null>(null)

  const hadAuthenticatedSessionRef = useRef(false)
  const manualSignOutInProgressRef = useRef(false)

  const loadProfileUsername = useCallback(async (userId: string) => {
    if (!supabase) return
    try {
      const { data } = await supabase
        .from('agenda_profiles')
        .select('username')
        .eq('user_id', userId)
        .maybeSingle()
      setUsername(typeof data?.username === 'string' ? data.username : null)
    } catch {
      // No limpiar username existente si falló la consulta de perfil por red temporal
    }
  }, [])

  useEffect(() => {
    if (!supabase || !sessionLifecycle) return
    let mounted = true

    // 1. Recuperación inicial controlada al abrir o reabrir la PWA
    void ensureValidSupabaseSession('init')
      .then((result) => {
        if (!mounted) return
        if (result.session) {
          hadAuthenticatedSessionRef.current = true
          setSession(result.session)
          setStatus('authenticated')
          setSessionNotice(null)
          savePendingEmail('')
          setPendingEmail('')
          void loadProfileUsername(result.session.user.id)
        } else if (result.status === 'revoked') {
          hadAuthenticatedSessionRef.current = false
          setSession(null)
          setUsername(null)
          setSessionNotice(result.message ?? SESSION_REVOKED_MESSAGE)
          setStatus('idle')
        } else if (result.status === 'no_session') {
          setSession(null)
          setUsername(null)
          setStatus(loadPendingEmail() ? 'awaiting_verification' : 'idle')
        }
        // En `temporary_error` con session === null no se borra ningún dato ni se ejecuta signOut()
      })
      .finally(() => {
        if (mounted) setIsInitializing(false)
      })

    // 2. Suscripción oficial a eventos de Supabase Auth diferenciando cierre manual vs expiración
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return

      if (nextSession) {
        hadAuthenticatedSessionRef.current = true
        setSession(nextSession)
        setStatus('authenticated')
        setErrorMessage(null)
        setSessionNotice(null)
        savePendingEmail('')
        setPendingEmail('')
        void loadProfileUsername(nextSession.user.id)

        // Limpiar parámetros PKCE de la barra de direcciones sin recargar
        if (window.location.search.includes('code=')) {
          const cleanUrl = new URL(window.location.href)
          cleanUrl.searchParams.delete('code')
          window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.search}`)
        }
        return
      }

      if (event === 'SIGNED_OUT') {
        const wasManual = manualSignOutInProgressRef.current
        const wasAuthenticated = hadAuthenticatedSessionRef.current
        manualSignOutInProgressRef.current = false
        hadAuthenticatedSessionRef.current = false

        setSession(null)
        setUsername(null)
        if (!wasManual && wasAuthenticated) {
          setSessionNotice(SESSION_REVOKED_MESSAGE)
        }
        setStatus((current) =>
          current === 'awaiting_verification' || current === 'sending' || current === 'signing_in'
            ? current
            : 'idle',
        )
        return
      }

      if (event === 'INITIAL_SESSION') {
        setSession(null)
        setUsername(null)
        setStatus((current) =>
          current === 'awaiting_verification' || current === 'sending' || current === 'signing_in'
            ? current
            : 'idle',
        )
      }
    })

    // 3. Recuperación controlada en ciclo de vida PWA (pageshow, focus, online, visibilitychange)
    const detachLifecycle = sessionLifecycle.attachBrowserLifecycleListeners({
      onSessionRecovered: (recoveredSession, result) => {
        if (!mounted) return
        hadAuthenticatedSessionRef.current = true
        if (result.status === 'refreshed') {
          setSession(recoveredSession)
          setStatus('authenticated')
          setSessionNotice(null)
        } else {
          setSession((prev) =>
            prev?.access_token === recoveredSession.access_token ? prev : recoveredSession,
          )
        }
      },
      onSessionRevoked: (result) => {
        if (!mounted) return
        hadAuthenticatedSessionRef.current = false
        setSession(null)
        setUsername(null)
        setSessionNotice(result.message ?? SESSION_REVOKED_MESSAGE)
        setStatus('idle')
      },
    })

    return () => {
      mounted = false
      detachLifecycle()
      subscription.unsubscribe()
    }
  }, [loadProfileUsername])

  const signInWithPassword = useCallback(
    async (identifierInput: string, passwordInput: string): Promise<boolean> => {
      if (!supabase) {
        setErrorMessage('Supabase no está configurado en este entorno.')
        setStatus('error')
        return false
      }

      const identifier = identifierInput.trim()
      if (!identifier || !passwordInput) {
        setErrorMessage('Ingresa tu usuario (o correo) y tu contraseña.')
        setStatus('error')
        return false
      }

      if (!navigator.onLine) {
        setErrorMessage('Necesitas conexión a internet para iniciar sesión.')
        setStatus('error')
        return false
      }

      setStatus('signing_in')
      setErrorMessage(null)

      try {
        const resolvedEmail = await resolveIdentifierToEmail(identifier)
        if (!resolvedEmail) {
          setErrorMessage('Usuario o contraseña incorrectos.')
          setStatus('error')
          return false
        }

        const { data, error } = await supabase.auth.signInWithPassword({
          email: resolvedEmail,
          password: passwordInput,
        })

        if (error || !data.session) {
          setErrorMessage(mapAuthErrorMessage(error?.message ?? 'Invalid login credentials'))
          setStatus('error')
          return false
        }

        setSession(data.session)
        setStatus('authenticated')
        savePendingEmail('')
        setPendingEmail('')
        void loadProfileUsername(data.session.user.id)
        return true
      } catch {
        setErrorMessage('No se pudo conectar con Supabase. Verifica tu conexión.')
        setStatus('error')
        return false
      }
    },
    [loadProfileUsername],
  )

  const sendEmailAccess = useCallback(async (identifierInput: string): Promise<boolean> => {
    if (!supabase) {
      setErrorMessage('Supabase no está configurado en este entorno.')
      setStatus('error')
      return false
    }

    const raw = identifierInput.trim().toLowerCase()
    if (!raw) {
      setErrorMessage('Ingresa tu usuario o correo electrónico.')
      setStatus('error')
      return false
    }

    if (!navigator.onLine) {
      setErrorMessage('Necesitas conexión a internet para recibir el acceso por correo.')
      setStatus('error')
      return false
    }

    setStatus('sending')
    setErrorMessage(null)

    try {
      const email = await resolveIdentifierToEmail(raw)
      if (!email) {
        setErrorMessage('No encontramos una cuenta asociada a ese usuario o correo.')
        setStatus('error')
        return false
      }

      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: resolveEmailRedirectUrl(),
          shouldCreateUser: false,
        },
      })

      if (error) {
        setErrorMessage(mapAuthErrorMessage(error.message))
        setStatus('error')
        return false
      }

      savePendingEmail(email)
      setPendingEmail(email)
      setStatus('awaiting_verification')
      return true
    } catch {
      setErrorMessage('No se pudo enviar el correo de acceso. Verifica tu conexión.')
      setStatus('error')
      return false
    }
  }, [])

  const verifyOtpCode = useCallback(
    async (codeInput: string): Promise<boolean> => {
      if (!supabase || !pendingEmail) return false
      const token = codeInput.replace(/\s+/g, '')
      if (token.length < 6) {
        setErrorMessage('Ingresa el código de 6 dígitos recibido en tu correo.')
        return false
      }

      setStatus('verifying')
      setErrorMessage(null)

      try {
        const { data, error } = await supabase.auth.verifyOtp({
          email: pendingEmail,
          token,
          type: 'email',
        })

        if (error || !data.session) {
          setErrorMessage(mapAuthErrorMessage(error?.message ?? 'Código inválido'))
          setStatus('awaiting_verification')
          return false
        }

        setSession(data.session)
        setStatus('authenticated')
        savePendingEmail('')
        setPendingEmail('')
        void loadProfileUsername(data.session.user.id)
        return true
      } catch {
        setErrorMessage('No se pudo verificar el código. Verifica tu conexión.')
        setStatus('awaiting_verification')
        return false
      }
    },
    [pendingEmail, loadProfileUsername],
  )

  const resetEmailFlow = useCallback(() => {
    savePendingEmail('')
    setPendingEmail('')
    setErrorMessage(null)
    setStatus(session ? 'authenticated' : 'idle')
  }, [session])

  const signOut = useCallback(async () => {
    if (!supabase) return
    setErrorMessage(null)
    setSessionNotice(null)
    manualSignOutInProgressRef.current = true
    try {
      await supabase.auth.signOut()
      hadAuthenticatedSessionRef.current = false
      setSession(null)
      setUsername(null)
      savePendingEmail('')
      setPendingEmail('')
      setStatus('idle')
    } catch {
      manualSignOutInProgressRef.current = false
      setErrorMessage('No se pudo cerrar la sesión. Intenta nuevamente.')
    }
  }, [])

  return {
    isConfigured: isSupabaseConfigured,
    isInitializing,
    session,
    userEmail: session?.user?.email ?? null,
    username,
    status,
    pendingEmail,
    errorMessage,
    sessionNotice,
    signInWithPassword,
    sendEmailAccess,
    verifyOtpCode,
    resetEmailFlow,
    signOut,
  }
}
