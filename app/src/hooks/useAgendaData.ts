import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_CALENDAR_ID } from '../data/calendars'
import {
  enqueueEntitySyncMutations,
  syncAllAgendaEntitiesWithSupabase,
} from '../services/agendaSync'
import {
  buildEventReminderOp,
  buildTaskReminderOp,
  enqueueReminderOperation,
  enqueueReminderOperations,
} from '../services/notifications'
import {
  applyNextActionSelection,
  seedInitialProjectTasksIfNeeded,
} from '../services/repositories/projectsRepository'
import { agendaStorage } from '../services/storage'
import { enqueueTaskSyncMutations } from '../services/taskSync'
import type {
  CalendarCategory,
  CalendarCategoryInput,
  CalendarEventInput,
  CalendarEventItem,
  InboxItem,
  QueuedReminderOperation,
  SyncEntityType,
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

function getPendingTotalCount(): number {
  return agendaStorage.loadTaskSyncQueue().length + agendaStorage.loadEntitySyncQueue().length
}

export function useAgendaData(options: UseAgendaDataOptions = {}) {
  const { userId = null, isOnline = true, isSupabaseConfigured = false } = options

  const [tasks, setTasks] = useState<TaskItem[]>(() => {
    const loaded = agendaStorage.loadTasks()
    const { tasks: withSeeds, addedTasks } = seedInitialProjectTasksIfNeeded(loaded)
    if (addedTasks.length > 0) {
      agendaStorage.saveTasks(withSeeds)
    }
    return withSeeds
  })
  const [events, setEvents] = useState<CalendarEventItem[]>(() => agendaStorage.loadEvents())
  const [inboxItems, setInboxItems] = useState<InboxItem[]>(() => agendaStorage.loadInbox())
  const [calendars, setCalendars] = useState<CalendarCategory[]>(() =>
    agendaStorage.loadCalendars(),
  )
  const [reminderQueue, setReminderQueue] = useState<QueuedReminderOperation[]>(() =>
    agendaStorage.loadReminderQueue(),
  )
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(() => getPendingTotalCount())
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)

  const tasksRef = useRef(tasks)
  const calendarsRef = useRef(calendars)
  const eventsRef = useRef(events)
  const inboxRef = useRef(inboxItems)

  useEffect(() => {
    tasksRef.current = tasks
  }, [tasks])
  useEffect(() => {
    calendarsRef.current = calendars
  }, [calendars])
  useEffect(() => {
    eventsRef.current = events
  }, [events])
  useEffect(() => {
    inboxRef.current = inboxItems
  }, [inboxItems])

  const syncInFlightRef = useRef(false)
  const syncTimerRef = useRef<number | null>(null)

  const syncEventReminder = useCallback(
    (
      event: CalendarEventItem,
      action: 'upsert' | 'cancel',
      forceCancelIfMissing: boolean = false,
    ) => {
      const nextQueue = enqueueReminderOperation(buildEventReminderOp(event, action), {
        forceCancelIfMissing,
      })
      setReminderQueue(nextQueue)
    },
    [],
  )

  const enqueueSingleTaskReminder = useCallback(
    (
      task: TaskItem | TaskDisplayItem,
      action: 'upsert' | 'cancel',
      forceCancelIfMissing: boolean = false,
    ) => {
      const nextQueue = enqueueReminderOperation(buildTaskReminderOp(task, action), {
        forceCancelIfMissing,
      })
      setReminderQueue(nextQueue)
    },
    [],
  )

  const syncSeriesReminders = useCallback(
    (master: TaskItem, allTasks: TaskItem[], cancelOnly: boolean = false) => {
      const nowMs = Date.now()
      const todayKey = getBogotaNow().dateKey
      const ops: QueuedReminderOperation[] = []

      const currentQueue = agendaStorage.loadReminderQueue()
      const prefix = `task:${master.id}:`
      for (const item of currentQueue) {
        if (item.idempotencyKey === `task:${master.id}` || item.idempotencyKey.startsWith(prefix)) {
          ops.push({
            ...item,
            action: 'cancel',
            body: '',
            scheduledForIso: undefined,
            updatedAt: new Date(nowMs).toISOString(),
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
          const op = buildTaskReminderOp(occ, 'upsert', nowMs)
          if (op.action === 'upsert') {
            ops.push(op)
          }
        }
      }

      if (ops.length > 0) {
        setReminderQueue(enqueueReminderOperations(ops, { forceCancelIfMissing: cancelOnly, nowMs }))
      }
    },
    [],
  )

  const reconcileAllRecurringReminders = useCallback(
    (allTasks: TaskItem[], allEvents: CalendarEventItem[]) => {
      const nowMs = Date.now()
      const todayKey = getBogotaNow().dateKey
      const currentQueue = agendaStorage.loadReminderQueue()
      const queuedUpsertKeys = new Set(
        currentQueue
          .filter((item) => item.action === 'upsert')
          .map((item) => item.idempotencyKey),
      )
      const ops: QueuedReminderOperation[] = []

      for (const task of allTasks) {
        if (
          isRecurringMaster(task) &&
          !task.deletedAt &&
          task.dueDate &&
          task.dueTime &&
          task.reminderMinutesBefore !== null &&
          task.reminderMinutesBefore !== undefined
        ) {
          const upcoming = getUpcomingSeriesOccurrencesForReminders(
            task,
            allTasks,
            todayKey,
            14,
            7,
          )
          for (const occ of upcoming) {
            const op = buildTaskReminderOp(occ, 'upsert', nowMs)
            if (op.action === 'upsert') {
              ops.push(op)
            }
          }
          continue
        }

        const key =
          task.parentTaskId && task.occurrenceDate
            ? `task:${task.parentTaskId}:${task.occurrenceDate}`
            : `task:${task.id}`

        if (task.deletedAt || task.completed || task.reminderMinutesBefore === null) {
          if (queuedUpsertKeys.has(key)) {
            ops.push(buildTaskReminderOp(task, 'cancel', nowMs))
          }
          continue
        }

        if (
          !isRecurringMaster(task) &&
          task.dueDate &&
          task.dueDate >= todayKey &&
          task.dueTime &&
          task.reminderMinutesBefore !== undefined
        ) {
          const op = buildTaskReminderOp(task, 'upsert', nowMs)
          if (op.action === 'upsert') {
            ops.push(op)
          }
        }
      }

      for (const evt of allEvents) {
        const key = `event:${evt.id}`
        if (evt.deletedAt || evt.reminderMinutesBefore === null || evt.reminderMinutesBefore === undefined) {
          if (queuedUpsertKeys.has(key)) {
            ops.push(buildEventReminderOp(evt, 'cancel', nowMs))
          }
          continue
        }

        if (evt.date >= todayKey) {
          const op = buildEventReminderOp(evt, 'upsert', nowMs)
          if (op.action === 'upsert') {
            ops.push(op)
          }
        }
      }

      if (ops.length > 0) {
        setReminderQueue(enqueueReminderOperations(ops, { nowMs }))
      }
    },
    [],
  )

  const runFullSync = useCallback(async () => {
    if (!userId || !isOnline || !isSupabaseConfigured || syncInFlightRef.current) return
    syncInFlightRef.current = true
    setIsSyncing(true)
    setSyncError(null)

    try {
      let attempts = 0
      while (attempts < 3) {
        attempts += 1
        const currentSnapshot = {
          tasks: tasksRef.current,
          calendars: calendarsRef.current,
          events: eventsRef.current,
          inbox: inboxRef.current,
        }

        const result = await syncAllAgendaEntitiesWithSupabase(
          currentSnapshot,
          userId,
          () => ({
            tasks: tasksRef.current,
            calendars: calendarsRef.current,
            events: eventsRef.current,
            inbox: inboxRef.current,
          }),
        )

        if (!result.ok) {
          setPendingSyncCount(result.remainingPendingCount)
          setSyncError(result.errorMessage ?? 'No se pudo sincronizar con Supabase.')
          break
        }

        // Preservar metadatos locales de proyecto (projectId / isNextAction) hasta su futura migración remota
        const localProjectMeta = new Map<
          string,
          { projectId?: string | null; isNextAction?: boolean }
        >()
        for (const t of tasksRef.current) {
          if (t.projectId !== undefined || t.isNextAction !== undefined) {
            localProjectMeta.set(t.id, {
              projectId: t.projectId,
              isNextAction: t.isNextAction,
            })
          }
        }
        const mergedWithProjectMeta = result.tasks.map((task) => {
          const meta = localProjectMeta.get(task.id)
          if (!meta) return task
          return {
            ...task,
            projectId: task.projectId !== undefined ? task.projectId : meta.projectId,
            isNextAction: task.isNextAction !== undefined ? task.isNextAction : meta.isNextAction,
          }
        })
        agendaStorage.saveTasks(mergedWithProjectMeta)

        tasksRef.current = mergedWithProjectMeta
        calendarsRef.current = result.calendars
        eventsRef.current = result.events
        inboxRef.current = result.inbox

        setTasks(mergedWithProjectMeta)
        setCalendars(result.calendars)
        setEvents(result.events)
        setInboxItems(result.inbox)
        setPendingSyncCount(result.remainingPendingCount)
        setLastSyncedAt(new Date().toISOString())
        reconcileAllRecurringReminders(mergedWithProjectMeta, result.events)

        if (result.remainingPendingCount === 0) {
          break
        }
      }
    } finally {
      syncInFlightRef.current = false
      setIsSyncing(false)
    }
  }, [userId, isOnline, isSupabaseConfigured, reconcileAllRecurringReminders])

  const scheduleFullSync = useCallback(() => {
    if (!userId || !isOnline || !isSupabaseConfigured) return
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current)
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null
      void runFullSync()
    }, 350)
  }, [userId, isOnline, isSupabaseConfigured, runFullSync])

  useEffect(() => {
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current)
      }
    }
  }, [])

  // Sincronización automática coordinada al autenticar, recuperar internet o volver de segundo plano
  // (usa scheduleFullSync para agrupar ráfagas de iOS PWA y esperar la renovación single-flight del token)
  useEffect(() => {
    if (!userId || !isOnline || !isSupabaseConfigured) return
    scheduleFullSync()

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        scheduleFullSync()
      }
    }
    const handleResume = () => {
      scheduleFullSync()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('pageshow', handleResume)
    window.addEventListener('focus', handleResume)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('pageshow', handleResume)
      window.removeEventListener('focus', handleResume)
    }
  }, [userId, isOnline, isSupabaseConfigured, scheduleFullSync])

  const commitTaskMutations = useCallback(
    (
      nextTasks: TaskItem[],
      mutations: Array<{ taskId: string; action: 'upsert' | 'delete'; updatedAt: string }>,
    ) => {
      tasksRef.current = nextTasks
      setTasks(nextTasks)
      agendaStorage.saveTasks(nextTasks)

      enqueueTaskSyncMutations(mutations)
      setPendingSyncCount(getPendingTotalCount())
      scheduleFullSync()
    },
    [scheduleFullSync],
  )

  const commitEntityMutations = useCallback(
    (
      entity: SyncEntityType,
      mutations: Array<{ id: string; action: 'upsert' | 'delete'; updatedAt: string }>,
    ) => {
      enqueueEntitySyncMutations(mutations.map((m) => ({ ...m, entity })))
      setPendingSyncCount(getPendingTotalCount())
      scheduleFullSync()
    },
    [scheduleFullSync],
  )

  // Tareas
  const addTask = useCallback(
    (input: TaskInput): TaskItem => {
      const nowIso = new Date().toISOString()
      const recurrenceRule = input.recurrenceRule ?? null
      const dueDate = input.dueDate || (recurrenceRule ? getBogotaNow().dateKey : undefined)
      const dueTime = dueDate && input.dueTime ? input.dueTime : undefined
      const reminderMinutesBefore =
        dueDate && dueTime ? (input.reminderMinutesBefore ?? null) : null

      const projectId = input.projectId ?? null
      const completed = recurrenceRule ? false : Boolean(input.completed)
      const isNextAction = Boolean(projectId && !completed && input.isNextAction)

      const newTask: TaskItem = {
        id: createId('task'),
        title: input.title.trim(),
        description: input.description?.trim() || undefined,
        dueDate,
        dueTime,
        calendarId: input.calendarId || undefined,
        reminderMinutesBefore,
        priority: input.priority,
        completed,
        completedAt: !recurrenceRule && input.completed ? nowIso : undefined,
        recurrenceRule,
        recurrenceEndDate: recurrenceRule ? (input.recurrenceEndDate || null) : null,
        parentTaskId: null,
        occurrenceDate: null,
        projectId,
        isNextAction,
        projectLogEntryId: input.projectLogEntryId ?? null,
        deletedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      }

      let nextTasks = [newTask, ...tasksRef.current]
      const mutations: Array<{ taskId: string; action: 'upsert' | 'delete'; updatedAt: string }> = [
        { taskId: newTask.id, action: 'upsert', updatedAt: nowIso },
      ]

      if (projectId && isNextAction) {
        const applied = applyNextActionSelection(nextTasks, projectId, newTask.id, nowIso)
        nextTasks = applied.nextTasks
        for (const changedId of applied.changedTaskIds) {
          if (changedId !== newTask.id) {
            mutations.push({ taskId: changedId, action: 'upsert', updatedAt: nowIso })
          }
        }
      }

      commitTaskMutations(nextTasks, mutations)

      if (isRecurringMaster(newTask)) {
        syncSeriesReminders(newTask, nextTasks, false)
      } else if (newTask.dueDate && newTask.dueTime && newTask.reminderMinutesBefore !== null) {
        enqueueSingleTaskReminder(newTask, 'upsert')
      }

      return newTask
    },
    [commitTaskMutations, enqueueSingleTaskReminder, syncSeriesReminders],
  )

  const updateTask = useCallback(
    (target: TaskDisplayItem, input: TaskInput, scope: TaskEditScope = 'single'): TaskItem | null => {
      const nowIso = new Date().toISOString()
      const currentTasks = tasksRef.current
      const masterId = target.seriesMasterId ?? target.parentTaskId ?? null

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
            true,
          )
        }
        return updatedMaster
      }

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
          true,
        )
        return materialized
      }

      const existing = currentTasks.find((t) => t.id === target.id)
      if (!existing) return null

      const recurrenceRule = input.recurrenceRule ?? null
      const nextDueDate = input.dueDate || (recurrenceRule ? getBogotaNow().dateKey : undefined)
      const nextDueTime = nextDueDate && input.dueTime ? input.dueTime : undefined
      const nextReminder =
        nextDueDate && nextDueTime ? (input.reminderMinutesBefore ?? null) : null
      const nextCompleted = recurrenceRule ? false : (input.completed ?? existing.completed)

      const nextProjectId =
        input.projectId !== undefined ? input.projectId : (existing.projectId ?? null)
      const nextIsNextAction =
        !nextProjectId || nextCompleted
          ? false
          : input.isNextAction !== undefined
            ? Boolean(input.isNextAction)
            : Boolean(existing.isNextAction && nextProjectId === (existing.projectId ?? null))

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
        projectId: nextProjectId,
        isNextAction: nextIsNextAction,
        updatedAt: nowIso,
      }

      let nextTasks = currentTasks.map((t) => (t.id === existing.id ? updatedTask : t))
      const mutations: Array<{ taskId: string; action: 'upsert' | 'delete'; updatedAt: string }> = [
        { taskId: updatedTask.id, action: 'upsert', updatedAt: nowIso },
      ]

      if (nextProjectId && nextIsNextAction) {
        const applied = applyNextActionSelection(nextTasks, nextProjectId, updatedTask.id, nowIso)
        nextTasks = applied.nextTasks
        for (const changedId of applied.changedTaskIds) {
          if (changedId !== updatedTask.id) {
            mutations.push({ taskId: changedId, action: 'upsert', updatedAt: nowIso })
          }
        }
      }

      commitTaskMutations(nextTasks, mutations)

      if (isRecurringMaster(updatedTask)) {
        enqueueSingleTaskReminder(existing, 'cancel', true)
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
          true,
        )
      }

      return updatedTask
    },
    [commitTaskMutations, enqueueSingleTaskReminder, syncSeriesReminders],
  )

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
        enqueueSingleTaskReminder(materialized, 'cancel', true)
        return
      }

      const existing = currentTasks.find((t) => t.id === target.id)
      if (!existing) return

      const nextCompleted = !existing.completed
      const toggled: TaskItem = {
        ...existing,
        completed: nextCompleted,
        completedAt: nextCompleted ? nowIso : undefined,
        // Al completar una siguiente acción no se elige otra automáticamente; se libera para que el usuario decida
        isNextAction: nextCompleted ? false : existing.isNextAction,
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
        true,
      )
    },
    [commitTaskMutations, enqueueSingleTaskReminder],
  )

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
          recurrenceRule:
            target.isVirtualOccurrence || target.parentTaskId ? null : target.recurrenceRule,
          recurrenceEndDate:
            target.isVirtualOccurrence || target.parentTaskId ? null : target.recurrenceEndDate,
          projectId: target.projectId ?? null,
          isNextAction: target.isNextAction,
        },
        'single',
      )
    },
    [updateTask],
  )

  const setProjectNextAction = useCallback(
    (projectId: string, taskId: string | null) => {
      const nowIso = new Date().toISOString()
      const { nextTasks, changedTaskIds } = applyNextActionSelection(
        tasksRef.current,
        projectId,
        taskId,
        nowIso,
      )
      if (changedTaskIds.length === 0) return
      commitTaskMutations(
        nextTasks,
        changedTaskIds.map((id) => ({ taskId: id, action: 'upsert', updatedAt: nowIso })),
      )
    },
    [commitTaskMutations],
  )

  const deleteTask = useCallback(
    (target: TaskDisplayItem, scope: TaskEditScope = 'single') => {
      const nowIso = new Date().toISOString()
      const currentTasks = tasksRef.current
      const masterId = target.seriesMasterId ?? target.parentTaskId ?? null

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
          setReminderQueue(
            enqueueReminderOperations(reminderCancels, { forceCancelIfMissing: true }),
          )
        }
        return
      }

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
        enqueueSingleTaskReminder(tombstone, 'cancel', true)
        return
      }

      const existing = currentTasks.find((t) => t.id === target.id)
      if (!existing) return

      const tombstone: TaskItem = {
        ...existing,
        deletedAt: nowIso,
        updatedAt: nowIso,
      }
      const nextTasks = currentTasks.map((t) => (t.id === existing.id ? tombstone : t))
      commitTaskMutations(nextTasks, [{ taskId: existing.id, action: 'delete', updatedAt: nowIso }])
      enqueueSingleTaskReminder(existing, 'cancel', true)
    },
    [commitTaskMutations, enqueueSingleTaskReminder, syncSeriesReminders],
  )

  // Eventos (con sincronización multidispositivo y eliminación lógica)
  const addEvent = useCallback(
    (input: CalendarEventInput): CalendarEventItem => {
      const nowIso = new Date().toISOString()
      const newEvent: CalendarEventItem = {
        id: createId('evt'),
        title: input.title.trim(),
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
        calendarId: input.calendarId || DEFAULT_CALENDAR_ID,
        reminderMinutesBefore: input.reminderMinutesBefore ?? null,
        notes: input.notes?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
        deletedAt: null,
      }

      const nextEvents = [...eventsRef.current, newEvent]
      eventsRef.current = nextEvents
      setEvents(nextEvents)
      agendaStorage.saveEvents(nextEvents)
      commitEntityMutations('event', [{ id: newEvent.id, action: 'upsert', updatedAt: nowIso }])

      if (newEvent.reminderMinutesBefore !== null && newEvent.reminderMinutesBefore !== undefined) {
        syncEventReminder(newEvent, 'upsert')
      }

      return newEvent
    },
    [commitEntityMutations, syncEventReminder],
  )

  const updateEvent = useCallback(
    (id: string, input: CalendarEventInput) => {
      const nowIso = new Date().toISOString()
      let updatedEvent: CalendarEventItem | null = null
      const nextEvents = eventsRef.current.map((event) => {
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
          updatedAt: nowIso,
        }
        return updatedEvent
      })

      eventsRef.current = nextEvents
      setEvents(nextEvents)
      agendaStorage.saveEvents(nextEvents)

      if (updatedEvent) {
        const evt: CalendarEventItem = updatedEvent
        commitEntityMutations('event', [{ id: evt.id, action: 'upsert', updatedAt: nowIso }])
        syncEventReminder(
          evt,
          evt.reminderMinutesBefore !== null && evt.reminderMinutesBefore !== undefined
            ? 'upsert'
            : 'cancel',
          true,
        )
      }
    },
    [commitEntityMutations, syncEventReminder],
  )

  const deleteEvent = useCallback(
    (id: string) => {
      const existing = eventsRef.current.find((event) => event.id === id)
      if (!existing) return
      const nowIso = new Date().toISOString()
      const nextEvents = eventsRef.current.map((event) =>
        event.id === id ? { ...event, deletedAt: nowIso, updatedAt: nowIso } : event,
      )
      eventsRef.current = nextEvents
      setEvents(nextEvents)
      agendaStorage.saveEvents(nextEvents)
      commitEntityMutations('event', [{ id, action: 'delete', updatedAt: nowIso }])
      syncEventReminder(existing, 'cancel', true)
    },
    [commitEntityMutations, syncEventReminder],
  )

  // Calendarios personalizados (con sincronización multidispositivo)
  const addCalendar = useCallback(
    (input: CalendarCategoryInput): CalendarCategory => {
      const nowIso = new Date().toISOString()
      const newCalendar: CalendarCategory = {
        id: createId('cal'),
        name: input.name.trim(),
        color: input.color,
        visible: input.visible ?? true,
        createdAt: nowIso,
        updatedAt: nowIso,
        deletedAt: null,
      }

      const nextCalendars = [...calendarsRef.current, newCalendar]
      calendarsRef.current = nextCalendars
      setCalendars(nextCalendars)
      agendaStorage.saveCalendars(nextCalendars)
      commitEntityMutations('calendar', [
        { id: newCalendar.id, action: 'upsert', updatedAt: nowIso },
      ])

      return newCalendar
    },
    [commitEntityMutations],
  )

  const updateCalendar = useCallback(
    (id: string, input: CalendarCategoryInput) => {
      const nowIso = new Date().toISOString()
      const nextCalendars = calendarsRef.current.map((calendar) =>
        calendar.id === id
          ? {
              ...calendar,
              name: input.name.trim(),
              color: input.color,
              visible: input.visible ?? calendar.visible,
              updatedAt: nowIso,
            }
          : calendar,
      )
      calendarsRef.current = nextCalendars
      setCalendars(nextCalendars)
      agendaStorage.saveCalendars(nextCalendars)
      commitEntityMutations('calendar', [{ id, action: 'upsert', updatedAt: nowIso }])
    },
    [commitEntityMutations],
  )

  const toggleCalendarVisibility = useCallback(
    (id: string) => {
      const nowIso = new Date().toISOString()
      const nextCalendars = calendarsRef.current.map((calendar) =>
        calendar.id === id
          ? { ...calendar, visible: !calendar.visible, updatedAt: nowIso }
          : calendar,
      )
      calendarsRef.current = nextCalendars
      setCalendars(nextCalendars)
      agendaStorage.saveCalendars(nextCalendars)
      commitEntityMutations('calendar', [{ id, action: 'upsert', updatedAt: nowIso }])
    },
    [commitEntityMutations],
  )

  const deleteCalendar = useCallback(
    (id: string, fallbackCalendarId: string) => {
      const activeCount = calendarsRef.current.filter((c) => !c.deletedAt).length
      if (activeCount <= 1) return
      const nowIso = new Date().toISOString()

      // Reasignar eventos y tareas asociados al calendario de respaldo para no perder datos
      const eventMutations: Array<{ id: string; action: 'upsert'; updatedAt: string }> = []
      const nextEvents = eventsRef.current.map((event) => {
        if ((event.calendarId ?? DEFAULT_CALENDAR_ID) === id && !event.deletedAt) {
          eventMutations.push({ id: event.id, action: 'upsert', updatedAt: nowIso })
          return { ...event, calendarId: fallbackCalendarId, updatedAt: nowIso }
        }
        return event
      })
      if (eventMutations.length > 0) {
        eventsRef.current = nextEvents
        setEvents(nextEvents)
        agendaStorage.saveEvents(nextEvents)
        commitEntityMutations('event', eventMutations)
      }

      const taskMutations: Array<{ taskId: string; action: 'upsert'; updatedAt: string }> = []
      const nextTasks = tasksRef.current.map((task) => {
        if (task.calendarId === id && !task.deletedAt) {
          taskMutations.push({ taskId: task.id, action: 'upsert', updatedAt: nowIso })
          return { ...task, calendarId: fallbackCalendarId, updatedAt: nowIso }
        }
        return task
      })
      if (taskMutations.length > 0) {
        commitTaskMutations(nextTasks, taskMutations)
      }

      const nextCalendars = calendarsRef.current.map((calendar) =>
        calendar.id === id ? { ...calendar, deletedAt: nowIso, updatedAt: nowIso } : calendar,
      )
      calendarsRef.current = nextCalendars
      setCalendars(nextCalendars)
      agendaStorage.saveCalendars(nextCalendars)
      commitEntityMutations('calendar', [{ id, action: 'delete', updatedAt: nowIso }])
    },
    [commitEntityMutations, commitTaskMutations],
  )

  // Inbox (con sincronización multidispositivo y eliminación lógica)
  const addInboxItem = useCallback(
    (content: string): InboxItem => {
      const nowIso = new Date().toISOString()
      const newItem: InboxItem = {
        id: createId('inbox'),
        content: content.trim(),
        createdAt: nowIso,
        updatedAt: nowIso,
        deletedAt: null,
      }

      const nextInbox = [newItem, ...inboxRef.current]
      inboxRef.current = nextInbox
      setInboxItems(nextInbox)
      agendaStorage.saveInbox(nextInbox)
      commitEntityMutations('inbox', [{ id: newItem.id, action: 'upsert', updatedAt: nowIso }])

      return newItem
    },
    [commitEntityMutations],
  )

  const deleteInboxItem = useCallback(
    (id: string) => {
      const existing = inboxRef.current.find((item) => item.id === id)
      if (!existing) return
      const nowIso = new Date().toISOString()
      const nextInbox = inboxRef.current.map((item) =>
        item.id === id ? { ...item, deletedAt: nowIso, updatedAt: nowIso } : item,
      )
      inboxRef.current = nextInbox
      setInboxItems(nextInbox)
      agendaStorage.saveInbox(nextInbox)
      commitEntityMutations('inbox', [{ id, action: 'delete', updatedAt: nowIso }])
    },
    [commitEntityMutations],
  )

  const convertInboxToTask = useCallback(
    (id: string) => {
      const itemToConvert = inboxRef.current.find((item) => item.id === id && !item.deletedAt)
      if (!itemToConvert) return null

      const createdTask = addTask({
        title: itemToConvert.content,
        priority: 'media',
        completed: false,
      })

      deleteInboxItem(id)
      return createdTask
    },
    [addTask, deleteInboxItem],
  )

  const reloadFromStorage = useCallback(() => {
    const loadedTasks = agendaStorage.loadTasks()
    const loadedCalendars = agendaStorage.loadCalendars()
    const loadedEvents = agendaStorage.loadEvents()
    const loadedInbox = agendaStorage.loadInbox()
    tasksRef.current = loadedTasks
    calendarsRef.current = loadedCalendars
    eventsRef.current = loadedEvents
    inboxRef.current = loadedInbox
    setCalendars(loadedCalendars)
    setTasks(loadedTasks)
    setEvents(loadedEvents)
    setInboxItems(loadedInbox)
    setReminderQueue(agendaStorage.loadReminderQueue())
    setPendingSyncCount(getPendingTotalCount())
  }, [])

  const reloadReminderQueue = useCallback(() => {
    setReminderQueue(agendaStorage.loadReminderQueue())
  }, [])

  // Vistas filtradas sin tombstones eliminados para el resto de la UI
  const activeEvents = useMemo(() => events.filter((e) => !e.deletedAt), [events])
  const activeCalendars = useMemo(() => calendars.filter((c) => !c.deletedAt), [calendars])
  const activeInboxItems = useMemo(() => inboxItems.filter((i) => !i.deletedAt), [inboxItems])

  const taskSyncStatus: TaskSyncStatus = !isSupabaseConfigured || !userId
    ? 'local_only'
    : !isOnline
      ? 'offline'
      : isSyncing
        ? 'syncing'
        : syncError
          ? 'error'
          : pendingSyncCount > 0
            ? 'pending'
            : 'synced'

  return {
    tasks,
    events: activeEvents,
    inboxItems: activeInboxItems,
    calendars: activeCalendars,
    reminderQueue,
    taskSyncStatus,
    pendingTaskSyncCount: pendingSyncCount,
    taskSyncError: syncError,
    lastSyncedAt,
    syncTasksNow: runFullSync,
    addTask,
    updateTask,
    toggleTask,
    rescheduleTask,
    setProjectNextAction,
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
