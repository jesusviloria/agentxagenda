import { applyTheme, loadTheme } from '../theme'
import {
  checkPendingImportRecovery,
  hasEmergencyPreImportBackup,
  hasRecoveryMarkerSync,
  recoverPendingImport,
  type ApplyBackupOptions,
  type PendingImportRecoveryStatus,
  type RecoverPendingImportResult,
} from './moduleBackupService'

export type AppBootstrapStatus = 'checking' | 'recovering' | 'ready' | 'blocked'

export interface AppBootstrapState {
  status: AppBootstrapStatus
  canMountApp: boolean
  message: string
  error: string | null
  recoveryStatusLabel: string | null
  hasEmergencyBackup: boolean
  lastRecoveryResult: RecoverPendingImportResult | null
}

export interface RunAppBootstrapCallbacks {
  onStateChange?: (state: AppBootstrapState) => void
  onMountApp?: () => void
  recoveryOptions?: ApplyBackupOptions
}

function describeRecoveryStatus(status: PendingImportRecoveryStatus): string {
  if (status.idbReadError) {
    return 'Error de acceso a IndexedDB (marcadores preservados)'
  }
  if (status.missingSnapshotForUncommittedMarker) {
    return 'Marcador no confirmado sin instantánea en IndexedDB'
  }
  if (status.committedCleanupPending) {
    return 'Importación confirmada · limpieza final pendiente'
  }
  if (status.snapshot?.phase === 'recovery_failed') {
    return 'Reversión previa incompleta · reintento requerido'
  }
  return `Operación interrumpida (fase: ${status.snapshot?.phase ?? status.marker?.phase ?? 'desconocida'})`
}

/**
 * Ejecuta la compuerta estricta de arranque ANTES de montar `<App />` o cualquier hook de datos:
 * 1) Comprueba el marcador síncrono de localStorage.
 * 2) Comprueba el estado real del protocolo WAL en IndexedDB.
 * 3) Si hay operación/recuperación/limpieza pendiente, la resuelve (single-flight).
 * 4) Solo llama a `onMountApp` y pasa a `ready` cuando el estado está verificado seguro.
 * 5) Si falla, pasa a `blocked` y jamás permite montar la aplicación normal.
 */
export async function runAppBootstrap(
  callbacks: RunAppBootstrapCallbacks = {},
): Promise<AppBootstrapState> {
  const emit = (state: AppBootstrapState): AppBootstrapState => {
    callbacks.onStateChange?.(state)
    return state
  }

  // Paso 1: Verificación síncrona del marcador + comprobación real en IndexedDB
  const hasMarker = hasRecoveryMarkerSync()
  emit({
    status: 'checking',
    canMountApp: false,
    message: 'Verificando integridad de datos…',
    error: null,
    recoveryStatusLabel: hasMarker ? 'Marcador de recuperación detectado' : null,
    hasEmergencyBackup: hasEmergencyPreImportBackup(),
    lastRecoveryResult: null,
  })

  const walStatus = await checkPendingImportRecovery()

  // Si no hay ninguna operación WAL pendiente, el estado es seguro para montar App
  if (!walStatus.pending) {
    const readyState = emit({
      status: 'ready',
      canMountApp: true,
      message: '',
      error: null,
      recoveryStatusLabel: null,
      hasEmergencyBackup: hasEmergencyPreImportBackup(),
      lastRecoveryResult: null,
    })
    callbacks.onMountApp?.()
    return readyState
  }

  // Paso 2: Existe operación pendiente (recuperación o limpieza tras committed)
  emit({
    status: 'recovering',
    canMountApp: false,
    message: 'Recuperando estado anterior…',
    error: null,
    recoveryStatusLabel: describeRecoveryStatus(walStatus),
    hasEmergencyBackup: hasEmergencyPreImportBackup(),
    lastRecoveryResult: null,
  })

  const recoveryResult = await recoverPendingImport(callbacks.recoveryOptions)

  if (!recoveryResult.ok || recoveryResult.recoveryRequired) {
    return emit({
      status: 'blocked',
      canMountApp: false,
      message: 'No se pudo completar la recuperación automática.',
      error:
        recoveryResult.error ||
        'La operación de importación anterior quedó inconclusa y requiere recuperación antes de abrir AGENTX Agenda.',
      recoveryStatusLabel: describeRecoveryStatus(walStatus),
      hasEmergencyBackup: hasEmergencyPreImportBackup(),
      lastRecoveryResult: recoveryResult,
    })
  }

  // Reaplicar tema visual en DOM si la recuperación restauró el tema previo
  try {
    applyTheme(loadTheme())
  } catch {
    // Entornos sin DOM completo
  }

  const readyState = emit({
    status: 'ready',
    canMountApp: true,
    message: '',
    error: null,
    recoveryStatusLabel: null,
    hasEmergencyBackup: hasEmergencyPreImportBackup(),
    lastRecoveryResult: recoveryResult,
  })
  callbacks.onMountApp?.()
  return readyState
}
