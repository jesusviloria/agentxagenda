import type { HabitDefinition, HabitFrequency, HabitInput, HabitLogItem } from '../../types/agenda'
import { addDays, parseDateKey } from '../../utils/dateTime'

const HABITS_STORAGE_KEY = 'agenda_agentx_habits_v1'
const HABIT_LOGS_STORAGE_KEY = 'agenda_agentx_habit_logs_v1'
const SCHEMA_VERSION_KEY = 'agenda_agentx_habits_schema_version'
const CURRENT_SCHEMA_VERSION = '1'

export const HABIT_COLOR_PALETTE = [
  '#7D987C',
  '#4E8A7A',
  '#5D7EA8',
  '#9A7B56',
  '#A56B63',
  '#7C6FA6',
  '#B68F40',
]

export const WEEKDAY_OPTIONS: Array<{ value: number; short: string; label: string }> = [
  { value: 1, short: 'L', label: 'Lunes' },
  { value: 2, short: 'M', label: 'Martes' },
  { value: 3, short: 'X', label: 'Miércoles' },
  { value: 4, short: 'J', label: 'Jueves' },
  { value: 5, short: 'V', label: 'Viernes' },
  { value: 6, short: 'S', label: 'Sábado' },
  { value: 0, short: 'D', label: 'Domingo' },
]

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isValidHabit(value: unknown): value is HabitDefinition {
  if (!isRecord(value)) return false
  const freqValid = value.frequency === 'daily' || value.frequency === 'specific_days'
  const daysValid =
    Array.isArray(value.daysOfWeek) &&
    value.daysOfWeek.every((d) => typeof d === 'number' && d >= 0 && d <= 6)
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.color === 'string' &&
    freqValid &&
    daysValid &&
    typeof value.active === 'boolean' &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    (value.description === undefined || typeof value.description === 'string') &&
    (value.deletedAt === undefined ||
      value.deletedAt === null ||
      typeof value.deletedAt === 'string')
  )
}

function isValidHabitLog(value: unknown): value is HabitLogItem {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.habitId === 'string' &&
    typeof value.date === 'string' &&
    typeof value.completedAt === 'string' &&
    typeof value.createdAt === 'string'
  )
}

function readHabitsRaw(): HabitDefinition[] {
  try {
    const raw = window.localStorage.getItem(HABITS_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    return parsed.filter((item): item is HabitDefinition => {
      if (!isValidHabit(item) || seen.has(item.id)) return false
      seen.add(item.id)
      return true
    })
  } catch {
    return []
  }
}

function writeHabitsRaw(habits: HabitDefinition[]): void {
  try {
    window.localStorage.setItem(SCHEMA_VERSION_KEY, CURRENT_SCHEMA_VERSION)
    window.localStorage.setItem(HABITS_STORAGE_KEY, JSON.stringify(habits))
  } catch {
    // Ignorar errores de cuota
  }
}

function readLogsRaw(): HabitLogItem[] {
  try {
    const raw = window.localStorage.getItem(HABIT_LOGS_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    // Garantizar unicidad por (habitId, date)
    const seenKeys = new Set<string>()
    return parsed.filter((item): item is HabitLogItem => {
      if (!isValidHabitLog(item)) return false
      const key = `${item.habitId}::${item.date}`
      if (seenKeys.has(key)) return false
      seenKeys.add(key)
      return true
    })
  } catch {
    return []
  }
}

function writeLogsRaw(logs: HabitLogItem[]): void {
  try {
    window.localStorage.setItem(SCHEMA_VERSION_KEY, CURRENT_SCHEMA_VERSION)
    window.localStorage.setItem(HABIT_LOGS_STORAGE_KEY, JSON.stringify(logs))
  } catch {
    // Ignorar errores de cuota
  }
}

export function getDayOfWeekFromDateKey(dateKey: string): number {
  const { year, month, day } = parseDateKey(dateKey)
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0)).getUTCDay()
}

export function isHabitScheduledOnDate(habit: HabitDefinition, dateKey: string): boolean {
  if (habit.frequency === 'daily') return true
  const dow = getDayOfWeekFromDateKey(dateKey)
  return habit.daysOfWeek.includes(dow)
}

