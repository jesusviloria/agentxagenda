import { DEFAULT_CALENDAR_ID, INITIAL_CALENDARS } from '../data/calendars'
import type {
  CalendarCategory,
  CalendarEventItem,
  EntitySyncQueueItem,
  InboxItem,
  NotificationPreferences,
  QueuedReminderOperation,
  TaskItem,
  TaskSyncQueueItem,
} from '../types/agenda'

// Claves existentes (NO modificar para conservar todos los datos del usuario)
const STORAGE_KEYS = {
  tasks: 'agenda_agentx_tasks_v1',
  events: 'agenda_agentx_events_v1',
  inbox: 'agenda_agentx_inbox_v1',
  // Claves aditivas para calendarios, notificaciones, sincronización y zoom
  calendars: 'agenda_agentx_calendars_v1',
  calendarsSeeded: 'agenda_agentx_calendars_seeded_v1',
  notificationPrefs: 'agenda_agentx_notification_prefs_v1',
  reminderQueue: 'agenda_agentx_reminder_queue_v1',
  taskSyncQueue: 'agenda_agentx_task_sync_queue_v1',
  entitySyncQueue: 'agenda_agentx_entity_sync_queue_v1',
  preSyncBackup: 'agenda_agentx_pre_sync_backup_v1',
  syncedUsers: 'agenda_agentx_synced_users_v1',
  calendarZoom: 'agenda_agentx_cal_zoom_v1',
} as const

export const SEEDED_EPOCH_ISO = '1970-01-01T00:00:00.000Z'

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  enabled: false,
  defaultEventLeadMinutes: 15,
  defaultTaskLeadMinutes: 15,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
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
    (value.projectId === undefined ||
      value.projectId === null ||
      typeof value.projectId === 'string') &&
    (value.isNextAction === undefined || typeof value.isNextAction === 'boolean') &&
    (value.projectLogEntryId === undefined ||
      value.projectLogEntryId === null ||
      typeof value.projectLogEntryId === 'string') &&
    (value.reminderMinutesBefore === undefined ||
      value.reminderMinutesBefore === null ||
      typeof value.reminderMinutesBefore === 'number')
  )
}

function isValidTaskSyncQueueItem(value: unknown): value is TaskSyncQueueItem {
  if (!isRecord(value)) return false
  return (
    typeof value.taskId === 'string' &&
    (value.action === 'upsert' || value.action === 'delete') &&
    typeof value.updatedAt === 'string'
  )
}

