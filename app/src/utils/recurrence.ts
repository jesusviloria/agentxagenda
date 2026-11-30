import type { TaskDisplayItem, TaskItem, TaskRecurrenceRule } from '../types/agenda'
import {
  addDays,
  addMonthsClamped,
  addYearsClamped,
  diffDays,
  formatShortDueDate,
  parseDateKey,
} from './dateTime'

export const RECURRENCE_OPTIONS: Array<{ value: TaskRecurrenceRule | null; label: string }> = [
  { value: null, label: 'Sin repetición' },
  { value: 'daily', label: 'Todos los días' },
  { value: 'weekly', label: 'Cada semana' },
  { value: 'monthly', label: 'Cada mes' },
  { value: 'yearly', label: 'Cada año' },
]

export const RECURRENCE_LABELS: Record<TaskRecurrenceRule, string> = {
  daily: 'Todos los días',
  weekly: 'Cada semana',
  monthly: 'Cada mes',
  yearly: 'Cada año',
}

export const RECURRENCE_SHORT_LABELS: Record<TaskRecurrenceRule, string> = {
  daily: 'Diaria',
  weekly: 'Semanal',
  monthly: 'Mensual',
  yearly: 'Anual',
}

export function buildOccurrenceId(masterId: string, occurrenceDate: string): string {
  return `occ__${masterId}__${occurrenceDate}`
}

export function isRecurringMaster(task: TaskItem): boolean {
  return Boolean(task.recurrenceRule && !task.parentTaskId && !task.deletedAt)
}

export function formatRecurrenceSummary(
  rule: TaskRecurrenceRule | null | undefined,
  endDate: string | null | undefined,
  todayKey: string,
): string {
  if (!rule) return 'Sin repetición'
  const base = RECURRENCE_LABELS[rule]
  if (!endDate) return base
  return `${base} · hasta ${formatShortDueDate(endDate, todayKey)}`
}

/**
 * Genera únicamente las fechas de ocurrencia que caen dentro de [rangeStart, rangeEnd]
 * sin materializar cientos de filas futuras en base de datos.
 */
export function getOccurrenceDatesInRange(
  startDateKey: string,
  rule: TaskRecurrenceRule,
  endDateKey: string | null | undefined,
  rangeStart: string,
  rangeEnd: string,
  maxCount: number = 120,
): string[] {
  if (!startDateKey || rangeEnd < startDateKey) return []
  const effectiveEnd = endDateKey && endDateKey < rangeEnd ? endDateKey : rangeEnd
  if (effectiveEnd < startDateKey || effectiveEnd < rangeStart) return []

  const results: string[] = []
  const anchor = parseDateKey(startDateKey)

  if (rule === 'daily') {
    const startDelta = Math.max(0, diffDays(startDateKey, rangeStart))
    let cursor = addDays(startDateKey, startDelta)
    while (cursor <= effectiveEnd && results.length < maxCount) {
      if (cursor >= rangeStart) results.push(cursor)
      cursor = addDays(cursor, 1)
    }
    return results
  }

  if (rule === 'weekly') {
    const rawDelta = Math.max(0, diffDays(startDateKey, rangeStart))
    const weekSteps = Math.floor(rawDelta / 7)
    let cursor = addDays(startDateKey, weekSteps * 7)
    if (cursor < rangeStart) {
      cursor = addDays(cursor, 7)
    }
    while (cursor <= effectiveEnd && results.length < maxCount) {
      if (cursor >= rangeStart) results.push(cursor)
      cursor = addDays(cursor, 7)
    }
    return results
  }

  if (rule === 'monthly') {
    const startParts = parseDateKey(rangeStart)
    let monthOffset = Math.max(
      0,
      (startParts.year - anchor.year) * 12 + (startParts.month - anchor.month) - 1,
    )
    let guard = 0
    while (guard < 600 && results.length < maxCount) {
      const candidate = addMonthsClamped(startDateKey, monthOffset, anchor.day)
      if (candidate > effectiveEnd) break
      if (candidate >= rangeStart && candidate >= startDateKey) {
        results.push(candidate)
      }
      monthOffset += 1
      guard += 1
    }
    return results
  }

  // yearly
  const startParts = parseDateKey(rangeStart)
  let yearOffset = Math.max(0, startParts.year - anchor.year - 1)
  let guard = 0
  while (guard < 100 && results.length < maxCount) {
    const candidate = addYearsClamped(startDateKey, yearOffset, anchor.month, anchor.day)
    if (candidate > effectiveEnd) break
    if (candidate >= rangeStart && candidate >= startDateKey) {
      results.push(candidate)
    }
    yearOffset += 1
    guard += 1
  }
  return results
}

