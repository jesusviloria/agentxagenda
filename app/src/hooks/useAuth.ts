import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from '../services/supabase'

export type EmailAuthStatus =
  | 'idle'
  | 'sending'
  | 'awaiting_verification'
  | 'verifying'
  | 'authenticated'
  | 'error'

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
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Demasiados intentos seguidos. Espera un minuto antes de solicitar otro acceso.'
  }
  if (lower.includes('expired') || lower.includes('invalid') || lower.includes('token')) {
    return 'El código es inválido o expiró. Solicita un nuevo acceso por correo.'
  }
  if (lower.includes('network') || lower.includes('fetch')) {
    return 'Sin conexión para contactar Supabase. Intenta nuevamente cuando tengas internet.'
  }
  return rawMessage || 'No se pudo completar la autenticación.'
}

export function useAuth() {
  const [session, setSession] = useState<Session | null>(null)
  const [isInitializing, setIsInitializing] = useState<boolean>(isSupabaseConfigured)
  const [status, setStatus] = useState<EmailAuthStatus>('idle')
  const [pendingEmail, setPendingEmail] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!supabase) return
    let mounted = true

    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return
        setSession(data.session)
        setStatus(data.session ? 'authenticated' : 'idle')
      })
      .catch(() => {
        if (!mounted) return
        setSession(null)
        setStatus('idle')
      })
      .finally(() => {
        if (mounted) setIsInitializing(false)
      })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return
      setSession(nextSession)
      if (nextSession) {
        setStatus('authenticated')
        setErrorMessage(null)
        setPendingEmail('')

        // Limpiar parámetros PKCE de la barra de direcciones sin recargar
        if (window.location.search.includes('code=')) {
          const cleanUrl = new URL(window.location.href)
          cleanUrl.searchParams.delete('code')
          window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.search}`)
        }
      } else {
        setStatus((current) =>
          current === 'awaiting_verification' || current === 'sending' ? current : 'idle',
        )
      }
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [])

  const sendEmailAccess = useCallback(async (emailInput: string): Promise<boolean> => {
    if (!supabase) {
      setErrorMessage('Supabase no está configurado en este entorno.')
      setStatus('error')
      return false
    }

    const email = emailInput.trim().toLowerCase()
    if (!email || !email.includes('@')) {
      setErrorMessage('Ingresa un correo electrónico válido.')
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
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: resolveEmailRedirectUrl(),
          shouldCreateUser: true,
        },
      })

      if (error) {
        setErrorMessage(mapAuthErrorMessage(error.message))
        setStatus('error')
        return false
      }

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
        setPendingEmail('')
        return true
      } catch {
        setErrorMessage('No se pudo verificar el código. Verifica tu conexión.')
        setStatus('awaiting_verification')
        return false
      }
    },
    [pendingEmail],
  )

  const resetEmailFlow = useCallback(() => {
    setPendingEmail('')
    setErrorMessage(null)
    setStatus(session ? 'authenticated' : 'idle')
  }, [session])

  const signOut = useCallback(async () => {
    if (!supabase) return
    setErrorMessage(null)
    try {
      await supabase.auth.signOut()
      setSession(null)
      setPendingEmail('')
      setStatus('idle')
    } catch {
      setErrorMessage('No se pudo cerrar la sesión. Intenta nuevamente.')
    }
  }, [])

  return {
    isConfigured: isSupabaseConfigured,
    isInitializing,
    session,
    userEmail: session?.user?.email ?? null,
    status,
    pendingEmail,
    errorMessage,
    sendEmailAccess,
    verifyOtpCode,
    resetEmailFlow,
    signOut,
  }
}
