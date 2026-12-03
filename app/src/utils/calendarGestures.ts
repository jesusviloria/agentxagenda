import { snapToInterval } from './dateTime'

export type CalendarGestureMode =
  | 'idle'
  | 'pinching'
  | 'event-selection'
  | 'event-drag'
  | 'event-resize'

export interface CalendarProvisionalSelection {
  dateKey: string
  startMin: number
  endMin: number
  anchorClientX: number
  anchorClientY: number
  /** true mientras el dedo/puntero sigue presionado arrastrando el rango */
  isActiveDrag: boolean
}

export const CALENDAR_SNAP_MINUTES = 15
export const CALENDAR_MIN_DURATION_MINUTES = 15
export const CALENDAR_DEFAULT_SELECTION_MINUTES = 30
export const CALENDAR_MAX_DAY_MINUTES = 23 * 60 + 59
export const CALENDAR_LONG_PRESS_MS = 400
export const CALENDAR_EVENT_HOLD_MS = 360
export const CALENDAR_MOVE_CANCEL_PX = 8
export const CALENDAR_DRAG_THRESHOLD_PX = 6
export const CALENDAR_RESIZE_THRESHOLD_PX = 4

export const MIN_HOUR_HEIGHT = 40
export const MAX_HOUR_HEIGHT = 128
export const DEFAULT_HOUR_HEIGHT = 64
export const ZOOM_STEP = 12
export const PINCH_MIN_INITIAL_DIST_PX = 24
export const PINCH_DEADZONE_PX = 4

export function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function clampHourHeight(value: number): number {
  return clampNumber(Math.round(value), MIN_HOUR_HEIGHT, MAX_HOUR_HEIGHT)
}

/**
 * Calcula la nueva altura horaria durante un gesto pinch a partir de la distancia inicial
 * y actual entre dos dedos, aplicando deadzone inicial para evitar saltos por micro-movimientos.
 */
export function computePinchHourHeight(
  initialHeight: number,
  initialDist: number,
  currentDist: number,
  hasEngaged: boolean,
): { nextHeight: number; engaged: boolean } {
  if (
    !Number.isFinite(initialDist) ||
    !Number.isFinite(currentDist) ||
    initialDist < PINCH_MIN_INITIAL_DIST_PX ||
    currentDist <= 0
  ) {
    return { nextHeight: clampHourHeight(initialHeight), engaged: hasEngaged }
  }

  const engaged = hasEngaged || Math.abs(currentDist - initialDist) >= PINCH_DEADZONE_PX
  if (!engaged) {
    return { nextHeight: clampHourHeight(initialHeight), engaged: false }
  }

  // Factor suavizado y acotado para impedir saltos bruscos si un dedo se mueve erráticamente
  const rawRatio = currentDist / initialDist
  const safeRatio = clampNumber(rawRatio, 0.25, 4)
  const nextHeight = clampHourHeight(initialHeight * safeRatio)
  return { nextHeight, engaged: true }
}

/**
 * Calcula el rango horario [startMin, endMin] durante `event-selection` (presión prolongada):
 * - Sin movimiento inicial: bloque de 30 min desde `anchorMin` (ajustado si está al final del día).
 * - Movimiento hacia abajo (`pointerMin >= anchorMin`): fija inicio en `anchorMin` y ajusta fin
 *   en pasos de 15 min (permite 15, 30, 45, 60, 90, 120+ min).
 * - Movimiento hacia arriba (`pointerMin < anchorMin`): adelanta la hora inicial en pasos de 15 min
 *   manteniendo estable el límite inferior en `anchorMin + 30` (sin saltos al cruzar el punto inicial).
 */
export function computeSelectionRange(
  anchorMinRaw: number,
  pointerMinRaw: number,
  hasMoved: boolean,
): { startMin: number; endMin: number } {
  const maxAnchorStart = CALENDAR_MAX_DAY_MINUTES - CALENDAR_MIN_DURATION_MINUTES
  const anchorStart = clampNumber(
    Math.floor(anchorMinRaw / CALENDAR_SNAP_MINUTES) * CALENDAR_SNAP_MINUTES,
    0,
    maxAnchorStart,
  )
  const defaultEnd = Math.min(
    CALENDAR_MAX_DAY_MINUTES,
    anchorStart + CALENDAR_DEFAULT_SELECTION_MINUTES,
  )

  if (!hasMoved) {
    return {
      startMin: anchorStart,
      endMin: Math.max(anchorStart + CALENDAR_MIN_DURATION_MINUTES, defaultEnd),
    }
  }

  const clampedPointer = clampNumber(pointerMinRaw, 0, CALENDAR_MAX_DAY_MINUTES)

  if (clampedPointer >= anchorStart) {
    const snappedEnd = snapToInterval(clampedPointer, CALENDAR_SNAP_MINUTES)
    const endMin = clampNumber(
      snappedEnd,
      anchorStart + CALENDAR_MIN_DURATION_MINUTES,
      CALENDAR_MAX_DAY_MINUTES,
    )
    return { startMin: anchorStart, endMin }
  }

  const snappedStart = snapToInterval(clampedPointer, CALENDAR_SNAP_MINUTES)
  const startMin = clampNumber(
    snappedStart,
    0,
    Math.max(0, defaultEnd - CALENDAR_MIN_DURATION_MINUTES),
  )
  return {
    startMin,
    endMin: Math.max(startMin + CALENDAR_MIN_DURATION_MINUTES, defaultEnd),
  }
}