function isValidEntitySyncQueueItem(value: unknown): value is EntitySyncQueueItem {
  if (!isRecord(value)) return false
  return (
    (value.entity === 'calendar' || value.entity === 'event' || value.entity === 'inbox') &&
    typeof value.id === 'string' &&
    (value.action === 'upsert' || value.action === 'delete') &&
    typeof value.updatedAt === 'string'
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

function isValidQueuedReminder(value: unknown): value is QueuedReminderOperation {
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

function readCollection<T>(key: string, validator: (item: unknown) => item is T): T[] {
  try {
    const raw = window.localStorage.getItem(key)
    if (raw === null) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(validator)
  } catch {
    return []
  }
}

function writeCollection<T>(key: string, items: T[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(items))
  } catch {
    // Ignorar errores de cuota o modo privado sin bloquear la interfaz
  }
}

export const agendaStorage = {
  loadTasks(): TaskItem[] {
    return readCollection(STORAGE_KEYS.tasks, isValidTask)
  },
  saveTasks(tasks: TaskItem[]): void {
    writeCollection(STORAGE_KEYS.tasks, tasks)
  },

  loadEvents(): CalendarEventItem[] {
    // Asignar de forma segura el calendario JESÚS a eventos antiguos sin calendarId
    return readCollection(STORAGE_KEYS.events, isValidEvent).map((event) => ({
      ...event,
      calendarId: event.calendarId || DEFAULT_CALENDAR_ID,
    }))
  },
  saveEvents(events: CalendarEventItem[]): void {
    writeCollection(STORAGE_KEYS.events, events)
  },

  loadInbox(): InboxItem[] {
    return readCollection(STORAGE_KEYS.inbox, isValidInboxItem)
  },
  saveInbox(items: InboxItem[]): void {
    writeCollection(STORAGE_KEYS.inbox, items)
  },

  loadCalendars(): CalendarCategory[] {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEYS.calendars)
      const alreadySeeded = window.localStorage.getItem(STORAGE_KEYS.calendarsSeeded) === '1'

      if (raw !== null) {
        const parsed: unknown = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(isValidCalendar)
          if (valid.length > 0) {
            // Deduplicar por id por seguridad
            const seen = new Set<string>()
            return valid.filter((cal) => {
              if (seen.has(cal.id)) return false
              seen.add(cal.id)
              return true
            })
          }
        }
      }

      if (!alreadySeeded) {
        const seeded = INITIAL_CALENDARS.map((cal) => ({
          ...cal,
          createdAt: SEEDED_EPOCH_ISO,
          updatedAt: SEEDED_EPOCH_ISO,
        }))
        window.localStorage.setItem(STORAGE_KEYS.calendars, JSON.stringify(seeded))
        window.localStorage.setItem(STORAGE_KEYS.calendarsSeeded, '1')
        return seeded
      }

      // Respaldo de seguridad si la lista quedó vacía
      return [{ ...INITIAL_CALENDARS[0], createdAt: SEEDED_EPOCH_ISO, updatedAt: SEEDED_EPOCH_ISO }]
    } catch {
      return INITIAL_CALENDARS.map((cal) => ({
        ...cal,
        createdAt: SEEDED_EPOCH_ISO,
        updatedAt: SEEDED_EPOCH_ISO,
      }))
    }
  },
  saveCalendars(calendars: CalendarCategory[]): void {
    writeCollection(STORAGE_KEYS.calendars, calendars)
    try {
      window.localStorage.setItem(STORAGE_KEYS.calendarsSeeded, '1')
    } catch {
      // Ignorar errores de almacenamiento
    }
  },

  loadNotificationPrefs(): NotificationPreferences {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEYS.notificationPrefs)
      if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS }
      const parsed: unknown = JSON.parse(raw)
      if (!isRecord(parsed)) return { ...DEFAULT_NOTIFICATION_PREFS }
      return {
        enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : false,
        defaultEventLeadMinutes:
          typeof parsed.defaultEventLeadMinutes === 'number'
            ? parsed.defaultEventLeadMinutes
            : DEFAULT_NOTIFICATION_PREFS.defaultEventLeadMinutes,
        defaultTaskLeadMinutes:
          typeof parsed.defaultTaskLeadMinutes === 'number'
            ? parsed.defaultTaskLeadMinutes
            : DEFAULT_NOTIFICATION_PREFS.defaultTaskLeadMinutes,
      }
    } catch {
      return { ...DEFAULT_NOTIFICATION_PREFS }
    }
  },
  saveNotificationPrefs(prefs: NotificationPreferences): void {
    try {
      window.localStorage.setItem(STORAGE_KEYS.notificationPrefs, JSON.stringify(prefs))
    } catch {
      // Ignorar errores de almacenamiento
    }
  },

  loadReminderQueue(): QueuedReminderOperation[] {
    return readCollection(STORAGE_KEYS.reminderQueue, isValidQueuedReminder)
  },
  saveReminderQueue(queue: QueuedReminderOperation[]): void {
    writeCollection(STORAGE_KEYS.reminderQueue, queue)
  },

  loadTaskSyncQueue(): TaskSyncQueueItem[] {
    return readCollection(STORAGE_KEYS.taskSyncQueue, isValidTaskSyncQueueItem)
  },
  saveTaskSyncQueue(queue: TaskSyncQueueItem[]): void {
    writeCollection(STORAGE_KEYS.taskSyncQueue, queue)
  },

  loadEntitySyncQueue(): EntitySyncQueueItem[] {
    return readCollection(STORAGE_KEYS.entitySyncQueue, isValidEntitySyncQueueItem)
  },
  saveEntitySyncQueue(queue: EntitySyncQueueItem[]): void {
    writeCollection(STORAGE_KEYS.entitySyncQueue, queue)
  },

  hasUserCompletedInitialSync(userId: string): boolean {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEYS.syncedUsers)
      if (!raw) return false
      const parsed: unknown = JSON.parse(raw)
      return Array.isArray(parsed) && parsed.includes(userId)
    } catch {
      return false
    }
  },
  markUserCompletedInitialSync(userId: string): void {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEYS.syncedUsers)
      const parsed: unknown = raw ? JSON.parse(raw) : []
      const list = Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === 'string')
        : []
      if (!list.includes(userId)) {
        list.push(userId)
        window.localStorage.setItem(STORAGE_KEYS.syncedUsers, JSON.stringify(list))
      }
    } catch {
      // Ignorar errores de almacenamiento
    }
  },

  savePreSyncBackup(backupJson: string): void {
    try {
      window.localStorage.setItem(STORAGE_KEYS.preSyncBackup, backupJson)
    } catch {
      // Ignorar errores de cuota
    }
  },
  loadPreSyncBackup(): string | null {
    try {
      return window.localStorage.getItem(STORAGE_KEYS.preSyncBackup)
    } catch {
      return null
    }
  },

  loadCalendarZoom(fallback: number = 64): number {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEYS.calendarZoom)
      if (!raw) return fallback
      const parsed = Number(raw)
      if (Number.isFinite(parsed) && parsed >= 36 && parsed <= 128) {
        return Math.round(parsed)
      }
      return fallback
    } catch {
      return fallback
    }
  },
  saveCalendarZoom(hourHeight: number): void {
    try {
      window.localStorage.setItem(STORAGE_KEYS.calendarZoom, String(Math.round(hourHeight)))
    } catch {
      // Ignorar errores de almacenamiento
    }
  },
}
