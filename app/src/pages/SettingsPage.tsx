import { useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { REMINDER_LEAD_OPTIONS } from '../data/calendars'
import { PAGE_META } from '../data/mockData'
import type { EmailAuthStatus } from '../hooks/useAuth'
import {
  applyBackupToStorage,
  buildBackupFile,
  downloadBackupJson,
  validateBackupJson,
} from '../services/backup'
import type { AgendaBackupFile, BackupSummary } from '../services/backup'
import {
  activateWebPushSubscription,
  deactivateWebPushSubscription,
  getPushEnvironmentStatus,
  sendTestPushNotification,
  syncReminderQueueWithBackend,
} from '../services/notifications'
import { getCurrentAccessToken } from '../services/supabase'
import type {
  NotificationPreferences,
  QueuedReminderOperation,
  TaskSyncStatus,
} from '../types/agenda'
import { formatTimestampEs } from '../utils/dateTime'

interface SettingsAuthProps {
  isConfigured: boolean
  isInitializing: boolean
  userEmail: string | null
  username: string | null
  status: EmailAuthStatus
  pendingEmail: string
  errorMessage: string | null
  onSignInWithPassword: (identifier: string, password: string) => Promise<boolean>
  onSendEmailAccess: (email: string) => Promise<boolean>
  onVerifyOtpCode: (code: string) => Promise<boolean>
  onResetEmailFlow: () => void
  onSignOut: () => Promise<void>
}

interface SettingsSyncProps {
  status: TaskSyncStatus
  pendingCount: number
  errorMessage: string | null
  lastSyncedAt: string | null
  onSyncNow: () => void
}

interface SettingsPageProps {
  auth: SettingsAuthProps
  sync: SettingsSyncProps
  notificationPrefs: NotificationPreferences
  reminderQueue: QueuedReminderOperation[]
  onUpdateNotificationPrefs: (next: NotificationPreferences) => void
  onBackupRestored: (backup: AgendaBackupFile) => void
  onReminderQueueUpdated: () => void
}

const LEAD_CHOICES = REMINDER_LEAD_OPTIONS.filter((opt) => opt.value !== null)

interface PendingImport {
  fileName: string
  backup: AgendaBackupFile
  summary: BackupSummary
}

export function SettingsPage({
  auth,
  sync,
  notificationPrefs,
  reminderQueue,
  onUpdateNotificationPrefs,
  onBackupRestored,
  onReminderQueueUpdated,
}: SettingsPageProps) {
  const meta = PAGE_META.settings
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [loginMethod, setLoginMethod] = useState<'password' | 'otp'>('password')
  const [identifierInput, setIdentifierInput] = useState('')
  const [passwordInput, setPasswordInput] = useState('')
  const [emailInput, setEmailInput] = useState('')
  const [otpInput, setOtpInput] = useState('')

  const [envStatus, setEnvStatus] = useState(() => getPushEnvironmentStatus())
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)

  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null)
  const [backupMessage, setBackupMessage] = useState<{
    tone: 'success' | 'error'
    text: string
  } | null>(null)

  const pendingQueueCount = reminderQueue.filter((item) => !item.synced).length

  const refreshEnvStatus = () => {
    setEnvStatus(getPushEnvironmentStatus())
  }

  const getAuthBadge = (): string => {
    if (!auth.isConfigured) return 'No configurado'
    if (auth.isInitializing) return 'Verificando…'
    if (auth.userEmail) return 'Sesión activa'
    if (auth.status === 'signing_in') return 'Iniciando sesión…'
    if (auth.status === 'sending') return 'Enviando…'
    if (auth.status === 'awaiting_verification' || auth.status === 'verifying') {
      return 'Esperando código'
    }
    return 'Sin sesión'
  }

  const getSyncLabel = (): string => {
    switch (sync.status) {
      case 'synced':
        return sync.lastSyncedAt
          ? `Sincronizado (${formatTimestampEs(sync.lastSyncedAt)})`
          : 'Sincronizado en Supabase'
      case 'syncing':
        return 'Sincronizando cambios…'
      case 'pending':
        return `${sync.pendingCount} ${sync.pendingCount === 1 ? 'cambio pendiente' : 'cambios pendientes'} de subir`
      case 'offline':
        return sync.pendingCount > 0
          ? `Sin conexión · ${sync.pendingCount} cambios guardados localmente`
          : 'Sin conexión · modo offline activo'
      case 'error':
        return sync.errorMessage
          ? `Error al sincronizar: ${sync.errorMessage}`
          : 'Error al sincronizar'
      default:
        return 'Solo almacenamiento local'
    }
  }

  const getStatusLabel = (): { text: string; tone: 'active' | 'denied' | 'idle' } => {
    if (envStatus.permission === 'denied') {
      return { text: 'Permiso denegado', tone: 'denied' }
    }
    if (notificationPrefs.enabled && envStatus.permission === 'granted') {
      return { text: 'Activadas', tone: 'active' }
    }
    return { text: 'No activadas', tone: 'idle' }
  }

  const pushState = getStatusLabel()

  const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const ok = await auth.onSignInWithPassword(identifierInput, passwordInput)
    if (ok) {
      setPasswordInput('')
      setIdentifierInput('')
    }
  }

  const handleEmailSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const ok = await auth.onSendEmailAccess(emailInput)
    if (ok) {
      setOtpInput('')
    }
  }

  const handleOtpSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const ok = await auth.onVerifyOtpCode(otpInput)
    if (ok) {
      setOtpInput('')
      setEmailInput('')
    }
  }

  const handleActivate = async () => {
    setIsBusy(true)
    setStatusMessage(null)
    try {
      const accessToken = await getCurrentAccessToken()
      const result = await activateWebPushSubscription(accessToken)
      setStatusMessage(result.message)
      if (result.ok) {
        onUpdateNotificationPrefs({ ...notificationPrefs, enabled: true })
        await syncReminderQueueWithBackend(accessToken)
        onReminderQueueUpdated()
      }
      refreshEnvStatus()
    } finally {
      setIsBusy(false)
    }
  }

  const handleDeactivate = async () => {
    setIsBusy(true)
    setStatusMessage(null)
    try {
      const accessToken = await getCurrentAccessToken()
      const result = await deactivateWebPushSubscription(accessToken)
      setStatusMessage(result.message)
      if (result.ok) {
        onUpdateNotificationPrefs({ ...notificationPrefs, enabled: false })
      }
      refreshEnvStatus()
    } finally {
      setIsBusy(false)
    }
  }

  const handleSendTest = async () => {
    setIsBusy(true)
    setStatusMessage(null)
    try {
      const accessToken = await getCurrentAccessToken()
      const result = await sendTestPushNotification(accessToken)
      setStatusMessage(result.message)
    } finally {
      setIsBusy(false)
    }
  }

  const handleExportBackup = () => {
    try {
      const backup = buildBackupFile()
      const fileName = downloadBackupJson(backup)
      setPendingImport(null)
      setBackupMessage({
        tone: 'success',
        text: `Copia de seguridad exportada correctamente (${fileName}).`,
      })
    } catch {
      setBackupMessage({
        tone: 'error',
        text: 'No se pudo generar el archivo de copia de seguridad.',
      })
    }
  }

  const handleTriggerImport = () => {
    setBackupMessage(null)
    fileInputRef.current?.click()
  }

  const handleImportFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    try {
      const rawText = await file.text()
      const validation = validateBackupJson(rawText)
      if (!validation.ok) {
        setPendingImport(null)
        setBackupMessage({ tone: 'error', text: validation.error })
        return
      }

      setBackupMessage(null)
      setPendingImport({
        fileName: file.name,
        backup: validation.backup,
        summary: validation.summary,
      })
    } catch {
      setPendingImport(null)
      setBackupMessage({
        tone: 'error',
        text: 'No se pudo leer el archivo seleccionado.',
      })
    }
  }

  const handleConfirmImport = () => {
    if (!pendingImport) return
    try {
      applyBackupToStorage(pendingImport.backup)
      onBackupRestored(pendingImport.backup)
      const { tasksCount, eventsCount, calendarsCount, inboxCount } = pendingImport.summary
      setPendingImport(null)
      setBackupMessage({
        tone: 'success',
        text: `Copia restaurada: ${tasksCount} tareas, ${eventsCount} eventos, ${calendarsCount} calendarios y ${inboxCount} elementos en Inbox.`,
      })
    } catch {
      setBackupMessage({
        tone: 'error',
        text: 'Ocurrió un error al guardar los datos importados en el dispositivo.',
      })
    }
  }

  return (
    <>
      <PageHeader title={meta.title} subtitle={meta.subtitle} />

      <div className="stack">
        <Card title="Cuenta y sincronización" badge={getAuthBadge()} narrow>
          {!auth.isConfigured ? (
            <p className="settings-desc">
              Supabase no está configurado en este entorno. La agenda sigue funcionando localmente
              sin conexión.
            </p>
          ) : auth.userEmail ? (
            <>
              <div className="auth-active-row">
                <div>
                  <div className="task-title">
                    {auth.username ? `@${auth.username}` : auth.userEmail}
                  </div>
                  <div className="task-meta">
                    {auth.username ? `${auth.userEmail} · ` : ''}
                    Sesión persistente para sincronización multidispositivo y push.
                  </div>
                  <div className="task-meta" style={{ marginTop: 4 }}>
                    Estado: <strong>{getSyncLabel()}</strong>
                  </div>
                </div>
                <div className="settings-actions">
                  <button
                    type="button"
                    className="secondary"
                    disabled={sync.status === 'syncing' || sync.status === 'offline'}
                    onClick={sync.onSyncNow}
                  >
                    {sync.status === 'syncing' ? 'Sincronizando…' : 'Sincronizar ahora'}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => void auth.onSignOut()}
                  >
                    Cerrar sesión
                  </button>
                </div>
              </div>
              <p className="task-meta" style={{ marginTop: 10, marginBottom: 0 }}>
                Se sincronizan automáticamente tareas, recurrencias, calendarios, eventos e Inbox entre
                todos tus dispositivos.
              </p>
            </>
          ) : auth.status === 'awaiting_verification' || auth.status === 'verifying' ? (
            <form onSubmit={(event) => void handleOtpSubmit(event)}>
              <p className="settings-desc">
                Enviamos un acceso a <strong>{auth.pendingEmail}</strong>. Ingresa aquí el código de
                6 dígitos recibido en tu correo.
              </p>

              <div className="field">
                <label htmlFor="auth-otp-input">Código de verificación (OTP)</label>
                <input
                  id="auth-otp-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={otpInput}
                  onChange={(event) => setOtpInput(event.target.value)}
                  placeholder="123456"
                  maxLength={10}
                  required
                />
              </div>

              {auth.errorMessage && <p className="form-error">{auth.errorMessage}</p>}

              <div className="settings-actions">
                <button
                  type="submit"
                  className="primary"
                  disabled={auth.status === 'verifying'}
                >
                  {auth.status === 'verifying' ? 'Verificando…' : 'Verificar código'}
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={auth.status === 'verifying'}
                  onClick={() => void auth.onSendEmailAccess(auth.pendingEmail)}
                >
                  Reenviar correo
                </button>
                <button
                  type="button"
                  className="ghost-btn"
                  disabled={auth.status === 'verifying'}
                  onClick={() => {
                    setOtpInput('')
                    setLoginMethod('password')
                    auth.onResetEmailFlow()
                  }}
                >
                  Volver a contraseña
                </button>
              </div>
            </form>
          ) : loginMethod === 'password' ? (
            <form onSubmit={(event) => void handlePasswordSubmit(event)}>
              <p className="settings-desc">
                Inicia sesión con tu usuario o correo y tu contraseña para sincronizar tareas,
                calendario, Inbox y notificaciones push entre tus dispositivos.
              </p>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="auth-identifier-input">Usuario o correo</label>
                  <input
                    id="auth-identifier-input"
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    autoComplete="username"
                    value={identifierInput}
                    onChange={(event) => setIdentifierInput(event.target.value)}
                    placeholder="jesusviloria"
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="auth-password-input">Contraseña</label>
                  <input
                    id="auth-password-input"
                    type="password"
                    autoComplete="current-password"
                    value={passwordInput}
                    onChange={(event) => setPasswordInput(event.target.value)}
                    placeholder="••••••••••••"
                    required
                  />
                </div>
              </div>

              {auth.errorMessage && <p className="form-error">{auth.errorMessage}</p>}

              <div className="settings-actions">
                <button
                  type="submit"
                  className="primary"
                  disabled={auth.status === 'signing_in' || auth.isInitializing}
                >
                  {auth.status === 'signing_in' ? 'Iniciando sesión…' : 'Iniciar sesión'}
                </button>
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => {
                    setLoginMethod('otp')
                    auth.onResetEmailFlow()
                  }}
                >
                  Usar código por correo (Magic Link / OTP)
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={(event) => void handleEmailSubmit(event)}>
              <p className="settings-desc">
                Acceso alternativo por correo electrónico (Magic Link / código OTP de 6 dígitos).
              </p>

              <div className="auth-inline-form">
                <div className="field auth-email-field">
                  <label htmlFor="auth-email-input">Usuario o correo electrónico</label>
                  <input
                    id="auth-email-input"
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    autoComplete="username"
                    value={emailInput}
                    onChange={(event) => setEmailInput(event.target.value)}
                    placeholder="jesusviloria o tu correo"
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="primary auth-submit-btn"
                  disabled={auth.status === 'sending' || auth.isInitializing}
                >
                  {auth.status === 'sending' ? 'Enviando…' : 'Enviar acceso'}
                </button>
              </div>

              {auth.errorMessage && <p className="form-error">{auth.errorMessage}</p>}

              <div className="settings-actions" style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => {
                    setLoginMethod('password')
                    auth.onResetEmailFlow()
                  }}
                >
                  ← Volver a usuario y contraseña
                </button>
              </div>
            </form>
          )}
        </Card>

        <Card title="Notificaciones push" badge={pushState.text} narrow>
          <p className="settings-desc">
            Recibe recordatorios reales de tus eventos y tareas programadas incluso cuando AGENTX
            esté cerrada en tu iPhone (zona horaria <strong>America/Bogota</strong>).
          </p>

          {(envStatus.isTemporaryTunnel || !envStatus.isBackendConfigured || !auth.userEmail) && (
            <div className="settings-callout">
              <strong>Requisitos para activar push definitivo</strong>
              <ul>
                {!auth.userEmail && (
                  <li>
                    Inicia sesión con tu usuario o correo en la tarjeta{' '}
                    <strong>Cuenta y sincronización</strong>.
                  </li>
                )}
                {envStatus.isTemporaryTunnel && (
                  <li>
                    Estás en un origen temporal (<code>{envStatus.currentOrigin}</code>). Abre la
                    app desde la URL estable de producción para registrar la suscripción
                    definitiva.
                  </li>
                )}
                {!envStatus.isBackendConfigured && (
                  <li>
                    Falta configurar las variables públicas de Supabase y VAPID en producción.
                  </li>
                )}
              </ul>
            </div>
          )}

          <div className="settings-actions">
            {pushState.tone !== 'active' ? (
              <button
                type="button"
                className="primary"
                disabled={isBusy}
                onClick={() => void handleActivate()}
              >
                Activar notificaciones
              </button>
            ) : (
              <button
                type="button"
                className="secondary"
                disabled={isBusy}
                onClick={() => void handleDeactivate()}
              >
                Desactivar notificaciones
              </button>
            )}

            <button
              type="button"
              className="secondary"
              disabled={isBusy}
              onClick={() => void handleSendTest()}
            >
              Enviar notificación de prueba
            </button>
          </div>

          {statusMessage && (
            <p className="settings-feedback" role="status">
              {statusMessage}
            </p>
          )}

          <div className="settings-divider" />

          <div className="field-row">
            <div className="field">
              <label htmlFor="pref-event-lead">Anticipación predeterminada para eventos</label>
              <select
                id="pref-event-lead"
                value={String(notificationPrefs.defaultEventLeadMinutes)}
                onChange={(e) =>
                  onUpdateNotificationPrefs({
                    ...notificationPrefs,
                    defaultEventLeadMinutes: Number(e.target.value),
                  })
                }
              >
                {LEAD_CHOICES.map((opt) => (
                  <option key={opt.label} value={String(opt.value)}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="pref-task-lead">Anticipación predeterminada para tareas con hora</label>
              <select
                id="pref-task-lead"
                value={String(notificationPrefs.defaultTaskLeadMinutes)}
                onChange={(e) =>
                  onUpdateNotificationPrefs({
                    ...notificationPrefs,
                    defaultTaskLeadMinutes: Number(e.target.value),
                  })
                }
              >
                {LEAD_CHOICES.map((opt) => (
                  <option key={opt.label} value={String(opt.value)}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <p className="task-meta">
            Cola local de recordatorios pendientes por sincronizar:{' '}
            <strong>{pendingQueueCount}</strong>
            {pendingQueueCount > 0
              ? ' (se enviarán automáticamente cuando tengas sesión activa y conexión en producción).'
              : '.'}
          </p>
        </Card>

        <Card title="Copia de seguridad local" badge="JSON" narrow>
          <p className="settings-desc">
            Respalda o transfiere tus datos antes de cambiar a la URL definitiva de producción.
            Incluye tareas, eventos, calendarios, colores, Inbox, tema, preferencias y cola local
            de recordatorios (sin tokens ni claves privadas).
          </p>

          <div className="settings-actions">
            <button type="button" className="primary" onClick={handleExportBackup}>
              Exportar copia de seguridad
            </button>
            <button type="button" className="secondary" onClick={handleTriggerImport}>
              Importar copia de seguridad
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="sr-only-input"
              aria-label="Seleccionar archivo JSON de copia de seguridad"
              onChange={(event) => void handleImportFileChange(event)}
            />
          </div>

          {pendingImport && (
            <div className="backup-confirm" role="alertdialog" aria-label="Confirmar importación">
              <strong>Confirmar restauración de copia de seguridad</strong>
              <p>
                Archivo validado: <code>{pendingImport.fileName}</code>
              </p>
              <ul>
                <li>Tareas: {pendingImport.summary.tasksCount}</li>
                <li>Eventos: {pendingImport.summary.eventsCount}</li>
                <li>Calendarios: {pendingImport.summary.calendarsCount}</li>
                <li>Inbox: {pendingImport.summary.inboxCount}</li>
                <li>Recordatorios en cola: {pendingImport.summary.remindersCount}</li>
                <li>Tema: {pendingImport.summary.theme === 'dark' ? 'Oscuro' : 'Claro'}</li>
              </ul>
              <p className="backup-warning">
                Esta acción sobrescribirá los datos locales actuales de este dispositivo.
              </p>
              <div className="settings-actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setPendingImport(null)}
                >
                  Cancelar
                </button>
                <button type="button" className="danger-btn" onClick={handleConfirmImport}>
                  Confirmar importación
                </button>
              </div>
            </div>
          )}

          {backupMessage && (
            <p
              className={
                backupMessage.tone === 'error' ? 'form-error backup-status' : 'settings-feedback'
              }
              role="status"
            >
              {backupMessage.text}
            </p>
          )}
        </Card>

        <Card title="Preferencias generales" narrow>
          {['Perfil personal', 'Apariencia', 'Preferencias de agenda', 'Privacidad y datos'].map(
            (section) => (
              <div className="list-row" key={section}>
                <div className="task-title">{section}</div>
                <span className="subtle">Próximamente ›</span>
              </div>
            ),
          )}
        </Card>
      </div>
    </>
  )
}
