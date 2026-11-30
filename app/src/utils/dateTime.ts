import type { CalendarEventItem } from '../types/agenda'

export const BOGOTA_TIMEZONE = 'America/Bogota'

export interface BogotaNow {
  dateKey: string
  year: number
  month: number
  day: number
  hours: number
  minutes: number
  totalMinutes: number
  epochMs: number
}

export interface WeekDayInfo {
  dateKey: string
  shortLetter: string
  shortName: string
  dayNumber: number
}

const WEEKDAY_LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
const WEEKDAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

const MONTHS_FULL = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
]

const MONTHS_SHORT = [
  'ene.',
  'feb.',
  'mar.',
  'abr.',
  'may.',
  'jun.',
  'jul.',
  'ago.',
  'sep.',
  'oct.',
  'nov.',
  'dic.',
]

const WEEKDAYS_FULL = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
]

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function getBogotaNow(referenceDate: Date = new Date()): BogotaNow {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: BOGOTA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })

  const parts = formatter.formatToParts(referenceDate)
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0)

  const year = read('year')
  const month = read('month')
  const day = read('day')
  const rawHours = read('hour')
  const hours = rawHours === 24 ? 0 : rawHours
  const minutes = read('minute')

  return {
    dateKey: `${year}-${pad2(month)}-${pad2(day)}`,
    year,
    month,
    day,
    hours,
    minutes,
    totalMinutes: hours * 60 + minutes,
    epochMs: referenceDate.getTime(),
  }
}

export function parseDateKey(dateKey: string): { year: number; month: number; day: number } {
  const [year, month, day] = dateKey.split('-').map(Number)
  return { year, month, day }
}

function dateKeyToUtcNoon(dateKey: string): Date {
  const { year, month, day } = parseDateKey(dateKey)
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
}

export function addDays(dateKey: string, deltaDays: number): string {
  const utc = dateKeyToUtcNoon(dateKey)
  utc.setUTCDate(utc.getUTCDate() + deltaDays)
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`
}

export function diffDays(fromDateKey: string, toDateKey: string): number {
  const a = dateKeyToUtcNoon(fromDateKey).getTime()
  const b = dateKeyToUtcNoon(toDateKey).getTime()
  return Math.round((b - a) / 86_400_000)
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function buildDateKey(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`
}

export function addMonthsClamped(dateKey: string, deltaMonths: number, anchorDay?: number): string {
  const { year, month, day } = parseDateKey(dateKey)
  const targetDayBase = anchorDay ?? day
  const totalMonths = year * 12 + (month - 1) + deltaMonths
  const targetYear = Math.floor(totalMonths / 12)
  const targetMonth = ((totalMonths % 12) + 12) % 12 + 1
  const clampedDay = Math.min(targetDayBase, getDaysInMonth(targetYear, targetMonth))
  return buildDateKey(targetYear, targetMonth, clampedDay)
}

export function addYearsClamped(
  dateKey: string,
  deltaYears: number,
  anchorMonth?: number,
  anchorDay?: number,
): string {
  const { year, month, day } = parseDateKey(dateKey)
  const targetYear = year + deltaYears
  const targetMonth = anchorMonth ?? month
  const targetDayBase = anchorDay ?? day
  const clampedDay = Math.min(targetDayBase, getDaysInMonth(targetYear, targetMonth))
  return buildDateKey(targetYear, targetMonth, clampedDay)
}

export function getRangeDates(startDateKey: string, count: number): WeekDayInfo[] {
  return Array.from({ length: count }, (_, index) => {
    const key = addDays(startDateKey, index)
    const utc = dateKeyToUtcNoon(key)
    const mondayIndex = (utc.getUTCDay() + 6) % 7
    const { day } = parseDateKey(key)
    return {
      dateKey: key,
      shortLetter: WEEKDAY_LETTERS[mondayIndex],
      shortName: WEEKDAY_NAMES[mondayIndex],
      dayNumber: day,
    }
  })
}

export interface MonthGridCell {
  dateKey: string
  dayNumber: number
  inCurrentMonth: boolean
}

export function getMonthGridDates(year: number, month: number): MonthGridCell[] {
  const firstOfMonth = buildDateKey(year, month, 1)
  const firstUtc = dateKeyToUtcNoon(firstOfMonth)
  const mondayIndex = (firstUtc.getUTCDay() + 6) % 7
  const gridStart = addDays(firstOfMonth, -mondayIndex)

  return Array.from({ length: 42 }, (_, index) => {
    const key = addDays(gridStart, index)
    const parsed = parseDateKey(key)
    return {
      dateKey: key,
      dayNumber: parsed.day,
      inCurrentMonth: parsed.year === year && parsed.month === month,
    }
  })
}