export function formatSelectionDuration(startMin: number, endMin: number): string {
  const diff = Math.max(CALENDAR_MIN_DURATION_MINUTES, endMin - startMin)
  if (diff < 60) return `${diff} min`
  const hours = Math.floor(diff / 60)
  const mins = diff % 60
  if (mins === 0) return `${hours} h`
  return `${hours} h ${mins} min`
}

/**
 * Calcula el rango horario al mover o redimensionar un evento existente
 * con saltos estrictos de 15 min, duración mínima de 15 min y límites [00:00, 23:59].
 */
export function computeEventDragRange(
  mode: 'move' | 'resize-top' | 'resize-bottom',
  origStart: number,
  origEnd: number,
  deltaY: number,
  hourHeight: number,
): { nextStart: number; nextEnd: number } {
  const safeHourHeight = Math.max(1, hourHeight)
  const rawDeltaMinutes = (deltaY / safeHourHeight) * 60
  const snappedDelta = snapToInterval(rawDeltaMinutes, CALENDAR_SNAP_MINUTES)
  const origDuration = Math.max(CALENDAR_MIN_DURATION_MINUTES, origEnd - origStart)

  if (mode === 'move') {
    const targetStart = snapToInterval(origStart + snappedDelta, CALENDAR_SNAP_MINUTES)
    const nextStart = clampNumber(targetStart, 0, CALENDAR_MAX_DAY_MINUTES - origDuration)
    const nextEnd = Math.min(CALENDAR_MAX_DAY_MINUTES, nextStart + origDuration)
    return { nextStart, nextEnd }
  }

  if (mode === 'resize-bottom') {
    const targetEnd = snapToInterval(origEnd + snappedDelta, CALENDAR_SNAP_MINUTES)
    const nextEnd = clampNumber(
      targetEnd,
      origStart + CALENDAR_MIN_DURATION_MINUTES,
      CALENDAR_MAX_DAY_MINUTES,
    )
    return { nextStart: origStart, nextEnd }
  }

  const targetStart = snapToInterval(origStart + snappedDelta, CALENDAR_SNAP_MINUTES)
  const nextStart = clampNumber(
    targetStart,
    0,
    origEnd - CALENDAR_MIN_DURATION_MINUTES,
  )
  return { nextStart, nextEnd: origEnd }
}

// ============================================================================
// Controlador seguro de bloqueo temporal de scroll (compatible con iOS Safari)
// ============================================================================

let activeScrollLocks = 0

function preventTouchScroll(event: TouchEvent) {
  if (activeScrollLocks > 0 && event.touches.length === 1 && event.cancelable) {
    event.preventDefault()
  }
}

function releaseAllScrollLocksEmergency() {
  if (activeScrollLocks <= 0) return
  activeScrollLocks = 0
  if (typeof window !== 'undefined') {
    window.removeEventListener('touchmove', preventTouchScroll)
    window.removeEventListener('blur', releaseAllScrollLocksEmergency)
    document.removeEventListener('visibilitychange', handleVisibilityEmergency)
    document.documentElement.classList.remove('cal-scroll-locked')
  }
}

function handleVisibilityEmergency() {
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
    releaseAllScrollLocksEmergency()
  }
}

/**
 * Bloquea temporalmente el desplazamiento vertical de la página mientras dura una selección
 * o arrastre activo en el calendario, devolviendo una función idempotente de liberación.
 */
export function acquireCalendarScrollLock(): () => void {
  if (typeof window === 'undefined') return () => {}

  let released = false
  activeScrollLocks += 1

  if (activeScrollLocks === 1) {
    document.documentElement.classList.add('cal-scroll-locked')
    window.addEventListener('touchmove', preventTouchScroll, { passive: false })
    window.addEventListener('blur', releaseAllScrollLocksEmergency)
    document.addEventListener('visibilitychange', handleVisibilityEmergency)
  }

  return () => {
    if (released) return
    released = true
    activeScrollLocks = Math.max(0, activeScrollLocks - 1)
    if (activeScrollLocks === 0) {
      document.documentElement.classList.remove('cal-scroll-locked')
      window.removeEventListener('touchmove', preventTouchScroll)
      window.removeEventListener('blur', releaseAllScrollLocksEmergency)
      document.removeEventListener('visibilitychange', handleVisibilityEmergency)
    }
  }
}
