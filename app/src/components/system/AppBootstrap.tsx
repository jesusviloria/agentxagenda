import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  runAppBootstrap,
  type AppBootstrapState,
} from '../../services/backup/appBootstrap'
import {
  exportEmergencyPreImportBackup,
  hasEmergencyPreImportBackup,
} from '../../services/backup/moduleBackupService'

interface AppBootstrapProps {
  children: ReactNode
}

const INITIAL_STATE: AppBootstrapState = {
  status: 'checking',
  canMountApp: false,
  message: 'Verificando integridad de datos…',
  error: null,
  recoveryStatusLabel: null,
  hasEmergencyBackup: false,
  lastRecoveryResult: null,
}

/**
 * Compuerta real de arranque: se ejecuta ANTES de montar `<App />` y todos sus hooks
 * (`useWorkspaceModules`, `useAgendaData`, `useAuth`, sincronización con Supabase y recordatorios).
 * Solo renderiza `{children}` cuando el protocolo WAL confirma un estado 100% seguro.
 */
export function AppBootstrap({ children }: AppBootstrapProps) {
  const [bootState, setBootState] = useState<AppBootstrapState>(() => ({
    ...INITIAL_STATE,
    hasEmergencyBackup: hasEmergencyPreImportBackup(),
  }))
  const [exportNotice, setExportNotice] = useState<string | null>(null)
  const [isRetrying, setIsRetrying] = useState(false)

  const executeBootstrap = useCallback(async () => {
    setExportNotice(null)
    setIsRetrying(true)
    try {
      await runAppBootstrap({
        onStateChange: (next) => {
          setBootState(next)
        },
      })
    } finally {
      setIsRetrying(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void runAppBootstrap({
      onStateChange: (next) => {
        if (active) setBootState(next)
      },
    })
    return () => {
      active = false
    }
  }, [])

  if (bootState.canMountApp && bootState.status === 'ready') {
    return <>{children}</>
  }

  const handleExportEmergency = () => {
    const res = exportEmergencyPreImportBackup()
    setExportNotice(
      res.ok
        ? `Respaldo de emergencia descargado: ${res.fileName}`
        : res.error || 'No se pudo descargar el respaldo de emergencia.',
    )
  }

  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        background: 'var(--bg, #f6f7fb)',
        color: 'var(--text, #111827)',
      }}
      role={bootState.status === 'blocked' ? 'alert' : 'status'}
      aria-live="polite"
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: 460,
          padding: 24,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <strong style={{ fontSize: 16 }}>AGENTX Agenda</strong>
          <span className="tag">
            {bootState.status === 'blocked'
              ? 'Recuperación requerida'
              : bootState.status === 'recovering'
                ? 'Recuperando'
                : 'Verificando'}
          </span>
        </div>

        {bootState.status !== 'blocked' ? (
          <>
            <p style={{ margin: 0, fontSize: 15, fontWeight: 500 }}>{bootState.message}</p>
            <p className="task-meta" style={{ margin: 0 }}>
              Ningún módulo ni sincronización se iniciará hasta confirmar la integridad de tus datos locales.
            </p>
          </>
        ) : (
          <>
            <p style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
              Recuperación segura requerida antes de continuar
            </p>
            <p className="task-meta" style={{ margin: 0, lineHeight: 1.5 }}>
              {bootState.error}
            </p>
            {bootState.recoveryStatusLabel && (
              <div className="fin-preview-box" style={{ margin: 0 }}>
                <div className="fin-preview-title">Estado de recuperación</div>
                <span className="task-meta">{bootState.recoveryStatusLabel}</span>
              </div>
            )}

            {exportNotice && (
              <div className="notice-bar" style={{ margin: 0 }}>
                {exportNotice}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className="primary"
                disabled={isRetrying}
                onClick={() => void executeBootstrap()}
              >
                {isRetrying ? 'Reintentando recuperación…' : 'Reintentar recuperación segura'}
              </button>

              {bootState.hasEmergencyBackup && (
                <button
                  type="button"
                  className="secondary"
                  onClick={handleExportEmergency}
                >
                  Exportar respaldo de emergencia (.json)
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