export interface HabitStats {
  scheduledToday: boolean
  completedToday: boolean
  currentStreak: number
  bestStreak: number
  completionRate30d: number
  totalCompletions: number
  recent14Days: Array<{
    dateKey: string
    scheduled: boolean
    completed: boolean
  }>
}

/**
 * Calcula rachas, porcentaje de cumplimiento (últimos 30 días programados) e historial reciente
 * de forma determinista y sin depender de reloj local del navegador.
 */
export function computeHabitStats(
  habit: HabitDefinition,
  logs: HabitLogItem[],
  todayKey: string,
): HabitStats {
  const doneDates = new Set(logs.filter((l) => l.habitId === habit.id).map((l) => l.date))
  const scheduledToday = isHabitScheduledOnDate(habit, todayKey)
  const completedToday = doneDates.has(todayKey)

  // Racha actual: camina hacia atrás por días programados desde hoy (si hoy aún no se marca, permite contar desde el día programado anterior)
  let currentStreak = 0
  let cursor = todayKey
  let started = false
  for (let i = 0; i < 365; i += 1) {
    if (isHabitScheduledOnDate(habit, cursor)) {
      if (doneDates.has(cursor)) {
        currentStreak += 1
        started = true
      } else if (i === 0 && !started) {
        // Hoy aún está en curso; no romper racha previa si ayer estuvo cumplido
      } else {
        break
      }
    }
    cursor = addDays(cursor, -1)
  }

  // Mejor racha histórica (últimos 180 días)
  let bestStreak = currentStreak
  let running = 0
  for (let offset = -179; offset <= 0; offset += 1) {
    const dk = addDays(todayKey, offset)
    if (!isHabitScheduledOnDate(habit, dk)) continue
    if (doneDates.has(dk)) {
      running += 1
      if (running > bestStreak) bestStreak = running
    } else {
      running = 0
    }
  }

  // Porcentaje de cumplimiento en últimos 30 días (desde fecha de creación o -29 días)
  const createdDateKey = habit.createdAt.slice(0, 10)
  const windowStart = addDays(todayKey, -29)
  const effectiveStart = createdDateKey > windowStart && createdDateKey <= todayKey ? createdDateKey : windowStart

  let scheduledCount = 0
  let completedCount = 0
  let d = effectiveStart
  for (let guard = 0; guard < 31 && d <= todayKey; guard += 1) {
    if (isHabitScheduledOnDate(habit, d)) {
      scheduledCount += 1
      if (doneDates.has(d)) completedCount += 1
    }
    d = addDays(d, 1)
  }

  const completionRate30d =
    scheduledCount === 0 ? 0 : Math.round((completedCount / scheduledCount) * 100)

  const recent14Days: HabitStats['recent14Days'] = []
  for (let offset = -13; offset <= 0; offset += 1) {
    const dk = addDays(todayKey, offset)
    recent14Days.push({
      dateKey: dk,
      scheduled: isHabitScheduledOnDate(habit, dk),
      completed: doneDates.has(dk),
    })
  }

  return {
    scheduledToday,
    completedToday,
    currentStreak,
    bestStreak,
    completionRate30d,
    totalCompletions: doneDates.size,
    recent14Days,
  }
}

export function formatHabitFrequencyLabel(frequency: HabitFrequency, daysOfWeek: number[]): string {
  if (frequency === 'daily') return 'Todos los días'
  if (daysOfWeek.length === 0) return 'Días específicos'
  const ordered = WEEKDAY_OPTIONS.filter((opt) => daysOfWeek.includes(opt.value)).map(
    (opt) => opt.short,
  )
  return ordered.join(' · ')
}

