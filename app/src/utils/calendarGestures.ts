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
export const CALENDAR_HOUR_GRID_ATTR = 'data-cal-hour-grid'

export function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function clampHourHeight(value: number): number {
  return clampNumber(Math.round(value), MIN_HOUR_HEIGHT, MAX_HOUR_HEIGHT)
}

/**
 * Permite iniciar un gesto pinch incluso cuando los dedos comienzan muy cerca (< 24px),
 * fijando una base mínima segura para evitar saltos bruscos de escala al separar los dedos.
 */
export function computeEffectivePinchBase(rawDist: number): number {
  if (!Number.isFinite(rawDist) || rawDist <= 0) {
    return PINCH_MIN_INITIAL_DIST_PX
  }
  return Math.max(rawDist, PINCH_MIN_INITIAL_DIST_PX)
}

/**
 * Calcula el minuto focal exacto respecto a la grilla horaria real (descontando encabezados sticky).
 */
export function computeFocalAnchorMinutes(
  centerViewportY: number,
  hourGridTopViewport: number,
  hourHeight: number,
): number {
  const safeHourHeight = Math.max(1, hourHeight)
  const maxGridHeight = 24 * safeHourHeight
  const offsetInGrid = clampNumber(centerViewportY - hourGridTopViewport, 0, maxGridHeight)
  return clampNumber((offsetInGrid / safeHourHeight) * 60, 0, 24 * 60)
}

/**
 * Calcula el scrollY de documento necesario para mantener fijo el minuto focal bajo los dedos
 * tras cambiar la altura horaria.
 */
export function computeAnchoredScrollTop(
  hourGridTopDoc: number,
  anchorMinutes: number,
  nextHourHeight: number,
  anchorViewportY: number,
): number {
  const newAnchorOffset = (clampNumber(anchorMinutes, 0, 24 * 60) / 60) * Math.max(1, nextHourHeight)
  return Math.max(0, Math.round(hourGridTopDoc + newAnchorOffset - anchorViewportY))
}

/**
 * Devuelve el elemento de grilla horaria real (00:00..24:00) dentro del contenedor del calendario,
 * descontando encabezados sticky y filas de "todo el día" en vistas multi-día.
 */
