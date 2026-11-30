import type { TaskItem, TaskPriority, TaskRecurrenceRule, TaskSyncQueueItem } from '../types/agenda'
import { agendaStorage } from './storage'
import { supabase } from './supabase'

interface AgendaTaskDbRow {
  id: string
  user_id: string
  title: string
  description: string | null
  due_date: string | null
  due_time: string | null
  calendar_id: string | null
  priority: TaskPriority
  completed: boolean
  completed_at: string | null
  recurrence_rule: TaskRecurrenceRule | null
  recurrence_end_date: string | null
  reminder_minutes_before: number | null
  parent_task_id: string | null
  occurrence_date: string | null
  deleted_at: string | null
  created_at: string
  updated_at: string
}

function toTimestampMs(iso: string | undefined | null): number {
  if (!iso) return 0
  const parsed = Date.parse(iso)
  return Number.isNaN(parsed) ? 0 : parsed
}

function getEffectiveUpdatedAt(task: TaskItem): string {
  return task.updatedAt || task.createdAt || new Date().toISOString()
}

function shouldRetainLocally(task: TaskItem): boolean {
  if (!task.deletedAt) return true
  // Conservar tombstones de excepciones recurrentes para que el expansor offline omita esa fecha
  return Boolean(task.parentTaskId && task.occurrenceDate)
}

function taskToDbRow(task: TaskItem, userId: string): AgendaTaskDbRow {
  return {
    id: task.id,
    user_id: userId,
    title: task.title,
    description: task.description?.trim() ? task.description.trim() : null,
    due_date: task.dueDate || null,
    due_time: task.dueDate && task.dueTime ? task.dueTime : null,
    calendar_id: task.calendarId || null,
    priority: task.priority,
    completed: Boolean(task.completed),
    completed_at: task.completed ? (task.completedAt || getEffectiveUpdatedAt(task)) : null,
    recurrence_rule: task.recurrenceRule ?? null,
    recurrence_end_date: task.recurrenceRule ? (task.recurrenceEndDate ?? null) : null,
    reminder_minutes_before:
      task.dueDate && task.dueTime ? (task.reminderMinutesBefore ?? null) : null,
    parent_task_id: task.parentTaskId ?? null,
    occurrence_date: task.occurrenceDate ?? null,
    deleted_at: task.deletedAt ?? null,
    created_at: task.createdAt,
    updated_at: getEffectiveUpdatedAt(task),
  }
}

