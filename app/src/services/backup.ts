import { DEFAULT_CALENDAR_ID } from '../data/calendars'
import type {
  CalendarCategory,
  CalendarEventItem,
  InboxItem,
  NotificationPreferences,
  QueuedReminderOperation,
  TaskItem,
} from '../types/agenda'
import { getBogotaNow } from '../utils/dateTime'
import { agendaStorage, DEFAULT_NOTIFICATION_PREFS } from './storage'
import { applyTheme, loadTheme, saveTheme } from './theme'
import type { ThemeMode } from './theme'

export interface AgendaBackupData {
  tasks: TaskItem[]
  events: CalendarEventItem[]
  calendars: CalendarCategory[]
  inbox: InboxItem[]
  theme: ThemeMode
  notificationPrefs: NotificationPreferences
  reminderQueue: QueuedReminderOperation[]
}

export interface AgendaBackupFile {
  app: 'Agenda AGENTX'
  schemaVersion: 1
  exportedAt: string
  data: AgendaBackupData
}

export interface BackupSummary {
  exportedAt: string
  tasksCount: number
  eventsCount: number
  calendarsCount: number
  inboxCount: number
  remindersCount: number
  theme: ThemeMode
}

export type BackupValidationResult =
  | { ok: true; backup: AgendaBackupFile; summary: BackupSummary }
  | { ok: false; error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidTask(value: unknown): value is TaskItem {
  if (!isRecord(value)) return false
  const priorityValid =
    value.priority === 'alta' || value.priority === 'media' || value.priority === 'baja'
  const recurrenceValid =
    value.recurrenceRule === undefined ||
    value.recurrenceRule === null ||
    value.recurrenceRule === 'daily' ||
    value.recurrenceRule === 'weekly' ||
    value.recurrenceRule === 'monthly' ||
    value.recurrenceRule === 'yearly'
  return (
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.completed === 'boolean' &&
    typeof value.createdAt === 'string' &&
    priorityValid &&
    recurrenceValid &&
    (value.description === undefined || typeof value.description === 'string') &&
    (value.dueDate === undefined || typeof value.dueDate === 'string') &&
    (value.dueTime === undefined || typeof value.dueTime === 'string') &&
    (value.calendarId === undefined || typeof value.calendarId === 'string') &&
    (value.completedAt === undefined || typeof value.completedAt === 'string') &&
    (value.updatedAt === undefined || typeof value.updatedAt === 'string') &&
    (value.recurrenceEndDate === undefined ||
      value.recurrenceEndDate === null ||
      typeof value.recurrenceEndDate === 'string') &&
    (value.parentTaskId === undefined ||
      value.parentTaskId === null ||
      typeof value.parentTaskId === 'string') &&
    (value.occurrenceDate === undefined ||
      value.occurrenceDate === null ||
      typeof value.occurrenceDate === 'string') &&
    (value.deletedAt === undefined ||
      value.deletedAt === null ||
      typeof value.deletedAt === 'string') &&
    (value.reminderMinutesBefore === undefined ||
      value.reminderMinutesBefore === null ||
      typeof value.reminderMinutesBefore === 'number')
  )
}

function isValidEvent(value: unknown): value is CalendarEventItem {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.date === 'string' &&
    typeof value.startTime === 'string' &&
    typeof value.endTime === 'string' &&
    typeof value.createdAt === 'string' &&
    (value.calendarId === undefined || typeof value.calendarId === 'string') &&
    (value.reminderMinutesBefore === undefined ||
      value.reminderMinutesBefore === null ||
      typeof value.reminderMinutesBefore === 'number') &&
    (value.notes === undefined || typeof value.notes === 'string') &&
    (value.updatedAt === undefined || typeof value.updatedAt === 'string') &&
    (value.deletedAt === undefined || value.deletedAt === null || typeof value.deletedAt === 'string')
  )
}

function isValidCalendar(value: unknown): value is CalendarCategory {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.color === 'string' &&
    typeof value.visible === 'boolean' &&
    (value.isDefault === undefined || typeof value.isDefault === 'boolean') &&
    (value.createdAt === undefined || typeof value.createdAt === 'string') &&
    (value.updatedAt === undefined || typeof value.updatedAt === 'string') &&
    (value.deletedAt === undefined || value.deletedAt === null || typeof value.deletedAt === 'string')
  )
}

function isValidInboxItem(value: unknown): value is InboxItem {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.content === 'string' &&
    typeof value.createdAt === 'string' &&
    (value.updatedAt === undefined || typeof value.updatedAt === 'string') &&
    (value.deletedAt === undefined || value.deletedAt === null || typeof value.deletedAt === 'string')
  )
}

function isValidReminderOp(value: unknown): value is QueuedReminderOperation {
  if (!isRecord(value)) return false
  return (
    typeof value.idempotencyKey === 'string' &&
    (value.action === 'upsert' || value.action === 'cancel') &&
    (value.itemType === 'event' || value.itemType === 'task') &&
    typeof value.itemId === 'string' &&
    typeof value.title === 'string' &&
    typeof value.body === 'string' &&
    typeof value.targetUrl === 'string' &&
    typeof value.updatedAt === 'string' &&
    typeof value.synced === 'boolean' &&
    (value.scheduledForIso === undefined || typeof value.scheduledForIso === 'string')
  )
}

/**
 * Crea el objeto de copia de seguridad incluyendo únicamente datos de Agenda AGENTX.
 * Nunca lee ni incluye tokens de autenticación, claves privadas ni secretos.
 */
