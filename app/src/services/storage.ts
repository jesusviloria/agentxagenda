import { DEFAULT_CALENDAR_ID, INITIAL_CALENDARS } from '../data/calendars'
import type {
  CalendarCategory,
  CalendarEventItem,
  InboxItem,
  NotificationPreferences,
  QueuedReminderOperation,
  TaskItem,
} from '../types/agenda'

// Claves existentes (NO modificar para conservar todos los datos del usuario)
const STORAGE_KEYS = {
  tasks: 'agenda_agentx_tasks_v1',
  events: 'agenda_agentx_events_v1',
  inbox: 'agenda_agentx_inbox_v1',
  // Claves nuevas aditivas para calendarios y notificaciones/recordatorios
  calendars: 'agenda_agentx_calendars_v1',
  calendarsSeeded: 'agenda_agentx_calendars_seeded_v1',
  notificationPrefs: 'agenda_agentx_notification_prefs_v1',
  reminderQueue: 'agenda_agentx_reminder_queue_v1',
} as const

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
  return (
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.completed === 'boolean' &&
    typeof value.createdAt === 'string' &&
    priorityValid &&
    (value.dueDate === undefined || typeof value.dueDate === 'string') &&
    (value.dueTime === undefined || typeof value.dueTime === 'string') &&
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
    (value.notes === undefined || typeof value.notes === 'string')
  )
}

function isValidInboxItem(value: unknown): value is InboxItem {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.content === 'string' &&
    typeof value.createdAt === 'string'
  )
}

function isValidCalendar(value: unknown): value is CalendarCategory {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.color === 'string' &&
    typeof value.visible === 'boolean' &&
    (value.isDefault === undefined || typeof value.isDefault === 'boolean')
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
        const seeded = INITIAL_CALENDARS.map((cal) => ({ ...cal }))
        window.localStorage.setItem(STORAGE_KEYS.calendars, JSON.stringify(seeded))
        window.localStorage.setItem(STORAGE_KEYS.calendarsSeeded, '1')
        return seeded
      }

      // Respaldo de seguridad si la lista quedó vacía
      return [{ ...INITIAL_CALENDARS[0] }]
    } catch {
      return INITIAL_CALENDARS.map((cal) => ({ ...cal }))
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
}