export function formatMonthNameEs(month: number): string {
  const name = MONTHS_FULL[month - 1] ?? ''
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`
}

export function formatDayColumnHeaderEs(
  dateKey: string,
  todayKey: string,
): { title: string; subtitle: string; isToday: boolean } {
  const delta = diffDays(todayKey, dateKey)
  const utc = dateKeyToUtcNoon(dateKey)
  const weekday = WEEKDAYS_FULL[utc.getUTCDay()] ?? ''
  const { month, day } = parseDateKey(dateKey)
  const shortDate = `${day} ${MONTHS_SHORT[month - 1] ?? ''}`

  if (delta === 0) return { title: 'Hoy', subtitle: `${weekday}, ${shortDate}`, isToday: true }
  if (delta === 1) return { title: 'Mañana', subtitle: `${weekday}, ${shortDate}`, isToday: false }
  if (delta === -1) return { title: 'Ayer', subtitle: `${weekday}, ${shortDate}`, isToday: false }
  return { title: weekday, subtitle: shortDate, isToday: false }
}

export function formatTimestampEs(isoTimestamp: string | undefined): string {
  if (!isoTimestamp) return '—'
  const date = new Date(isoTimestamp)
  if (Number.isNaN(date.getTime())) return '—'
  const bogota = getBogotaNow(date)
  const { day, month, year } = bogota
  const time = formatTime12h(minutesToTime(bogota.totalMinutes))
  return `${day} ${MONTHS_SHORT[month - 1] ?? ''} ${year} · ${time}`
}

export function getWeekDates(referenceDateKey: string): WeekDayInfo[] {
  const utc = dateKeyToUtcNoon(referenceDateKey)
  const sundayZeroDay = utc.getUTCDay()
  const mondayOffset = sundayZeroDay === 0 ? -6 : 1 - sundayZeroDay
  const mondayKey = addDays(referenceDateKey, mondayOffset)

  return Array.from({ length: 7 }, (_, index) => {
    const key = addDays(mondayKey, index)
    const { day } = parseDateKey(key)
    return {
      dateKey: key,
      shortLetter: WEEKDAY_LETTERS[index],
      shortName: WEEKDAY_NAMES[index],
      dayNumber: day,
    }
  })
}

export function formatMonthYearEs(dateKey: string): string {
  const { year, month } = parseDateKey(dateKey)
  const monthName = MONTHS_FULL[month - 1] ?? ''
  return `${monthName.charAt(0).toUpperCase()}${monthName.slice(1)} ${year}`
}

export function formatFullDateEs(dateKey: string): string {
  const utc = dateKeyToUtcNoon(dateKey)
  const weekday = WEEKDAYS_FULL[utc.getUTCDay()] ?? ''
  const { year, month, day } = parseDateKey(dateKey)
  return `${weekday}, ${day} de ${MONTHS_SHORT[month - 1] ?? ''} de ${year}`
}

export function formatTodaySubtitleEs(dateKey: string): string {
  const utc = dateKeyToUtcNoon(dateKey)
  const weekday = WEEKDAYS_FULL[utc.getUTCDay()] ?? ''
  const { month, day } = parseDateKey(dateKey)
  return `${weekday}, ${day} de ${MONTHS_FULL[month - 1] ?? ''} · Un paso a la vez`
}

export function formatShortDueDate(dateKey: string | undefined, todayKey: string): string {
  if (!dateKey) return 'Sin fecha'
  const delta = diffDays(todayKey, dateKey)
  if (delta === 0) return 'Hoy'
  if (delta === 1) return 'Mañana'
  if (delta === -1) return 'Ayer'
  const { month, day } = parseDateKey(dateKey)
  return `${day} ${MONTHS_SHORT[month - 1] ?? ''}`
}

export function timeToMinutes(timeHHMM: string): number {
  const [hours, minutes] = timeHHMM.split(':').map(Number)
  return (hours || 0) * 60 + (minutes || 0)
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)))
  const hours = Math.floor(clamped / 60)
  const minutes = clamped % 60
  return `${pad2(hours)}:${pad2(minutes)}`
}

export function formatTime12h(timeHHMM: string): string {
  const total = timeToMinutes(timeHHMM)
  const hours24 = Math.floor(total / 60)
  const minutes = total % 60
  const period = hours24 >= 12 ? 'p.m.' : 'a.m.'
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12
  return `${hours12}:${pad2(minutes)} ${period}`
}

export function formatHourLabel(hour: number): string {
  const normalized = ((hour % 24) + 24) % 24
  if (normalized === 0) return '12 a.m.'
  if (normalized < 12) return `${normalized} a.m.`
  if (normalized === 12) return 'Mediodía'
  return `${normalized - 12} p.m.`
}

export function formatMinutes12h(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440
  return formatTime12h(minutesToTime(normalized))
}

export function snapToInterval(minutes: number, interval: number = 15): number {
  return Math.round(minutes / interval) * interval
}

export function getDefaultEventTimes(
  now: BogotaNow,
  suggestedHour?: number,
): { startTime: string; endTime: string } {
  if (typeof suggestedHour === 'number') {
    const startMinutes = Math.max(0, Math.min(23 * 60, suggestedHour * 60))
    const endMinutes = Math.min(23 * 60 + 55, startMinutes + 60)
    return {
      startTime: minutesToTime(startMinutes),
      endTime: minutesToTime(endMinutes),
    }
  }

  const roundedUp = Math.ceil(now.totalMinutes / 30) * 30
  if (roundedUp >= 23 * 60 + 30) {
    return { startTime: '23:00', endTime: '23:45' }
  }
  const endMinutes = Math.min(23 * 60 + 55, roundedUp + 60)
  return {
    startTime: minutesToTime(roundedUp),
    endTime: minutesToTime(endMinutes),
  }
}

export function getUpcomingEventsWithinHours(
  events: CalendarEventItem[],
  now: BogotaNow,
  windowHours: number = 3,
): CalendarEventItem[] {
  const windowMinutes = windowHours * 60

  return events
    .map((event) => {
      const dayDelta = diffDays(now.dateKey, event.date)
      const startOffset = dayDelta * 1440 + timeToMinutes(event.startTime) - now.totalMinutes
      const endOffset = dayDelta * 1440 + timeToMinutes(event.endTime) - now.totalMinutes
      return { event, startOffset, endOffset }
    })
    .filter(({ startOffset, endOffset }) => endOffset > 0 && startOffset <= windowMinutes)
    .sort((a, b) => a.startOffset - b.startOffset)
    .map(({ event }) => event)
}

export function formatCapturedLabel(isoTimestamp: string, now: BogotaNow): string {
  const createdDate = new Date(isoTimestamp)
  if (Number.isNaN(createdDate.getTime())) {
    return 'Capturado recientemente'
  }

  const diffMs = now.epochMs - createdDate.getTime()
  const diffMins = Math.floor(diffMs / 60_000)

  if (diffMins < 1) return 'Capturado hace un momento'
  if (diffMins < 60) return `Capturado hace ${diffMins} min`

  const createdBogota = getBogotaNow(createdDate)
  const timeStr = formatTime12h(minutesToTime(createdBogota.totalMinutes))
  const dayDelta = diffDays(createdBogota.dateKey, now.dateKey)

  if (dayDelta === 0) return `Capturado hoy · ${timeStr}`
  if (dayDelta === 1) return `Capturado ayer · ${timeStr}`

  const { month, day } = parseDateKey(createdBogota.dateKey)
  return `Capturado ${day} ${MONTHS_SHORT[month - 1] ?? ''} · ${timeStr}`
}

export interface PositionedCalendarEvent {
  event: CalendarEventItem
  startMinutes: number
  endMinutes: number
  column: number
  totalColumns: number
}

export function layoutDayEvents(events: CalendarEventItem[]): PositionedCalendarEvent[] {
  const sorted = [...events]
    .map((event) => ({
      event,
      startMinutes: timeToMinutes(event.startTime),
      endMinutes: timeToMinutes(event.endTime),
    }))
    .filter((item) => item.endMinutes > item.startMinutes)
    .sort((a, b) => a.startMinutes - b.startMinutes || b.endMinutes - a.endMinutes)

  const clusters: Array<typeof sorted> = []

  for (const item of sorted) {
    const currentCluster = clusters[clusters.length - 1]
    if (!currentCluster) {
      clusters.push([item])
      continue
    }
    const maxEnd = Math.max(...currentCluster.map((entry) => entry.endMinutes))
    if (item.startMinutes < maxEnd) {
      currentCluster.push(item)
    } else {
      clusters.push([item])
    }
  }

  const positioned: PositionedCalendarEvent[] = []

  for (const cluster of clusters) {
    const columnEnds: number[] = []
    const assigned = cluster.map((item) => {
      let colIndex = columnEnds.findIndex((endMin) => endMin <= item.startMinutes)
      if (colIndex === -1) {
        colIndex = columnEnds.length
        columnEnds.push(item.endMinutes)
      } else {
        columnEnds[colIndex] = item.endMinutes
      }
      return { ...item, column: colIndex }
    })

    const totalColumns = columnEnds.length
    for (const item of assigned) {
      positioned.push({ ...item, totalColumns })
    }
  }

  return positioned
}