/**
 * Expande las tareas (regulares + ocurrencias materializadas + ocurrencias virtuales en el rango)
 * garantizando una única fuente de verdad compartida entre Tareas, Hoy y Calendario.
 */
export function expandTasksForRange(
  rawTasks: TaskItem[],
  rangeStart: string,
  rangeEnd: string,
): TaskDisplayItem[] {
  const masterMap = new Map<string, TaskItem>()
  const exceptionKeys = new Set<string>()

  for (const task of rawTasks) {
    if (isRecurringMaster(task)) {
      masterMap.set(task.id, task)
    }
    if (task.parentTaskId && task.occurrenceDate) {
      exceptionKeys.add(`${task.parentTaskId}::${task.occurrenceDate}`)
    }
  }

  const expanded: TaskDisplayItem[] = []

  // 1. Incluir tareas independientes y ocurrencias materializadas activas (completadas o editadas)
  for (const task of rawTasks) {
    if (task.deletedAt) continue

    if (isRecurringMaster(task)) {
      // Si un master recurrente no tuviera fecha de inicio, mostrarlo sin expandir para no perderlo
      if (!task.dueDate) {
        expanded.push({
          ...task,
          isVirtualOccurrence: false,
          seriesMasterId: task.id,
          effectiveRecurrenceRule: task.recurrenceRule ?? null,
          effectiveRecurrenceEndDate: task.recurrenceEndDate ?? null,
        })
      }
      continue
    }

    const master = task.parentTaskId ? masterMap.get(task.parentTaskId) : undefined
    expanded.push({
      ...task,
      isVirtualOccurrence: false,
      seriesMasterId: master ? master.id : (task.parentTaskId ?? null),
      effectiveRecurrenceRule: master?.recurrenceRule ?? task.recurrenceRule ?? null,
      effectiveRecurrenceEndDate: master?.recurrenceEndDate ?? task.recurrenceEndDate ?? null,
    })
  }

  // 2. Generar ocurrencias virtuales únicamente dentro de [rangeStart, rangeEnd]
  for (const master of masterMap.values()) {
    if (!master.dueDate || !master.recurrenceRule) continue

    const dates = getOccurrenceDatesInRange(
      master.dueDate,
      master.recurrenceRule,
      master.recurrenceEndDate,
      rangeStart,
      rangeEnd,
    )

    for (const dateKey of dates) {
      const exceptionKey = `${master.id}::${dateKey}`
      if (exceptionKeys.has(exceptionKey)) {
        // Ya existe una ocurrencia completada, editada o eliminada para esta fecha
        continue
      }

      expanded.push({
        id: buildOccurrenceId(master.id, dateKey),
        title: master.title,
        description: master.description,
        dueDate: dateKey,
        dueTime: master.dueTime,
        calendarId: master.calendarId,
        reminderMinutesBefore: master.reminderMinutesBefore ?? null,
        priority: master.priority,
        completed: false,
        createdAt: master.createdAt,
        updatedAt: master.updatedAt ?? master.createdAt,
        recurrenceRule: null,
        recurrenceEndDate: null,
        parentTaskId: master.id,
        occurrenceDate: dateKey,
        isVirtualOccurrence: true,
        seriesMasterId: master.id,
        effectiveRecurrenceRule: master.recurrenceRule,
        effectiveRecurrenceEndDate: master.recurrenceEndDate ?? null,
      })
    }
  }

  return expanded
}

/**
 * Obtiene las próximas ocurrencias pendientes con hora y recordatorio de una serie
 * para sincronizarlas con el sistema de notificaciones push (ventana deslizante eficiente).
 */
