import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { REMINDER_LEAD_OPTIONS } from '../data/calendars'
import { PAGE_META } from '../data/mockData'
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
} from '../services/notifications'
import type { NotificationPreferences, QueuedReminderOperation } from '../types/agenda'

interface SettingsPageProps {
  notificationPrefs: NotificationPreferences
  reminderQueue: QueuedReminderOperation[]
  onUpdateNotificationPrefs: (next: NotificationPreferences) => void
  onBackupRestored: (backup: AgendaBackupFile) => void
}

const LEAD_CHOICES = REMINDER_LEAD_OPTIONS.filter((opt) => opt.value !== null)

interface PendingImport {
  fileName: string
  backup: AgendaBackupFile
  summary: BackupSummary
}

export function SettingsPage({
  notificationPrefs,
  reminderQueue,
  onUpdateNotificationPrefs,
  onBackupRestored,
}: SettingsPageProps) {
  const meta = PAGE_META.settings
  const fileInputRef = useRef<HTMLInputElement | null>(null)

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

  const handleActivate = async () => {
    setIsBusy(true)
    setStatusMessage(null)
    try {
      const result = await activateWebPushSubscription()
      setStatusMessage(result.message)
      if (result.ok) {
        onUpdateNotificationPrefs({ ...notificationPrefs, enabled: true })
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
      const result = await deactivateWebPushSubscription()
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
      const result = await sendTestPushNotification()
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
              className={backupMessage.tone === 'error' ? 'form-error backup-status' : 'settings-feedback'}
              role="status"
            >
              {backupMessage.text}
            </p>
          )}
        </Card>

        <Card title="Notificaciones push" badge={pushState.text} narrow>
          <p className="settings-desc">
            Recibe recordatorios reales de tus eventos y tareas programadas incluso cuando AGENTX
            esté cerrada en tu iPhone (zona horaria <strong>America/Bogota</strong>).
          </p>

          {(envStatus.isTemporaryTunnel || !envStatus.isBackendConfigured) && (
            <div className="settings-callout">
              <strong>Pendiente para activar push definitivo</strong>
              <ul>
                {envStatus.isTemporaryTunnel && (
                  <li>
                    Estás en un origen temporal (<code>{envStatus.currentOrigin}</code>). Conviene
                    estabilizar la URL HTTPS de producción antes de registrar la suscripción
                    permanente.
                  </li>
                )}
                {!envStatus.isBackendConfigured && (
                  <li>
                    Falta configurar las variables de entorno de producción del proyecto aislado de
                    Supabase y la clave pública VAPID.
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
              ? ' (se enviarán automáticamente al conectar el backend con internet).'
              : '.'}
          </p>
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
