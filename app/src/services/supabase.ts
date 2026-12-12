import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  createSessionLifecycleController,
  type SessionEnsureResult,
  type SessionLifecycleController,
} from './sessionLifecycle'

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? ''
const supabaseAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? ''

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null

export const sessionLifecycle: SessionLifecycleController | null = supabase
  ? createSessionLifecycleController(supabase.auth)
  : null

/**
 * Verifica y, si el token está vencido o por vencer, renueva la sesión mediante un único
 * proceso en vuelo (single-flight) reutilizado por la PWA y la sincronización.
 */
export async function ensureValidSupabaseSession(reason?: string): Promise<SessionEnsureResult> {
  if (!sessionLifecycle) {
    return {
      status: 'no_session',
      session: null,
      accessToken: undefined,
    }
  }
  return sessionLifecycle.ensureValidSession(reason)
}

/**
 * Obtiene un access token vigente (renovándolo de forma segura si está expirado o por expirar).
 * Nunca devuelve un token vencido ni guarda tokens en claves propias de localStorage.
 */
export async function getCurrentAccessToken(): Promise<string | undefined> {
  if (!sessionLifecycle) return undefined
  try {
    return await sessionLifecycle.getValidAccessToken('getCurrentAccessToken')
  } catch {
    return undefined
  }
}