export function getUpcomingSeriesOccurrencesForReminders(
  master: TaskItem,
  rawTasks: TaskItem[],
  todayKey: string,
  horizonDays: number = 14,
  maxCount: number = 7,
): TaskDisplayItem[] {
  if (!isRecurringMaster(master) || !master.dueDate || !master.recurrenceRule) return []
  const rangeEnd = addDays(todayKey, horizonDays)
  const exceptionKeys = new Set<string>()
  for (const task of rawTasks) {
    if (task.parentTaskId === master.id && task.occurrenceDate) {
      exceptionKeys.add(task.occurrenceDate)
    }
  }

  const dates = getOccurrenceDatesInRange(
    master.dueDate,
    master.recurrenceRule,
    master.recurrenceEndDate,
    todayKey,
    rangeEnd,
    maxCount + exceptionKeys.size + 4,
  )

  const upcoming: TaskDisplayItem[] = []
  for (const dateKey of dates) {
    if (exceptionKeys.has(dateKey)) continue
    upcoming.push({
      id: buildOccurrenceId(master.id, dateKey),
      title: master.title,
      description: master.description,
      dueDate: dateKey,
      dueTime: master.dueTime,
      calendarId: master.calendarId,
      reminderMinutesBefore: master.reminderMinutesBefore ?? null,
      priority: master.priority,
      completed: false,
      createdAt: master.createdAt,
      updatedAt: master.updatedAt ?? master.createdAt,
      parentTaskId: master.id,
      occurrenceDate: dateKey,
      isVirtualOccurrence: true,
      seriesMasterId: master.id,
      effectiveRecurrenceRule: master.recurrenceRule,
      effectiveRecurrenceEndDate: master.recurrenceEndDate ?? null,
    })
    if (upcoming.length >= maxCount) break
  }

  return upcoming
}

/**
 * Resuelve la tarea maestra original al abrir la edición de "Toda la serie"
 * desde cualquier ocurrencia (virtual o excepcional), preservando su fecha de inicio
 * y campos reales en lugar de sobrescribirlos con los de la ocurrencia seleccionada.
 */
export function resolveSeriesMasterForEdit(
  rawTasks: TaskItem[],
  target: TaskDisplayItem,
): TaskDisplayItem {
  const masterId = target.seriesMasterId ?? target.parentTaskId ?? target.id
  const master = rawTasks.find((t) => t.id === masterId && !t.deletedAt)
  if (!master) return target

  return {
    ...master,
    isVirtualOccurrence: false,
    seriesMasterId: master.id,
    effectiveRecurrenceRule: master.recurrenceRule ?? null,
    effectiveRecurrenceEndDate: master.recurrenceEndDate ?? null,
  }
}

/**
 * Construye el snapshot correcto tras guardar la edición de "Toda la serie":
 * - Si la serie dejó de ser recurrente, devuelve la tarea maestra independiente (sin ID occ__...).
 * - Si sigue siendo recurrente, resuelve una ocurrencia válida dentro del rango de la serie.
 */
export function buildPostSeriesSaveSnapshot(
  savedMaster: TaskItem,
  previousTarget: TaskDisplayItem,
): TaskDisplayItem {
  if (!savedMaster.recurrenceRule) {
    return {
      ...savedMaster,
      isVirtualOccurrence: false,
      seriesMasterId: null,
      effectiveRecurrenceRule: null,
      effectiveRecurrenceEndDate: null,
    }
  }

  const candidateDate = previousTarget.occurrenceDate ?? previousTarget.dueDate ?? savedMaster.dueDate
  const isCandidateValid = Boolean(
    candidateDate &&
      savedMaster.dueDate &&
      candidateDate >= savedMaster.dueDate &&
      (!savedMaster.recurrenceEndDate || candidateDate <= savedMaster.recurrenceEndDate),
  )
  const anchorDate = isCandidateValid ? candidateDate : savedMaster.dueDate

  return {
    ...savedMaster,
    id: anchorDate ? buildOccurrenceId(savedMaster.id, anchorDate) : savedMaster.id,
    dueDate: anchorDate,
    occurrenceDate: anchorDate ?? null,
    parentTaskId: anchorDate ? savedMaster.id : null,
    isVirtualOccurrence: Boolean(anchorDate),
    seriesMasterId: savedMaster.id,
    effectiveRecurrenceRule: savedMaster.recurrenceRule,
    effectiveRecurrenceEndDate: savedMaster.recurrenceEndDate ?? null,
  }
}