export function getCalendarHourGridElement(wrapper: HTMLElement): HTMLElement {
  return wrapper.querySelector<HTMLElement>(`[${CALENDAR_HOUR_GRID_ATTR}="true"]`) ?? wrapper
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

// ============================================================================
// Controlador unificado de Pinch-to-Zoom (táctil + trackpad) desacoplado del JSX
// ============================================================================

export interface CalendarPinchZoomUpdate {
  nextHeight: number
  anchorMinutes: number
  anchorViewportY: number
  hourGridTopDoc: number
}

export interface CalendarPinchZoomOptions {
  getHourHeight: () => number
  getGestureMode: () => CalendarGestureMode
  setGestureMode: (mode: CalendarGestureMode) => void
  onCancelSubGestures: () => void
  onApplyZoom: (update: CalendarPinchZoomUpdate) => void
  onPersistZoom: (height: number) => void
}

function measureTouchPair(touches: TouchList): { dist: number; centerY: number } {
  const t0 = touches[0]
  const t1 = touches[1]
  const dx = t0.clientX - t1.clientX
  const dy = t0.clientY - t1.clientY
  return {
    dist: Math.hypot(dx, dy),
    centerY: (t0.clientY + t1.clientY) / 2,
  }
}

/**
 * Adjunta el ciclo de vida completo de pinch-to-zoom (táctil + trackpad) al nodo DOM real
 * montado de la vista horaria y devuelve una función de limpieza total sin fugas ni estados atascados.
 */
export function attachCalendarPinchZoom(
  wrapper: HTMLElement,
  options: CalendarPinchZoomOptions,
): () => void {
  const {
    getHourHeight,
    getGestureMode,
    setGestureMode,
    onCancelSubGestures,
    onApplyZoom,
    onPersistZoom,
  } = options

  let activePinch: {
    rawInitialDist: number
    effectiveBaseDist: number
    initialHeight: number
    anchorMinutes: number
    anchorViewportY: number
    hourGridTopDoc: number
    engaged: boolean
  } | null = null

  let rafId: number | null = null
  let pendingUpdate: CalendarPinchZoomUpdate | null = null
  let wheelSaveTimer: number | null = null

  const flushRafUpdate = () => {
    rafId = null
    if (!pendingUpdate) return
    const payload = pendingUpdate
    pendingUpdate = null
    onApplyZoom(payload)
  }

  const scheduleZoomUpdate = (payload: CalendarPinchZoomUpdate) => {
    pendingUpdate = payload
    if (typeof window.requestAnimationFrame === 'function') {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(flushRafUpdate)
      }
    } else {
      flushRafUpdate()
    }
  }

  const finishTouchPinch = (shouldPersist: boolean) => {
    const wasEngaged = Boolean(activePinch?.engaged)

    if (rafId !== null) {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }
    if (shouldPersist && pendingUpdate) {
      flushRafUpdate()
    } else {
      pendingUpdate = null
    }

    activePinch = null

    if (shouldPersist && wasEngaged) {
      onPersistZoom(getHourHeight())
    }

    if (getGestureMode() === 'pinching') {
      setGestureMode('idle')
    }
  }

  const beginTouchPinch = (touches: TouchList) => {
    const { dist, centerY } = measureTouchPair(touches)
    const hourGridEl = getCalendarHourGridElement(wrapper)
    const rect = hourGridEl.getBoundingClientRect()
    const scrollY = typeof window.scrollY === 'number' ? window.scrollY : 0
    const hourGridTopDoc = rect.top + scrollY
    const currentHeight = getHourHeight()
    const anchorMinutes = computeFocalAnchorMinutes(centerY, rect.top, currentHeight)

    setGestureMode('pinching')
    onCancelSubGestures()

    activePinch = {
      rawInitialDist: dist,
      effectiveBaseDist: computeEffectivePinchBase(dist),
      initialHeight: currentHeight,
      anchorMinutes,
      anchorViewportY: centerY,
      hourGridTopDoc,
      engaged: false,
    }
  }

  const onTouchStart = (event: TouchEvent) => {
    if (event.touches.length !== 2) {
      if (activePinch || getGestureMode() === 'pinching') {
        finishTouchPinch(true)
      }
      return
    }

    if (event.cancelable) event.preventDefault()
    beginTouchPinch(event.touches)
  }

  const onTouchMove = (event: TouchEvent) => {
    if (event.touches.length !== 2) {
      if (activePinch || getGestureMode() === 'pinching') {
        finishTouchPinch(true)
      }
      return
    }

    if (event.cancelable) event.preventDefault()

    if (!activePinch) {
      beginTouchPinch(event.touches)
      return
    }

    const { dist, centerY } = measureTouchPair(event.touches)
    const effectiveCurrentDist = Math.max(
      1,
      activePinch.effectiveBaseDist + (dist - activePinch.rawInitialDist),
    )

    const { nextHeight, engaged } = computePinchHourHeight(
      activePinch.initialHeight,
      activePinch.effectiveBaseDist,
      effectiveCurrentDist,
      activePinch.engaged,
    )
    activePinch.engaged = engaged
    if (!engaged) return

    scheduleZoomUpdate({
      nextHeight,
      anchorMinutes: activePinch.anchorMinutes,
      anchorViewportY: centerY,
      hourGridTopDoc: activePinch.hourGridTopDoc,
    })
  }

  const onTouchEnd = (event: TouchEvent) => {
    if (event.touches.length < 2) {
      finishTouchPinch(true)
    }
  }

  const onTouchCancel = () => {
    finishTouchPinch(false)
  }

  const preventNativeSafariGesture = (event: Event) => {
    if (event.cancelable) event.preventDefault()
  }

  const onWheel = (event: WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey) return
    if (event.cancelable) event.preventDefault()

    const clampedDelta = clampNumber(event.deltaY, -60, 60)
    const factor = Math.exp(-clampedDelta * 0.0065)
    const hourGridEl = getCalendarHourGridElement(wrapper)
    const rect = hourGridEl.getBoundingClientRect()
    const scrollY = typeof window.scrollY === 'number' ? window.scrollY : 0
    const hourGridTopDoc = rect.top + scrollY
    const currentHeight = getHourHeight()
    const anchorMinutes = computeFocalAnchorMinutes(event.clientY, rect.top, currentHeight)

    scheduleZoomUpdate({
      nextHeight: currentHeight * factor,
      anchorMinutes,
      anchorViewportY: event.clientY,
      hourGridTopDoc,
    })

    if (wheelSaveTimer !== null) window.clearTimeout(wheelSaveTimer)
    wheelSaveTimer = window.setTimeout(() => {
      onPersistZoom(getHourHeight())
      wheelSaveTimer = null
    }, 220)
  }

  const onWindowBlur = () => {
    if (activePinch || getGestureMode() === 'pinching') {
      finishTouchPinch(false)
    }
  }

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      if (activePinch || getGestureMode() === 'pinching') {
        finishTouchPinch(false)
      }
    }
  }

  wrapper.addEventListener('touchstart', onTouchStart, { passive: false })
  wrapper.addEventListener('touchmove', onTouchMove, { passive: false })
  wrapper.addEventListener('touchend', onTouchEnd)
  wrapper.addEventListener('touchcancel', onTouchCancel)
  wrapper.addEventListener('gesturestart', preventNativeSafariGesture, { passive: false })
  wrapper.addEventListener('gesturechange', preventNativeSafariGesture, { passive: false })
  wrapper.addEventListener('gestureend', preventNativeSafariGesture, { passive: false })
  wrapper.addEventListener('wheel', onWheel, { passive: false })
  window.addEventListener('blur', onWindowBlur)
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange)
  }

  return () => {
    finishTouchPinch(false)
    if (wheelSaveTimer !== null) {
      window.clearTimeout(wheelSaveTimer)
      wheelSaveTimer = null
    }
    wrapper.removeEventListener('touchstart', onTouchStart)
    wrapper.removeEventListener('touchmove', onTouchMove)
    wrapper.removeEventListener('touchend', onTouchEnd)
    wrapper.removeEventListener('touchcancel', onTouchCancel)
    wrapper.removeEventListener('gesturestart', preventNativeSafariGesture)
    wrapper.removeEventListener('gesturechange', preventNativeSafariGesture)
    wrapper.removeEventListener('gestureend', preventNativeSafariGesture)
    wrapper.removeEventListener('wheel', onWheel)
    window.removeEventListener('blur', onWindowBlur)
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }
}