function dbRowToTask(row: AgendaTaskDbRow): TaskItem {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? undefined,
    dueDate: row.due_date ?? undefined,
    dueTime: row.due_time ?? undefined,
    calendarId: row.calendar_id ?? undefined,
    priority: row.priority,
    completed: Boolean(row.completed),
    completedAt: row.completed_at ?? undefined,
    recurrenceRule: row.recurrence_rule ?? null,
    recurrenceEndDate: row.recurrence_end_date ?? null,
    reminderMinutesBefore: row.reminder_minutes_before ?? null,
    parentTaskId: row.parent_task_id ?? null,
    occurrenceDate: row.occurrence_date ?? null,
    deletedAt: row.deleted_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/**
 * Reconciliación pura pull-first entre el estado local y remoto:
 * - Solo sube tareas que no existen en remoto o cuyo updatedAt local es estrictamente más reciente.
 * - Nunca sobrescribe cambios más recientes de otro dispositivo ni resucita tareas eliminadas remotamente.
 */
export function reconcileTaskStates(
  localTasks: TaskItem[],
  remoteTasks: TaskItem[],
): { mergedTasks: TaskItem[]; tasksToUpload: TaskItem[] } {
  const localMap = new Map<string, TaskItem>()
  for (const task of localTasks) {
    localMap.set(task.id, task)
  }

  const remoteMap = new Map<string, TaskItem>()
  for (const task of remoteTasks) {
    remoteMap.set(task.id, task)
  }

  const mergedMap = new Map<string, TaskItem>()
  const tasksToUpload: TaskItem[] = []
  const allIds = new Set<string>([...localMap.keys(), ...remoteMap.keys()])

  for (const id of allIds) {
    const localTask = localMap.get(id)
    const remoteTask = remoteMap.get(id)

    if (localTask && !remoteTask) {
      const normalizedLocal: TaskItem = {
        ...localTask,
        updatedAt: getEffectiveUpdatedAt(localTask),
      }
      mergedMap.set(id, normalizedLocal)
      tasksToUpload.push(normalizedLocal)
      continue
    }

    if (!localTask && remoteTask) {
      mergedMap.set(id, remoteTask)
      continue
    }

    if (localTask && remoteTask) {
      const localTs = toTimestampMs(getEffectiveUpdatedAt(localTask))
      const remoteTs = toTimestampMs(getEffectiveUpdatedAt(remoteTask))

      if (localTs > remoteTs) {
        const normalizedLocal: TaskItem = {
          ...localTask,
          updatedAt: getEffectiveUpdatedAt(localTask),
        }
        mergedMap.set(id, normalizedLocal)
        tasksToUpload.push(normalizedLocal)
      } else {
        // Remoto igual o más reciente (incluyendo deletedAt remoto): nunca sobrescribir ni resucitar
        mergedMap.set(id, remoteTask)
      }
    }
  }

  const mergedTasks = Array.from(mergedMap.values()).filter(shouldRetainLocally)
  return { mergedTasks, tasksToUpload }
}

/**
 * Preserva las mutaciones locales ocurridas mientras una sincronización estaba en vuelo,
 * evitando que el resultado de una instantánea anterior descarte cambios recientes pendientes.
 */
export function applyInFlightLocalChanges(
  syncedMergedTasks: TaskItem[],
  liveLocalTasks: TaskItem[],
  remainingQueue: TaskSyncQueueItem[],
): TaskItem[] {
  if (remainingQueue.length === 0) return syncedMergedTasks

  const mergedMap = new Map<string, TaskItem>()
  for (const task of syncedMergedTasks) {
    mergedMap.set(task.id, task)
  }

  const liveMap = new Map<string, TaskItem>()
  for (const task of liveLocalTasks) {
    liveMap.set(task.id, task)
  }

  for (const queued of remainingQueue) {
    const liveTask = liveMap.get(queued.taskId)
    if (!liveTask) continue

    const syncedTask = mergedMap.get(queued.taskId)
    const liveTs = toTimestampMs(getEffectiveUpdatedAt(liveTask))
    const syncedTs = syncedTask ? toTimestampMs(getEffectiveUpdatedAt(syncedTask)) : -1

    if (!syncedTask || liveTs >= syncedTs) {
      mergedMap.set(queued.taskId, liveTask)
    }
  }

  return Array.from(mergedMap.values())
}

/**
 * Encola o actualiza de forma coalescente una operación pendiente para una tarea.
 * Nunca duplica entradas para el mismo taskId.
 */
export function enqueueTaskSyncMutations(
  mutations: Array<{ taskId: string; action: 'upsert' | 'delete'; updatedAt: string }>,
): TaskSyncQueueItem[] {
  if (mutations.length === 0) return agendaStorage.loadTaskSyncQueue()

  const map = new Map<string, TaskSyncQueueItem>()
  for (const item of agendaStorage.loadTaskSyncQueue()) {
    map.set(item.taskId, item)
  }

  for (const mutation of mutations) {
    map.set(mutation.taskId, {
      taskId: mutation.taskId,
      action: mutation.action,
      updatedAt: mutation.updatedAt,
    })
  }

  const next = Array.from(map.values())
  agendaStorage.saveTaskSyncQueue(next)
  return next
}

export interface TaskSyncResult {
  ok: boolean
  mergedTasks: TaskItem[]
  remainingQueueCount: number
  errorMessage?: string
}

/**
 * Sincronización bidireccional pull-first, segura y offline-first con public.agenda_tasks.
 * Estrategia:
 * 1. Descarga primero todas las filas remotas del usuario autenticado (protegido por RLS).
 * 2. Reconcilia por (id, updatedAt): solo selecciona para subir las filas inexistentes en remoto
 *    o estrictamente más recientes localmente (respetando deleted_at sin resucitar borrados).
 * 3. Sube únicamente ese conjunto filtrado a Supabase.
 * 4. Limpia solo las entradas de la cola ya cubiertas por la instantánea y preserva cualquier
 *    edición local hecha mientras la red estaba en vuelo.
 */
export async function syncTasksWithSupabase(
  localTasks: TaskItem[],
  userId: string,
  getLatestLocalTasks: () => TaskItem[] = () => localTasks,
): Promise<TaskSyncResult> {
  if (!supabase) {
    return {
      ok: false,
      mergedTasks: getLatestLocalTasks(),
      remainingQueueCount: agendaStorage.loadTaskSyncQueue().length,
      errorMessage: 'Supabase no está configurado.',
    }
  }

  const snapshotQueue = agendaStorage.loadTaskSyncQueue()

  try {
    // 1. PULL FIRST: descargar todas las tareas del usuario autenticado (RLS garantiza auth.uid() = user_id)
    const { data: remoteData, error: fetchError } = await supabase
      .from('agenda_tasks')
      .select('*')
      .eq('user_id', userId)

    if (fetchError) {
      return {
        ok: false,
        mergedTasks: getLatestLocalTasks(),
        remainingQueueCount: agendaStorage.loadTaskSyncQueue().length,
        errorMessage: fetchError.message,
      }
    }

    const remoteTasks = ((remoteData ?? []) as AgendaTaskDbRow[]).map(dbRowToTask)

    // 2. RECONCILIAR: comparar updatedAt antes de decidir qué se sube
    const { mergedTasks, tasksToUpload } = reconcileTaskStates(localTasks, remoteTasks)

    // 3. PUSH SELECTIVO: subir únicamente tareas inexistentes en remoto o más recientes localmente
    if (tasksToUpload.length > 0) {
      const rowsToPush = tasksToUpload.map((task) => taskToDbRow(task, userId))
      const { error: pushError } = await supabase
        .from('agenda_tasks')
        .upsert(rowsToPush, { onConflict: 'user_id,id' })

      if (pushError) {
        return {
          ok: false,
          mergedTasks: getLatestLocalTasks(),
          remainingQueueCount: agendaStorage.loadTaskSyncQueue().length,
          errorMessage: pushError.message,
        }
      }
    }

    // 4. LIMPIAR COLA SIN PERDER CAMBIOS EN VUELO
    const syncedSnapshotMap = new Map<string, string>()
    for (const item of snapshotQueue) {
      syncedSnapshotMap.set(item.taskId, item.updatedAt)
    }
    const latestQueue = agendaStorage.loadTaskSyncQueue()
    const remainingQueue = latestQueue.filter((item) => {
      const syncedAt = syncedSnapshotMap.get(item.taskId)
      if (!syncedAt) return true
      return toTimestampMs(item.updatedAt) > toTimestampMs(syncedAt)
    })
    agendaStorage.saveTaskSyncQueue(remainingQueue)

    // 5. PRESERVAR EDICIONES LOCALES OCURRIDAS DURANTE EL VUELO
    const finalTasks = applyInFlightLocalChanges(
      mergedTasks,
      getLatestLocalTasks(),
      remainingQueue,
    )
    agendaStorage.saveTasks(finalTasks)

    return {
      ok: true,
      mergedTasks: finalTasks,
      remainingQueueCount: remainingQueue.length,
    }
  } catch (err) {
    return {
      ok: false,
      mergedTasks: getLatestLocalTasks(),
      remainingQueueCount: agendaStorage.loadTaskSyncQueue().length,
      errorMessage: err instanceof Error ? err.message : 'Error de red al sincronizar tareas.',
    }
  }
}