export const habitsRepository = {
  listAllHabits(): HabitDefinition[] {
    return readHabitsRaw()
  },

  listActiveHabits(): HabitDefinition[] {
    return readHabitsRaw().filter((h) => !h.deletedAt)
  },

  listLogs(): HabitLogItem[] {
    return readLogsRaw()
  },

  createHabit(input: HabitInput): HabitDefinition {
    const nowIso = new Date().toISOString()
    const all = readHabitsRaw()
    const cleanDays =
      input.frequency === 'specific_days'
        ? Array.from(new Set(input.daysOfWeek ?? [1, 2, 3, 4, 5])).filter(
            (d) => Number.isInteger(d) && d >= 0 && d <= 6,
          )
        : [0, 1, 2, 3, 4, 5, 6]

    const created: HabitDefinition = {
      id: createId('hab'),
      name: input.name.trim(),
      description: input.description?.trim() || undefined,
      color: input.color || HABIT_COLOR_PALETTE[all.length % HABIT_COLOR_PALETTE.length],
      frequency: input.frequency,
      daysOfWeek: cleanDays.length > 0 ? cleanDays : [1, 2, 3, 4, 5],
      active: input.active ?? true,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }
    writeHabitsRaw([...all, created])
    return created
  },

  updateHabit(id: string, patch: Partial<HabitInput>): HabitDefinition | null {
    const nowIso = new Date().toISOString()
    const all = readHabitsRaw()
    let updated: HabitDefinition | null = null
    const next = all.map((habit) => {
      if (habit.id !== id) return habit
      const nextFrequency = patch.frequency ?? habit.frequency
      const nextDays =
        nextFrequency === 'daily'
          ? [0, 1, 2, 3, 4, 5, 6]
          : patch.daysOfWeek
            ? Array.from(new Set(patch.daysOfWeek)).filter((d) => d >= 0 && d <= 6)
            : habit.daysOfWeek

      updated = {
        ...habit,
        name: patch.name !== undefined ? patch.name.trim() : habit.name,
        description:
          patch.description !== undefined ? patch.description.trim() || undefined : habit.description,
        color: patch.color !== undefined ? patch.color : habit.color,
        frequency: nextFrequency,
        daysOfWeek: nextDays.length > 0 ? nextDays : [1, 2, 3, 4, 5],
        active: patch.active !== undefined ? patch.active : habit.active,
        updatedAt: nowIso,
      }
      return updated
    })
    if (updated) {
      writeHabitsRaw(next)
    }
    return updated
  },

  softDeleteHabit(id: string): HabitDefinition[] {
    const nowIso = new Date().toISOString()
    const all = readHabitsRaw()
    const next = all.map((h) => (h.id === id ? { ...h, deletedAt: nowIso, updatedAt: nowIso } : h))
    writeHabitsRaw(next)
    return next.filter((h) => !h.deletedAt)
  },

  /**
   * Registra el cumplimiento de un hábito en una fecha específica (YYYY-MM-DD).
   * Idempotente: impide crear dos registros para el mismo hábito y día.
   */
  markCompleted(habitId: string, dateKey: string): { logs: HabitLogItem[]; created: boolean } {
    const logs = readLogsRaw()
    const alreadyExists = logs.some((l) => l.habitId === habitId && l.date === dateKey)
    if (alreadyExists) {
      return { logs, created: false }
    }
    const nowIso = new Date().toISOString()
    const nextLog: HabitLogItem = {
      id: createId('hlog'),
      habitId,
      date: dateKey,
      completedAt: nowIso,
      createdAt: nowIso,
    }
    const nextLogs = [nextLog, ...logs]
    writeLogsRaw(nextLogs)
    return { logs: nextLogs, created: true }
  },

  /**
   * Deshace el registro de cumplimiento de un hábito en una fecha específica.
   */
  undoCompleted(habitId: string, dateKey: string): { logs: HabitLogItem[]; removed: boolean } {
    const logs = readLogsRaw()
    const nextLogs = logs.filter((l) => !(l.habitId === habitId && l.date === dateKey))
    if (nextLogs.length === logs.length) {
      return { logs, removed: false }
    }
    writeLogsRaw(nextLogs)
    return { logs: nextLogs, removed: true }
  },

  toggleCompletion(habitId: string, dateKey: string): { logs: HabitLogItem[]; completed: boolean } {
    const logs = readLogsRaw()
    const exists = logs.some((l) => l.habitId === habitId && l.date === dateKey)
    if (exists) {
      const res = this.undoCompleted(habitId, dateKey)
      return { logs: res.logs, completed: false }
    }
    const res = this.markCompleted(habitId, dateKey)
    return { logs: res.logs, completed: true }
  },
}
