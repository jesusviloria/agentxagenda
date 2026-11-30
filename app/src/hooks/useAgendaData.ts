import { useCallback, useEffect, useRef, useState } from 'react'
import { DEFAULT_CALENDAR_ID } from '../data/calendars'
import {
  buildEventReminderOp,
  buildTaskReminderOp,
  enqueueReminderOperation,
  enqueueReminderOperations,
} from '../services/notifications'
import { agendaStorage } from '../services/storage'
import { enqueueTaskSyncMutations, syncTasksWithSupabase } from '../services/taskSync'
import type {
  CalendarCategory,
  CalendarCategoryInput,
  CalendarEventInput,
  CalendarEventItem,
  InboxItem,
  QueuedReminderOperation,
  TaskDisplayItem,
  TaskEditScope,
  TaskInput,
  TaskItem,
  TaskSyncStatus,
} from '../types/agenda'
import { getBogotaNow } from '../utils/dateTime'
import {
  buildOccurrenceId,
  getUpcomingSeriesOccurrencesForReminders,
  isRecurringMaster,
} from '../utils/recurrence'

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

interface UseAgendaDataOptions {
  userId?: string | null
  isOnline?: boolean
  isSupabaseConfigured?: boolean
}

export function useAgendaData(options: UseAgendaDataOptions = {}) {
  const { userId = null, isOnline = true, isSupabaseConfigured = false } = options

  const [tasks, setTasks] = useState<TaskItem[]>(() => agendaStorage.loadTasks())
  const [events, setEvents] = useState<CalendarEventItem[]>(() => agendaStorage.loadEvents())
  const [inboxItems, setInboxItems] = useState<InboxItem[]>(() => agendaStorage.loadInbox())
  const [calendars, setCalendars] = useState<CalendarCategory[]>(() =>
    agendaStorage.loadCalendars(),
  )
  const [reminderQueue, setReminderQueue] = useState<QueuedReminderOperation[]>(() =>
    agendaStorage.loadReminderQueue(),
  )
  const [pendingTaskSyncCount, setPendingTaskSyncCount] = useState<number>(
    () => agendaStorage.loadTaskSyncQueue().length,
  )
  const [isSyncingTasks, setIsSyncingTasks] = useState(false)
  const [taskSyncError, setTaskSyncError] = useState<string | null>(null)

  const tasksRef = useRef(tasks)
  useEffect(() => {
    tasksRef.current = tasks
  }, [tasks])

  const syncInFlightRef = useRef(false)
  const syncTimerRef = useRef<number | null>(null)

  const syncEventReminder = useCallback((event: CalendarEventItem, action: 'upsert' | 'cancel') => {
    const nextQueue = enqueueReminderOperation(buildEventReminderOp(event, action))
    setReminderQueue(nextQueue)
  }, [])

  const enqueueSingleTaskReminder = useCallback(
    (task: TaskItem | TaskDisplayItem, action: 'upsert' | 'cancel') => {
      const nextQueue = enqueueReminderOperation(buildTaskReminderOp(task, action))
      setReminderQueue(nextQueue)
    },
    [],
  )

  const syncSeriesReminders = useCallback(
    (master: TaskItem, allTasks: TaskItem[], cancelOnly: boolean = false) => {
      const todayKey = getBogotaNow().dateKey
      const ops: QueuedReminderOperation[] = []

      // Cancelar cualquier recordatorio previo en cola perteneciente a esta serie
      const currentQueue = agendaStorage.loadReminderQueue()
      const prefix = `task:${master.id}:`
      for (const item of currentQueue) {
        if (item.idempotencyKey === `task:${master.id}` || item.idempotencyKey.startsWith(prefix)) {
          ops.push({
            ...item,
            action: 'cancel',
            body: '',
            scheduledForIso: undefined,
            updatedAt: new Date().toISOString(),
            synced: false,
          })
        }
      }

      if (
        !cancelOnly &&
        isRecurringMaster(master) &&
        master.dueDate &&
        master.dueTime &&
        master.reminderMinutesBefore !== null &&
        master.reminderMinutesBefore !== undefined
      ) {
        const upcoming = getUpcomingSeriesOccurrencesForReminders(master, allTasks, todayKey, 14, 7)
        for (const occ of upcoming) {
          ops.push(buildTaskReminderOp(occ, 'upsert'))
        }
      }

      if (ops.length > 0) {
        setReminderQueue(enqueueReminderOperations(ops))
      }
    },
    [],
  )

  const reconcileAllRecurringReminders = useCallback((allTasks: TaskItem[]) => {
    const todayKey = getBogotaNow().dateKey
    const ops: QueuedReminderOperation[] = []
    for (const task of allTasks) {
      if (
        isRecurringMaster(task) &&
        task.dueDate &&
        task.dueTime &&
        task.reminderMinutesBefore !== null &&
        task.reminderMinutesBefore !== undefined
      ) {
        const upcoming = getUpcomingSeriesOccurrencesForReminders(task, allTasks, todayKey, 14, 7)
        for (const occ of upcoming) {
          ops.push(buildTaskReminderOp(occ, 'upsert'))
        }
      }
    }
    if (ops.length > 0) {
      setReminderQueue(enqueueReminderOperations(ops))
    }
  }, [])

  const runTaskSync = useCallback(async () => {
    if (!userId || !isOnline || !isSupabaseConfigured || syncInFlightRef.current) return
    syncInFlightRef.current = true
    setIsSyncingTasks(true)
    setTaskSyncError(null)

    try {
      let attempts = 0
      while (attempts < 3) {
        attempts += 1
        const result = await syncTasksWithSupabase(
          tasksRef.current,
          userId,
          () => tasksRef.current,
        )
        if (!result.ok) {
          setPendingTaskSyncCount(result.remainingQueueCount)
          setTaskSyncError(result.errorMessage ?? 'No se pudo sincronizar con Supabase.')
          break
        }

        tasksRef.current = result.mergedTasks
        setTasks(result.mergedTasks)
        setPendingTaskSyncCount(result.remainingQueueCount)
        reconcileAllRecurringReminders(result.mergedTasks)

        if (result.remainingQueueCount === 0) {
          break
        }
      }
    } finally {
      syncInFlightRef.current = false
      setIsSyncingTasks(false)
    }
  }, [userId, isOnline, isSupabaseConfigured, reconcileAllRecurringReminders])

  const scheduleTaskSync = useCallback(() => {
    if (!userId || !isOnline || !isSupabaseConfigured) return
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current)
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null
      void runTaskSync()
    }, 350)
  }, [userId, isOnline, isSupabaseConfigured, runTaskSync])

  useEffect(() => {
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current)
      }
    }
  }, [])

  // Sincronización automática al autenticar, recuperar red o volver a la PWA
  useEffect(() => {
    if (!userId || !isOnline || !isSupabaseConfigured) return
    void runTaskSync()

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runTaskSync()
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [userId, isOnline, isSupabaseConfigured, runTaskSync])

  const commitTaskMutations = useCallback(
    (
      nextTasks: TaskItem[],
      mutations: Array<{ taskId: string; action: 'upsert' | 'delete'; updatedAt: string }>,
    ) => {
      tasksRef.current = nextTasks
      setTasks(nextTasks)
      agendaStorage.saveTasks(nextTasks)

      const nextQueue = enqueueTaskSyncMutations(mutations)
      setPendingTaskSyncCount(nextQueue.length)
      scheduleTaskSync()
    },
    [scheduleTaskSync],
  )

  // Crear tarea (simple o recurrente)
  const addTask = useCallback(
    (input: TaskInput): TaskItem => {
      const nowIso = new Date().toISOString()
      const recurrenceRule = input.recurrenceRule ?? null
      const dueDate = input.dueDate || (recurrenceRule ? getBogotaNow().dateKey : undefined)
      const dueTime = dueDate && input.dueTime ? input.dueTime : undefined
      const reminderMinutesBefore =
        dueDate && dueTime ? (input.reminderMinutesBefore ?? null) : null

      const newTask: TaskItem = {
        id: createId('task'),
        title: input.title.trim(),
        description: input.description?.trim() || undefined,
        dueDate,
        dueTime,
        calendarId: input.calendarId || undefined,
        reminderMinutesBefore,
        priority: input.priority,
        completed: recurrenceRule ? false : Boolean(input.completed),
        completedAt: !recurrenceRule && input.completed ? nowIso : undefined,
        recurrenceRule,
        recurrenceEndDate: recurrenceRule ? (input.recurrenceEndDate || null) : null,
        parentTaskId: null,
        occurrenceDate: null,
        deletedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      }

      const nextTasks = [newTask, ...tasksRef.current]
      commitTaskMutations(nextTasks, [{ taskId: newTask.id, action: 'upsert', updatedAt: nowIso }])

      if (isRecurringMaster(newTask)) {
        syncSeriesReminders(newTask, nextTasks, false)
      } else if (newTask.dueDate && newTask.dueTime && newTask.reminderMinutesBefore !== null) {
        enqueueSingleTaskReminder(newTask, 'upsert')
      }

      return newTask
    },
    [commitTaskMutations, enqueueSingleTaskReminder, syncSeriesReminders],
  )

  // Actualizar tarea (simple, solo una ocurrencia o toda la serie)
  const updateTask = useCallback(
    (target: TaskDisplayItem, input: TaskInput, scope: TaskEditScope = 'single'): TaskItem | null => {
      const nowIso = new Date().toISOString()
      const currentTasks = tasksRef.current
      const masterId = target.seriesMasterId ?? target.parentTaskId ?? null

      // Caso 1: Editar TODA la serie recurrente
      if (masterId && scope === 'series') {
        const master = currentTasks.find((t) => t.id === masterId)
        if (!master) return null

        const recurrenceRule = input.recurrenceRule ?? null
        const dueDate =
          input.dueDate || master.dueDate || (recurrenceRule ? getBogotaNow().dateKey : undefined)
        const dueTime = dueDate && input.dueTime ? input.dueTime : undefined
        const reminderMinutesBefore =
          dueDate && dueTime ? (input.reminderMinutesBefore ?? null) : null

        const updatedMaster: TaskItem = {
          ...master,
          title: input.title.trim(),
          description: input.description?.trim() || undefined,
          dueDate,
          dueTime,
          calendarId: input.calendarId || undefined,
          priority: input.priority,
          reminderMinutesBefore,
          recurrenceRule,
          recurrenceEndDate: recurrenceRule ? (input.recurrenceEndDate || null) : null,
          updatedAt: nowIso,
        }

        const nextTasks = currentTasks.map((t) => (t.id === master.id ? updatedMaster : t))
        commitTaskMutations(nextTasks, [
          { taskId: updatedMaster.id, action: 'upsert', updatedAt: nowIso },
        ])

        if (isRecurringMaster(updatedMaster)) {
          syncSeriesReminders(updatedMaster, nextTasks, false)
        } else {
          syncSeriesReminders(updatedMaster, nextTasks, true)
          enqueueSingleTaskReminder(
            updatedMaster,
            !updatedMaster.completed &&
              updatedMaster.dueDate &&
              updatedMaster.dueTime &&
              updatedMaster.reminderMinutesBefore !== null
              ? 'upsert'
              : 'cancel',
          )
        }
        return updatedMaster
      }

      // Caso 2: Editar SOLO UNA ocurrencia (virtual o ya materializada)
      if (masterId && target.occurrenceDate && scope === 'single') {
        const occId = target.isVirtualOccurrence
          ? buildOccurrenceId(masterId, target.occurrenceDate)
          : target.id
        const existingIndex = currentTasks.findIndex((t) => t.id === occId)
        const nextDueDate = input.dueDate || undefined
        const nextDueTime = nextDueDate && input.dueTime ? input.dueTime : undefined
        const nextReminder =
          nextDueDate && nextDueTime ? (input.reminderMinutesBefore ?? null) : null
        const nextCompleted = input.completed ?? target.completed

        const materialized: TaskItem = {
          id: occId,
          title: input.title.trim(),
          description: input.description?.trim() || undefined,
          dueDate: nextDueDate,
          dueTime: nextDueTime,
          calendarId: input.calendarId || undefined,
          priority: input.priority,
          completed: nextCompleted,
          completedAt: nextCompleted ? (target.completedAt || nowIso) : undefined,
          reminderMinutesBefore: nextReminder,
          recurrenceRule: null,
          recurrenceEndDate: null,
          parentTaskId: masterId,
          occurrenceDate: target.occurrenceDate,
          deletedAt: null,
          createdAt: existingIndex >= 0 ? currentTasks[existingIndex].createdAt : nowIso,
          updatedAt: nowIso,
        }

        const nextTasks =
          existingIndex >= 0
            ? currentTasks.map((t, idx) => (idx === existingIndex ? materialized : t))
            : [materialized, ...currentTasks]

        commitTaskMutations(nextTasks, [
          { taskId: materialized.id, action: 'upsert', updatedAt: nowIso },
        ])

        enqueueSingleTaskReminder(
          materialized,
          !materialized.completed &&
            materialized.dueDate &&
            materialized.dueTime &&
            materialized.reminderMinutesBefore !== null
            ? 'upsert'
            : 'cancel',
        )
        return materialized
      }

      // Caso 3: Tarea independiente (puede convertirse en recurrente)
      const existing = currentTasks.find((t) => t.id === target.id)
      if (!existing) return null

      const recurrenceRule = input.recurrenceRule ?? null
      const nextDueDate = input.dueDate || (recurrenceRule ? getBogotaNow().dateKey : undefined)
      const nextDueTime = nextDueDate && input.dueTime ? input.dueTime : undefined
      const nextReminder =
        nextDueDate && nextDueTime ? (input.reminderMinutesBefore ?? null) : null
      const nextCompleted = recurrenceRule ? false : (input.completed ?? existing.completed)

      const updatedTask: TaskItem = {
        ...existing,
        title: input.title.trim(),
        description: input.description?.trim() || undefined,
        dueDate: nextDueDate,
        dueTime: nextDueTime,
        calendarId: input.calendarId || undefined,
        priority: input.priority,
        completed: nextCompleted,
        completedAt: nextCompleted ? (existing.completedAt || nowIso) : undefined,
        reminderMinutesBefore: nextReminder,
        recurrenceRule,
        recurrenceEndDate: recurrenceRule ? (input.recurrenceEndDate || null) : null,
        updatedAt: nowIso,
      }

      const nextTasks = currentTasks.map((t) => (t.id === existing.id ? updatedTask : t))
      commitTaskMutations(nextTasks, [
        { taskId: updatedTask.id, action: 'upsert', updatedAt: nowIso },
      ])

      if (isRecurringMaster(updatedTask)) {
        enqueueSingleTaskReminder(existing, 'cancel')
        syncSeriesReminders(updatedTask, nextTasks, false)
      } else {
        enqueueSingleTaskReminder(
          updatedTask,
          !updatedTask.completed &&
            updatedTask.dueDate &&
            updatedTask.dueTime &&
            updatedTask.reminderMinutesBefore !== null
            ? 'upsert'
            : 'cancel',
        )
      }

      return updatedTask
    },
    [commitTaskMutations, enqueueSingleTaskReminder, syncSeriesReminders],
  )

  // Completar / reabrir tarea (soporta ocurrencias virtuales conservando historial)
  const toggleTask = useCallback(
    (target: TaskDisplayItem) => {
      const nowIso = new Date().toISOString()
      const currentTasks = tasksRef.current

      if (target.isVirtualOccurrence && target.parentTaskId && target.occurrenceDate) {
        const occId = buildOccurrenceId(target.parentTaskId, target.occurrenceDate)
        const existingIndex = currentTasks.findIndex((t) => t.id === occId)
        const materialized: TaskItem = {
          id: occId,
          title: target.title,
          description: target.description,
          dueDate: target.dueDate,
          dueTime: target.dueTime,
          calendarId: target.calendarId,
          reminderMinutesBefore: target.reminderMinutesBefore ?? null,
          priority: target.priority,
          completed: true,
          completedAt: nowIso,
          recurrenceRule: null,
          recurrenceEndDate: null,
          parentTaskId: target.parentTaskId,
          occurrenceDate: target.occurrenceDate,
          deletedAt: null,
          createdAt: existingIndex >= 0 ? currentTasks[existingIndex].createdAt : nowIso,
          updatedAt: nowIso,
        }

        const nextTasks =
          existingIndex >= 0
            ? currentTasks.map((t, idx) => (idx === existingIndex ? materialized : t))
            : [materialized, ...currentTasks]

        commitTaskMutations(nextTasks, [
          { taskId: materialized.id, action: 'upsert', updatedAt: nowIso },
        ])
        enqueueSingleTaskReminder(materialized, 'cancel')
        return
      }

      const existing = currentTasks.find((t) => t.id === target.id)
      if (!existing) return

      const nextCompleted = !existing.completed
      const toggled: TaskItem = {
        ...existing,
        completed: nextCompleted,
        completedAt: nextCompleted ? nowIso : undefined,
        updatedAt: nowIso,
      }

      const nextTasks = currentTasks.map((t) => (t.id === existing.id ? toggled : t))
      commitTaskMutations(nextTasks, [{ taskId: toggled.id, action: 'upsert', updatedAt: nowIso }])

      enqueueSingleTaskReminder(
        toggled,
        !toggled.completed &&
          toggled.dueDate &&
          toggled.dueTime &&
          toggled.reminderMinutesBefore !== null
          ? 'upsert'
          : 'cancel',
      )
    },
    [commitTaskMutations, enqueueSingleTaskReminder],
  )

  // Reprogramar fecha (y hora opcional) rápidamente desde Tareas, Detalle o Calendario
  const rescheduleTask = useCallback(
    (target: TaskDisplayItem, nextDueDate: string | undefined, nextDueTime?: string) => {
      const resolvedTime = nextDueTime !== undefined ? nextDueTime : target.dueTime
      updateTask(
        target,
        {
          title: target.title,
          description: target.description,
          dueDate: nextDueDate,
          dueTime: nextDueDate ? resolvedTime : undefined,
          calendarId: target.calendarId,
          priority: target.priority,
          completed: target.completed,
          reminderMinutesBefore: nextDueDate && resolvedTime ? target.reminderMinutesBefore : null,
          recurrenceRule: target.isVirtualOccurrence || target.parentTaskId ? null : target.recurrenceRule,
          recurrenceEndDate:
            target.isVirtualOccurrence || target.parentTaskId ? null : target.recurrenceEndDate,
        },
        'single',
      )
    },
    [updateTask],
  )

  // Eliminar tarea (simple, solo una ocurrencia o toda la serie)
  const deleteTask = useCallback(
    (target: TaskDisplayItem, scope: TaskEditScope = 'single') => {
      const nowIso = new Date().toISOString()
      const currentTasks = tasksRef.current
      const masterId = target.seriesMasterId ?? target.parentTaskId ?? null

      // Caso 1: Eliminar TODA la serie recurrente
      if (masterId && scope === 'series') {
        const master = currentTasks.find((t) => t.id === masterId)
        const affectedMutations: Array<{ taskId: string; action: 'delete'; updatedAt: string }> = []
        const reminderCancels: QueuedReminderOperation[] = []

        const nextTasks = currentTasks.map((t) => {
          if (t.id === masterId || t.parentTaskId === masterId) {
            affectedMutations.push({ taskId: t.id, action: 'delete', updatedAt: nowIso })
            reminderCancels.push(buildTaskReminderOp(t, 'cancel'))
            return { ...t, deletedAt: nowIso, updatedAt: nowIso }
          }
          return t
        })

        commitTaskMutations(nextTasks, affectedMutations)
        if (master) {
          syncSeriesReminders(master, nextTasks, true)
        }
        if (reminderCancels.length > 0) {
          setReminderQueue(enqueueReminderOperations(reminderCancels))
        }
        return
      }

      // Caso 2: Eliminar SOLO UNA ocurrencia de una serie recurrente (tombstone por fecha)
      if (masterId && target.occurrenceDate && scope === 'single') {
        const occId = target.isVirtualOccurrence
          ? buildOccurrenceId(masterId, target.occurrenceDate)
          : target.id
        const existingIndex = currentTasks.findIndex((t) => t.id === occId)

        const tombstone: TaskItem = {
          id: occId,
          title: target.title,
          description: target.description,
          dueDate: target.dueDate,
          dueTime: target.dueTime,
          calendarId: target.calendarId,
          priority: target.priority,
          completed: target.completed,
          completedAt: target.completedAt,
          reminderMinutesBefore: null,
          recurrenceRule: null,
          recurrenceEndDate: null,
          parentTaskId: masterId,
          occurrenceDate: target.occurrenceDate,
          deletedAt: nowIso,
          createdAt: existingIndex >= 0 ? currentTasks[existingIndex].createdAt : nowIso,
          updatedAt: nowIso,
        }

        const nextTasks =
          existingIndex >= 0
            ? currentTasks.map((t, idx) => (idx === existingIndex ? tombstone : t))
            : [tombstone, ...currentTasks]

        commitTaskMutations(nextTasks, [
          { taskId: tombstone.id, action: 'delete', updatedAt: nowIso },
        ])
        enqueueSingleTaskReminder(tombstone, 'cancel')
        return
      }

      // Caso 3: Eliminar tarea independiente
      const existing = currentTasks.find((t) => t.id === target.id)
      if (!existing) return

      const tombstone: TaskItem = {
        ...existing,
        deletedAt: nowIso,
        updatedAt: nowIso,
      }
      const nextTasks = currentTasks.map((t) => (t.id === existing.id ? tombstone : t))
      commitTaskMutations(nextTasks, [{ taskId: existing.id, action: 'delete', updatedAt: nowIso }])
      enqueueSingleTaskReminder(existing, 'cancel')
    },
    [commitTaskMutations, enqueueSingleTaskReminder, syncSeriesReminders],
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

  const deleteCalendar = useCallback(
    (id: string, fallbackCalendarId: string) => {
      // Reasignar eventos y tareas asociados al calendario de respaldo para no perder datos
      setEvents((current) => {
        const next = current.map((event) =>
          (event.calendarId ?? DEFAULT_CALENDAR_ID) === id
            ? { ...event, calendarId: fallbackCalendarId }
            : event,
        )
        agendaStorage.saveEvents(next)
        return next
      })

      const nowIso = new Date().toISOString()
      const taskMutations: Array<{ taskId: string; action: 'upsert'; updatedAt: string }> = []
      const nextTasks = tasksRef.current.map((task) => {
        if (task.calendarId === id) {
          taskMutations.push({ taskId: task.id, action: 'upsert', updatedAt: nowIso })
          return { ...task, calendarId: fallbackCalendarId, updatedAt: nowIso }
        }
        return task
      })
      if (taskMutations.length > 0) {
        commitTaskMutations(nextTasks, taskMutations)
      }

      setCalendars((current) => {
        if (current.length <= 1) return current
        const next = current.filter((calendar) => calendar.id !== id)
        agendaStorage.saveCalendars(next)
        return next
      })
    },
    [commitTaskMutations],
  )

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
    const loadedTasks = agendaStorage.loadTasks()
    tasksRef.current = loadedTasks
    setCalendars(agendaStorage.loadCalendars())
    setTasks(loadedTasks)
    setEvents(agendaStorage.loadEvents())
    setInboxItems(agendaStorage.loadInbox())
    setReminderQueue(agendaStorage.loadReminderQueue())
    setPendingTaskSyncCount(agendaStorage.loadTaskSyncQueue().length)
  }, [])

  const reloadReminderQueue = useCallback(() => {
    setReminderQueue(agendaStorage.loadReminderQueue())
  }, [])

  const taskSyncStatus: TaskSyncStatus = !isSupabaseConfigured || !userId
    ? 'local_only'
    : !isOnline
      ? 'offline'
      : isSyncingTasks
        ? 'syncing'
        : taskSyncError
          ? 'error'
          : pendingTaskSyncCount > 0
            ? 'pending'
            : 'synced'

  return {
    tasks,
    events,
    inboxItems,
    calendars,
    reminderQueue,
    taskSyncStatus,
    pendingTaskSyncCount,
    taskSyncError,
    syncTasksNow: runTaskSync,
    addTask,
    updateTask,
    toggleTask,
    rescheduleTask,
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