export function buildBackupFile(): AgendaBackupFile {
  return {
    app: 'Agenda AGENTX',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    data: {
      tasks: agendaStorage.loadTasks(),
      events: agendaStorage.loadEvents(),
      calendars: agendaStorage.loadCalendars(),
      inbox: agendaStorage.loadInbox(),
      theme: loadTheme(),
      notificationPrefs: agendaStorage.loadNotificationPrefs(),
      reminderQueue: agendaStorage.loadReminderQueue(),
    },
  }
}

export function downloadBackupJson(backup: AgendaBackupFile): string {
  const { dateKey } = getBogotaNow()
  const filename = `agenda-agentx-backup-${dateKey}.json`
  const json = JSON.stringify(backup, null, 2)
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)

  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)

  return filename
}

export function validateBackupJson(rawText: string): BackupValidationResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return {
      ok: false,
      error: 'El archivo no tiene un formato JSON válido.',
    }
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Estructura de copia de seguridad no válida.' }
  }

  if (parsed.app !== 'Agenda AGENTX') {
    return {
      ok: false,
      error: 'Este archivo no corresponde a una copia de seguridad de Agenda AGENTX.',
    }
  }

  if (parsed.schemaVersion !== 1) {
    return {
      ok: false,
      error: 'Versión de copia de seguridad no compatible con esta versión de la aplicación.',
    }
  }

  if (!isRecord(parsed.data)) {
    return { ok: false, error: 'El archivo no contiene el bloque de datos esperado.' }
  }

  const rawData = parsed.data
  if (
    !Array.isArray(rawData.tasks) ||
    !Array.isArray(rawData.events) ||
    !Array.isArray(rawData.calendars) ||
    !Array.isArray(rawData.inbox)
  ) {
    return {
      ok: false,
      error: 'Faltan colecciones principales (tareas, eventos, calendarios o Inbox).',
    }
  }

  if (!rawData.tasks.every(isValidTask)) {
    return { ok: false, error: 'Una o más tareas del archivo tienen un formato inválido.' }
  }

  if (!rawData.events.every(isValidEvent)) {
    return { ok: false, error: 'Uno o más eventos del archivo tienen un formato inválido.' }
  }

  if (!rawData.calendars.every(isValidCalendar) || rawData.calendars.length === 0) {
    return {
      ok: false,
      error: 'La lista de calendarios del archivo está vacía o tiene un formato inválido.',
    }
  }

  if (!rawData.inbox.every(isValidInboxItem)) {
    return { ok: false, error: 'Uno o más elementos del Inbox tienen un formato inválido.' }
  }

  const rawQueue = rawData.reminderQueue ?? []
  if (!Array.isArray(rawQueue) || !rawQueue.every(isValidReminderOp)) {
    return {
      ok: false,
      error: 'La cola de recordatorios del archivo tiene un formato inválido.',
    }
  }

  const theme: ThemeMode = rawData.theme === 'dark' ? 'dark' : 'light'

  const rawPrefs = isRecord(rawData.notificationPrefs) ? rawData.notificationPrefs : null
  const notificationPrefs: NotificationPreferences = {
    enabled: typeof rawPrefs?.enabled === 'boolean' ? rawPrefs.enabled : false,
    defaultEventLeadMinutes:
      typeof rawPrefs?.defaultEventLeadMinutes === 'number'
        ? rawPrefs.defaultEventLeadMinutes
        : DEFAULT_NOTIFICATION_PREFS.defaultEventLeadMinutes,
    defaultTaskLeadMinutes:
      typeof rawPrefs?.defaultTaskLeadMinutes === 'number'
        ? rawPrefs.defaultTaskLeadMinutes
        : DEFAULT_NOTIFICATION_PREFS.defaultTaskLeadMinutes,
  }

  // Deduplicar calendarios por id y asegurar que los eventos apunten a un calendario válido
  const seenCalIds = new Set<string>()
  const calendars = rawData.calendars.filter((cal) => {
    if (seenCalIds.has(cal.id)) return false
    seenCalIds.add(cal.id)
    return true
  })

  const fallbackCalendarId =
    calendars.find((cal) => cal.id === DEFAULT_CALENDAR_ID)?.id ?? calendars[0].id

  const events = rawData.events.map((event) => ({
    ...event,
    calendarId:
      event.calendarId && seenCalIds.has(event.calendarId)
        ? event.calendarId
        : fallbackCalendarId,
  }))

  const exportedAt =
    typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString()

  const backup: AgendaBackupFile = {
    app: 'Agenda AGENTX',
    schemaVersion: 1,
    exportedAt,
    data: {
      tasks: rawData.tasks,
      events,
      calendars,
      inbox: rawData.inbox,
      theme,
      notificationPrefs,
      reminderQueue: rawQueue,
    },
  }

  return {
    ok: true,
    backup,
    summary: {
      exportedAt,
      tasksCount: backup.data.tasks.length,
      eventsCount: backup.data.events.length,
      calendarsCount: backup.data.calendars.length,
      inboxCount: backup.data.inbox.length,
      remindersCount: backup.data.reminderQueue.length,
      theme: backup.data.theme,
    },
  }
}

/**
 * Escribe la copia validada conservando exactamente las claves actuales de localStorage.
 */
export function applyBackupToStorage(backup: AgendaBackupFile): void {
  agendaStorage.saveCalendars(backup.data.calendars)
  agendaStorage.saveTasks(backup.data.tasks)
  agendaStorage.saveEvents(backup.data.events)
  agendaStorage.saveInbox(backup.data.inbox)
  agendaStorage.saveNotificationPrefs(backup.data.notificationPrefs)
  agendaStorage.saveReminderQueue(backup.data.reminderQueue)
  saveTheme(backup.data.theme)
  applyTheme(backup.data.theme)
}
