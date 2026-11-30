import { useCallback, useState } from 'react'
import { DEFAULT_CALENDAR_ID } from '../data/calendars'
import {
  buildEventReminderOp,
  buildTaskReminderOp,
  enqueueReminderOperation,
} from '../services/notifications'
import { agendaStorage } from '../services/storage'
import type {
  CalendarCategory,
  CalendarCategoryInput,
  CalendarEventInput,
  CalendarEventItem,
  InboxItem,
  QueuedReminderOperation,
  TaskInput,
  TaskItem,
} from '../types/agenda'

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

export function useAgendaData() {
  const [tasks, setTasks] = useState<TaskItem[]>(() => agendaStorage.loadTasks())
  const [events, setEvents] = useState<CalendarEventItem[]>(() => agendaStorage.loadEvents())
  const [inboxItems, setInboxItems] = useState<InboxItem[]>(() => agendaStorage.loadInbox())
  const [calendars, setCalendars] = useState<CalendarCategory[]>(() =>
    agendaStorage.loadCalendars(),
  )
  const [reminderQueue, setReminderQueue] = useState<QueuedReminderOperation[]>(() =>
    agendaStorage.loadReminderQueue(),
  )

  const syncTaskReminder = useCallback((task: TaskItem, action: 'upsert' | 'cancel') => {
    const nextQueue = enqueueReminderOperation(buildTaskReminderOp(task, action))
    setReminderQueue(nextQueue)
  }, [])

  const syncEventReminder = useCallback((event: CalendarEventItem, action: 'upsert' | 'cancel') => {
    const nextQueue = enqueueReminderOperation(buildEventReminderOp(event, action))
    setReminderQueue(nextQueue)
  }, [])

  // Tareas
  const addTask = useCallback(
    (input: TaskInput): TaskItem => {
      const newTask: TaskItem = {
        id: createId('task'),
        title: input.title.trim(),
        dueDate: input.dueDate || undefined,
        dueTime: input.dueDate && input.dueTime ? input.dueTime : undefined,
        reminderMinutesBefore:
          input.dueDate && input.dueTime ? (input.reminderMinutesBefore ?? null) : null,
        priority: input.priority,
        completed: Boolean(input.completed),
        createdAt: new Date().toISOString(),
      }

      setTasks((current) => {
        const next = [newTask, ...current]
        agendaStorage.saveTasks(next)
        return next
      })

      if (newTask.dueDate && newTask.dueTime && newTask.reminderMinutesBefore !== null) {
        syncTaskReminder(newTask, 'upsert')
      }

      return newTask
    },
    [syncTaskReminder],
  )

  const updateTask = useCallback(
    (id: string, input: TaskInput) => {
      let updatedTask: TaskItem | null = null
      setTasks((current) => {
        const next = current.map((task) => {
          if (task.id !== id) return task
          const nextDueDate = input.dueDate || undefined
          const nextDueTime = nextDueDate && input.dueTime ? input.dueTime : undefined
          const nextReminder =
            nextDueDate && nextDueTime ? (input.reminderMinutesBefore ?? null) : null

          updatedTask = {
            ...task,
            title: input.title.trim(),
            dueDate: nextDueDate,
            dueTime: nextDueTime,
            reminderMinutesBefore: nextReminder,
            priority: input.priority,
            completed: input.completed ?? task.completed,
          }
          return updatedTask
        })
        agendaStorage.saveTasks(next)
        return next
      })

      if (updatedTask) {
        const t: TaskItem = updatedTask
        syncTaskReminder(
          t,
          !t.completed && t.dueDate && t.dueTime && t.reminderMinutesBefore !== null
            ? 'upsert'
            : 'cancel',
        )
      }
    },
    [syncTaskReminder],
  )

  const toggleTask = useCallback(
    (id: string) => {
      let toggledTask: TaskItem | null = null
      setTasks((current) => {
        const next = current.map((task) => {
          if (task.id !== id) return task
          toggledTask = { ...task, completed: !task.completed }
          return toggledTask
        })
        agendaStorage.saveTasks(next)
        return next
      })

      if (toggledTask) {
        const t: TaskItem = toggledTask
        syncTaskReminder(
          t,
          !t.completed && t.dueDate && t.dueTime && t.reminderMinutesBefore !== null
            ? 'upsert'
            : 'cancel',
        )
      }
    },
    [syncTaskReminder],
  )

  const deleteTask = useCallback(
    (id: string) => {
      const existing = tasks.find((task) => task.id === id)
      setTasks((current) => {
        const next = current.filter((task) => task.id !== id)
        agendaStorage.saveTasks(next)
        return next
      })
      if (existing) {
        syncTaskReminder(existing, 'cancel')
      }
    },
    [tasks, syncTaskReminder],
  )

  // Eventos
  const addEvent = useCallback(
    (input: CalendarEventInput): CalendarEventItem => {
      const newEvent: CalendarEventItem = {
        id: createId('evt'),
        title: input.title.trim(),
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
        calendarId: input.calendarId || DEFAULT_CALENDAR_ID,
        reminderMinutesBefore: input.reminderMinutesBefore ?? null,
        notes: input.notes?.trim() || undefined,
        createdAt: new Date().toISOString(),
      }

      setEvents((current) => {
        const next = [...current, newEvent]
        agendaStorage.saveEvents(next)
        return next
      })

      if (newEvent.reminderMinutesBefore !== null && newEvent.reminderMinutesBefore !== undefined) {
        syncEventReminder(newEvent, 'upsert')
      }

      return newEvent
    },
    [syncEventReminder],
  )

  const updateEvent = useCallback(
    (id: string, input: CalendarEventInput) => {
      let updatedEvent: CalendarEventItem | null = null
      setEvents((current) => {
        const next = current.map((event) => {
          if (event.id !== id) return event
          updatedEvent = {
            ...event,
            title: input.title.trim(),
            date: input.date,
            startTime: input.startTime,
            endTime: input.endTime,
            calendarId: input.calendarId ?? event.calendarId ?? DEFAULT_CALENDAR_ID,
            reminderMinutesBefore:
              input.reminderMinutesBefore !== undefined
                ? input.reminderMinutesBefore
                : (event.reminderMinutesBefore ?? null),
            notes: input.notes?.trim() || undefined,
          }
          return updatedEvent
        })
        agendaStorage.saveEvents(next)
        return next
      })

      if (updatedEvent) {
        const evt: CalendarEventItem = updatedEvent
        syncEventReminder(
          evt,
          evt.reminderMinutesBefore !== null && evt.reminderMinutesBefore !== undefined
            ? 'upsert'
            : 'cancel',
        )
      }
    },
    [syncEventReminder],
  )

  const deleteEvent = useCallback(
    (id: string) => {
      const existing = events.find((event) => event.id === id)
      setEvents((current) => {
        const next = current.filter((event) => event.id !== id)
        agendaStorage.saveEvents(next)
        return next
      })
      if (existing) {
        syncEventReminder(existing, 'cancel')
      }
    },
    [events, syncEventReminder],
  )

  // Calendarios personalizados
  const addCalendar = useCallback((input: CalendarCategoryInput): CalendarCategory => {
    const newCalendar: CalendarCategory = {
      id: createId('cal'),
      name: input.name.trim(),
      color: input.color,
      visible: input.visible ?? true,
    }

    setCalendars((current) => {
      const next = [...current, newCalendar]
      agendaStorage.saveCalendars(next)
      return next
    })

    return newCalendar
  }, [])

  const updateCalendar = useCallback((id: string, input: CalendarCategoryInput) => {
    setCalendars((current) => {
      const next = current.map((calendar) =>
        calendar.id === id
          ? {
              ...calendar,
              name: input.name.trim(),
              color: input.color,
              visible: input.visible ?? calendar.visible,
            }
          : calendar,
      )
      agendaStorage.saveCalendars(next)
      return next
    })
  }, [])

  const toggleCalendarVisibility = useCallback((id: string) => {
    setCalendars((current) => {
      const next = current.map((calendar) =>
        calendar.id === id ? { ...calendar, visible: !calendar.visible } : calendar,
      )
      agendaStorage.saveCalendars(next)
      return next
    })
  }, [])

  const deleteCalendar = useCallback((id: string, fallbackCalendarId: string) => {
    // Reasignar primero cualquier evento asociado al calendario de respaldo para no perder datos
    setEvents((current) => {
      const next = current.map((event) =>
        (event.calendarId ?? DEFAULT_CALENDAR_ID) === id
          ? { ...event, calendarId: fallbackCalendarId }
          : event,
      )
      agendaStorage.saveEvents(next)
      return next
    })

    setCalendars((current) => {
      if (current.length <= 1) return current
      const next = current.filter((calendar) => calendar.id !== id)
      agendaStorage.saveCalendars(next)
      return next
    })
  }, [])

  // Inbox
  const addInboxItem = useCallback((content: string): InboxItem => {
    const newItem: InboxItem = {
      id: createId('inbox'),
      content: content.trim(),
      createdAt: new Date().toISOString(),
    }

    setInboxItems((current) => {
      const next = [newItem, ...current]
      agendaStorage.saveInbox(next)
      return next
    })

    return newItem
  }, [])

  const deleteInboxItem = useCallback((id: string) => {
    setInboxItems((current) => {
      const next = current.filter((item) => item.id !== id)
      agendaStorage.saveInbox(next)
      return next
    })
  }, [])

  const convertInboxToTask = useCallback(
    (id: string) => {
      const itemToConvert = inboxItems.find((item) => item.id === id)
      if (!itemToConvert) return null

      const createdTask = addTask({
        title: itemToConvert.content,
        priority: 'media',
        completed: false,
      })

      deleteInboxItem(id)
      return createdTask
    },
    [inboxItems, addTask, deleteInboxItem],
  )

  const reloadFromStorage = useCallback(() => {
    setCalendars(agendaStorage.loadCalendars())
    setTasks(agendaStorage.loadTasks())
    setEvents(agendaStorage.loadEvents())
    setInboxItems(agendaStorage.loadInbox())
    setReminderQueue(agendaStorage.loadReminderQueue())
  }, [])

  const reloadReminderQueue = useCallback(() => {
    setReminderQueue(agendaStorage.loadReminderQueue())
  }, [])

  return {
    tasks,
    events,
    inboxItems,
    calendars,
    reminderQueue,
    addTask,
    updateTask,
    toggleTask,
    deleteTask,
    addEvent,
    updateEvent,
    deleteEvent,
    addCalendar,
    updateCalendar,
    toggleCalendarVisibility,
    deleteCalendar,
    addInboxItem,
    deleteInboxItem,
    convertInboxToTask,
    reloadFromStorage,
    reloadReminderQueue,
  }
}
