import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, MutableRefObject, PointerEvent as ReactPointerEvent } from 'react'
import { DEFAULT_CALENDAR_ID } from '../../data/calendars'
import type {
  CalendarEventInput,
  CalendarEventItem,
  TaskDisplayItem,
} from '../../types/agenda'
import {
  acquireCalendarScrollLock,
  CALENDAR_DRAG_THRESHOLD_PX,
  CALENDAR_LONG_PRESS_MS,
  CALENDAR_MAX_DAY_MINUTES,
  CALENDAR_MIN_DURATION_MINUTES,
  CALENDAR_MOVE_CANCEL_PX,
  CALENDAR_SNAP_MINUTES,
  clampNumber,
  computeSelectionRange,
  formatSelectionDuration,
} from '../../utils/calendarGestures'
import type {
  CalendarGestureMode,
  CalendarProvisionalSelection,
} from '../../utils/calendarGestures'
import type { BogotaNow } from '../../utils/dateTime'
import {
  addDays,
  diffDays,
  formatHourLabel,
  formatMinutes12h,
  formatTime12h,
  minutesToTime,
  snapToInterval,
  timeToMinutes,
} from '../../utils/dateTime'

type EventDragMode = 'move' | 'resize-top' | 'resize-bottom'

interface ActiveDragState {
  event: CalendarEventItem
  mode: EventDragMode
  pointerId: number
  pointerType: string
  startClientX: number
  startClientY: number
  origStart: number
  origEnd: number
  previewStart: number
  previewEnd: number
  isDragging: boolean
  readyToDrag: boolean
}

interface PendingEmptySelection {
  pointerId: number
  targetEl: HTMLElement
  dateKey: string
  anchorMin: number
  startClientX: number
  startClientY: number
  activated: boolean
  hasMoved: boolean
}

type TimelineEntry =
  | {
      kind: 'event'
      id: string
      event: CalendarEventItem
      realStartRel: number
      realEndRel: number
      visibleStartRel: number
      visibleEndRel: number
      clippedTop: boolean
      clippedBottom: boolean
    }
  | {
      kind: 'task'
      id: string
      task: TaskDisplayItem
      realStartRel: number
      realEndRel: number
      visibleStartRel: number
      visibleEndRel: number
      clippedTop: boolean
      clippedBottom: boolean
    }

type PositionedEntry = TimelineEntry & {
  column: number
  totalColumns: number
}

interface EventTimelineProps {
  events: CalendarEventItem[]
  timedTasks?: TaskDisplayItem[]
  calendarColorMap: Record<string, string>
  baseDate: string
  windowStartMinutes: number
  windowEndMinutes: number
  hourHeight?: number
  now: BogotaNow
  showNowLine: boolean
  compact?: boolean
  selectedEventId?: string | null
  provisionalSelection?: CalendarProvisionalSelection | null
  gestureModeRef?: MutableRefObject<CalendarGestureMode>
  registerCancelSubGestures?: (cancelFn: (() => void) | null) => void
  onSelectEvent?: (eventId: string | null) => void
  onSelectionChange?: (selection: CalendarProvisionalSelection | null) => void
  onSelectionComplete?: (selection: CalendarProvisionalSelection) => void
  onOpenEventDetail: (event: CalendarEventItem) => void
  onUpdateEvent: (id: string, input: CalendarEventInput) => void
  onOpenTask?: (task: TaskDisplayItem) => void
  onToggleTask?: (task: TaskDisplayItem) => void
}

const TASK_SLOT_DURATION_MINUTES = 30
const UNSELECTED_TOUCH_HOLD_MS = 320

function layoutWindowEntries(items: TimelineEntry[]): PositionedEntry[] {
  const sorted = [...items].sort(
    (a, b) => a.visibleStartRel - b.visibleStartRel || b.visibleEndRel - a.visibleEndRel,
  )

  const clusters: Array<TimelineEntry[]> = []
  for (const item of sorted) {
    const currentCluster = clusters[clusters.length - 1]
    if (!currentCluster) {
      clusters.push([item])
      continue
    }
    const maxEnd = Math.max(...currentCluster.map((entry) => entry.visibleEndRel))
    if (item.visibleStartRel < maxEnd) {
      currentCluster.push(item)
    } else {
      clusters.push([item])
    }
  }

  const result: PositionedEntry[] = []
  for (const cluster of clusters) {
    const columnEnds: number[] = []
    const assigned = cluster.map((item) => {
      let colIndex = columnEnds.findIndex((endMin) => endMin <= item.visibleStartRel)
      if (colIndex === -1) {
        colIndex = columnEnds.length
        columnEnds.push(item.visibleEndRel)
      } else {
        columnEnds[colIndex] = item.visibleEndRel
      }
      return { ...item, column: colIndex }
    })

    const totalColumns = columnEnds.length
    for (const item of assigned) {
      result.push({ ...item, totalColumns })
    }
  }

  return result
}

export function EventTimeline({
  events,
  timedTasks = [],
  calendarColorMap,
  baseDate,
  windowStartMinutes,
  windowEndMinutes,
  hourHeight = 64,
  now,
  showNowLine,
  compact = false,
  selectedEventId = null,
  provisionalSelection = null,
  gestureModeRef,
  registerCancelSubGestures,
  onSelectEvent,
  onSelectionChange,
  onSelectionComplete,
  onOpenEventDetail,
  onUpdateEvent,
  onOpenTask,
  onToggleTask,
}: EventTimelineProps) {
  const [dragState, setDragState] = useState<ActiveDragState | null>(null)
  const dragRef = useRef<ActiveDragState | null>(null)
  const holdTimerRef = useRef<number | null>(null)

  const emptySelRef = useRef<PendingEmptySelection | null>(null)
  const emptyHoldTimerRef = useRef<number | null>(null)
  const latestSelectionRef = useRef<CalendarProvisionalSelection | null>(null)

  const scrollUnlockRef = useRef<(() => void) | null>(null)
  const suppressClickRef = useRef(false)
  const gridColRef = useRef<HTMLDivElement | null>(null)

  const windowSpanMinutes = Math.max(60, windowEndMinutes - windowStartMinutes)
  const totalHeightPx = (windowSpanMinutes / 60) * hourHeight

  const setMode = useCallback(
    (mode: CalendarGestureMode) => {
      if (gestureModeRef) {
        gestureModeRef.current = mode
      }
    },
    [gestureModeRef],
  )

  const isPinching = useCallback(
    () => gestureModeRef?.current === 'pinching',
    [gestureModeRef],
  )

  const releaseScrollLock = useCallback(() => {
    if (scrollUnlockRef.current) {
      scrollUnlockRef.current()
      scrollUnlockRef.current = null
    }
  }, [])

  const lockScroll = useCallback(() => {
    if (!scrollUnlockRef.current) {
      scrollUnlockRef.current = acquireCalendarScrollLock()
    }
  }, [])

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
  }, [])

  const clearEmptyHoldTimer = useCallback(() => {
    if (emptyHoldTimerRef.current !== null) {
      window.clearTimeout(emptyHoldTimerRef.current)
      emptyHoldTimerRef.current = null
    }
  }, [])

  const cancelAllActiveGestures = useCallback(
    (preserveCompletedSelection = false) => {
      clearHoldTimer()
      clearEmptyHoldTimer()
      releaseScrollLock()

      if (dragRef.current) {
        dragRef.current = null
        setDragState(null)
      }

      if (emptySelRef.current) {
        const prev = emptySelRef.current
        emptySelRef.current = null
        try {
          if (prev.targetEl.hasPointerCapture(prev.pointerId)) {
            prev.targetEl.releasePointerCapture(prev.pointerId)
          }
        } catch {
          // Ignorar si el puntero ya se liberó
        }
        if (prev.activated && !preserveCompletedSelection) {
          latestSelectionRef.current = null
          onSelectionChange?.(null)
        }
      }

      if (gestureModeRef && gestureModeRef.current !== 'pinching') {
        gestureModeRef.current = 'idle'
      }
    },
    [clearHoldTimer, clearEmptyHoldTimer, releaseScrollLock, onSelectionChange, gestureModeRef],
  )

  useEffect(() => {
    registerCancelSubGestures?.(() => cancelAllActiveGestures(false))
    return () => {
      registerCancelSubGestures?.(null)
      cancelAllActiveGestures(false)
    }
  }, [registerCancelSubGestures, cancelAllActiveGestures])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        cancelAllActiveGestures(false)
        onSelectEvent?.(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [cancelAllActiveGestures, onSelectEvent])

  const hourLines = useMemo(() => {
    const firstFullHour = Math.ceil(windowStartMinutes / 60)
    const lastFullHour = Math.floor(windowEndMinutes / 60)
    const lines: Array<{ hour: number; minute: number; topPx: number }> = []

    for (let hour = firstFullHour; hour <= lastFullHour; hour += 1) {
      const minute = hour * 60
      if (minute < windowStartMinutes || minute >= windowEndMinutes) continue
      lines.push({
        hour,
        minute,
        topPx: ((minute - windowStartMinutes) / 60) * hourHeight,
      })
    }

    return lines
  }, [windowStartMinutes, windowEndMinutes, hourHeight])

  const halfHourLines = useMemo(() => {
    if (hourHeight < 44) return []
    const firstHalf = Math.floor(windowStartMinutes / 60) * 60 + 30
    const lines: Array<{ minute: number; topPx: number }> = []
    for (let minute = firstHalf; minute < windowEndMinutes; minute += 60) {
      if (minute <= windowStartMinutes) continue
      lines.push({
        minute,
        topPx: ((minute - windowStartMinutes) / 60) * hourHeight,
      })
    }
    return lines
  }, [windowStartMinutes, windowEndMinutes, hourHeight])

  const positionedEntries = useMemo(() => {
    const entries: TimelineEntry[] = []

    for (const event of events) {
      const dayDelta = diffDays(baseDate, event.date)
      if (dayDelta < -1 || dayDelta > 1) continue

      const isActiveDragged = dragState?.isDragging && dragState.event.id === event.id
      const eventStart = isActiveDragged ? dragState.previewStart : timeToMinutes(event.startTime)
      const eventEnd = isActiveDragged ? dragState.previewEnd : timeToMinutes(event.endTime)

      if (eventEnd <= eventStart) continue

      const realStartRel = dayDelta * 1440 + eventStart
      const realEndRel = dayDelta * 1440 + eventEnd

      if (realEndRel <= windowStartMinutes || realStartRel >= windowEndMinutes) continue

      entries.push({
        kind: 'event',
        id: event.id,
        event,
        realStartRel,
        realEndRel,
        visibleStartRel: Math.max(realStartRel, windowStartMinutes),
        visibleEndRel: Math.min(realEndRel, windowEndMinutes),
        clippedTop: realStartRel < windowStartMinutes,
        clippedBottom: realEndRel > windowEndMinutes,
      })
    }

    for (const task of timedTasks) {
      if (!task.dueDate || !task.dueTime) continue
      const dayDelta = diffDays(baseDate, task.dueDate)
      if (dayDelta < -1 || dayDelta > 1) continue

      const taskStart = timeToMinutes(task.dueTime)
      const taskEnd = Math.min(CALENDAR_MAX_DAY_MINUTES, taskStart + TASK_SLOT_DURATION_MINUTES)
      const realStartRel = dayDelta * 1440 + taskStart
      const realEndRel = dayDelta * 1440 + taskEnd

      if (realEndRel <= windowStartMinutes || realStartRel >= windowEndMinutes) continue

      entries.push({
        kind: 'task',
        id: `tl-task:${task.id}`,
        task,
        realStartRel,
        realEndRel,
        visibleStartRel: Math.max(realStartRel, windowStartMinutes),
        visibleEndRel: Math.min(realEndRel, windowEndMinutes),
        clippedTop: realStartRel < windowStartMinutes,
        clippedBottom: realEndRel > windowEndMinutes,
      })
    }

    return layoutWindowEntries(entries)
  }, [events, timedTasks, baseDate, windowStartMinutes, windowEndMinutes, dragState])

  const nowRelativeMinutes = diffDays(baseDate, now.dateKey) * 1440 + now.totalMinutes
  const isNowInsideWindow =
    showNowLine &&
    nowRelativeMinutes >= windowStartMinutes &&
    nowRelativeMinutes <= windowEndMinutes
  const nowTopPx = ((nowRelativeMinutes - windowStartMinutes) / 60) * hourHeight
  const nowTimeLabel = formatTime12h(minutesToTime(now.totalMinutes))

  const resolveDateAndMinuteAtClientY = (clientY: number): { dateKey: string; minuteInDay: number } => {
    const col = gridColRef.current
    if (!col) return { dateKey: baseDate, minuteInDay: 9 * 60 }
    const rect = col.getBoundingClientRect()
    const offsetY = clampNumber(clientY - rect.top, 0, totalHeightPx)
    const relativeMinutes = windowStartMinutes + (offsetY / hourHeight) * 60
    const dayOffset = Math.floor(relativeMinutes / 1440)
    const minuteInDay = ((Math.round(relativeMinutes) % 1440) + 1440) % 1440
    return {
      dateKey: dayOffset === 0 ? baseDate : addDays(baseDate, dayOffset),
      minuteInDay,
    }
  }

  // ============================================================================
  // FASE 2: Selección de nuevo evento por presión prolongada en espacio vacío
  // ============================================================================

  const handleGridPointerDown = (pointerEvent: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerEvent.pointerType === 'mouse' && pointerEvent.button !== 0) return
    if (!pointerEvent.isPrimary) return
    if (isPinching()) return

    const target = pointerEvent.target as HTMLElement
    if (target.closest('[data-event-block="true"]')) return

    // Limpiar cualquier selección previa de evento en toque sobre espacio vacío
    if (selectedEventId) {
      onSelectEvent?.(null)
    }

    // Si hay un compositor flotante abierto, no iniciar una nueva selección hasta cerrarlo
    if (provisionalSelection && !provisionalSelection.isActiveDrag) {
      return
    }

    if (!onSelectionChange || !onSelectionComplete) return

    clearEmptyHoldTimer()
    const { dateKey, minuteInDay } = resolveDateAndMinuteAtClientY(pointerEvent.clientY)
    const targetEl = pointerEvent.currentTarget

    emptySelRef.current = {
      pointerId: pointerEvent.pointerId,
      targetEl,
      dateKey,
      anchorMin: minuteInDay,
      startClientX: pointerEvent.clientX,
      startClientY: pointerEvent.clientY,
      activated: false,
      hasMoved: false,
    }

    const pointerId = pointerEvent.pointerId
    emptyHoldTimerRef.current = window.setTimeout(() => {
      const pending = emptySelRef.current
      if (!pending || pending.pointerId !== pointerId || isPinching()) return

      pending.activated = true
      setMode('event-selection')
      lockScroll()

      try {
        pending.targetEl.setPointerCapture(pointerId)
      } catch {
        // iOS Safari puede no soportar capture en algunos casos; el touchmove global mantiene el bloqueo
      }

      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(12)
      }

      const range = computeSelectionRange(pending.anchorMin, pending.anchorMin, false)
      const initialSelection: CalendarProvisionalSelection = {
        dateKey: pending.dateKey,
        startMin: range.startMin,
        endMin: range.endMin,
        anchorClientX: pending.startClientX,
        anchorClientY: pending.startClientY,
        isActiveDrag: true,
      }
      latestSelectionRef.current = initialSelection
      onSelectionChange(initialSelection)
    }, CALENDAR_LONG_PRESS_MS)
  }

  const handleGridPointerMove = (pointerEvent: ReactPointerEvent<HTMLDivElement>) => {
    const pending = emptySelRef.current
    if (!pending || pending.pointerId !== pointerEvent.pointerId) return

    if (isPinching()) {
      cancelAllActiveGestures(false)
      return
    }

    const dist = Math.hypot(
      pointerEvent.clientX - pending.startClientX,
      pointerEvent.clientY - pending.startClientY,
    )

    // Antes de activarse `event-selection`, un desplazamiento normal cancela el temporizador y permite scroll
    if (!pending.activated) {
      if (dist >= CALENDAR_MOVE_CANCEL_PX) {
        clearEmptyHoldTimer()
        emptySelRef.current = null
      }
      return
    }

    if (dist >= CALENDAR_DRAG_THRESHOLD_PX) {
      pending.hasMoved = true
    }

    const { minuteInDay } = resolveDateAndMinuteAtClientY(pointerEvent.clientY)
    const range = computeSelectionRange(pending.anchorMin, minuteInDay, pending.hasMoved)
    const prev = latestSelectionRef.current
    if (prev && prev.startMin === range.startMin && prev.endMin === range.endMin) {
      return
    }

    const updated: CalendarProvisionalSelection = {
      dateKey: pending.dateKey,
      startMin: range.startMin,
      endMin: range.endMin,
      anchorClientX: pointerEvent.clientX,
      anchorClientY: pointerEvent.clientY,
      isActiveDrag: true,
    }
    latestSelectionRef.current = updated
    onSelectionChange?.(updated)
  }

  const finishGridPointer = (
    pointerEvent: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const pending = emptySelRef.current
    if (!pending || pending.pointerId !== pointerEvent.pointerId) return

    clearEmptyHoldTimer()
    emptySelRef.current = null
    releaseScrollLock()

    try {
      if (pending.targetEl.hasPointerCapture(pointerEvent.pointerId)) {
        pending.targetEl.releasePointerCapture(pointerEvent.pointerId)
      }
    } catch {
      // Ignorar si ya fue liberado
    }

    if (gestureModeRef?.current === 'event-selection') {
      setMode('idle')
    }

    if (!pending.activated) {
      // Toque corto sobre espacio vacío: NO crea evento
      return
    }

    if (cancelled) {
      latestSelectionRef.current = null
      onSelectionChange?.(null)
      return
    }

    const finalized = latestSelectionRef.current
    if (finalized) {
      const committed: CalendarProvisionalSelection = {
        ...finalized,
        anchorClientX: pointerEvent.clientX || finalized.anchorClientX,
        anchorClientY: pointerEvent.clientY || finalized.anchorClientY,
        isActiveDrag: false,
      }
      latestSelectionRef.current = committed
      onSelectionChange?.(committed)
      onSelectionComplete?.(committed)
    }
  }

  // ============================================================================
  // FASE 3: Interacción con eventos existentes (Selección -> Mover / Redimensionar)
  // ============================================================================

  const computeNextTimes = (
    state: ActiveDragState,
    clientY: number,
  ): { nextStart: number; nextEnd: number } => {
    const rawDeltaMinutes = ((clientY - state.startClientY) / hourHeight) * 60
    const snappedDelta = snapToInterval(rawDeltaMinutes, CALENDAR_SNAP_MINUTES)
    const origDuration = state.origEnd - state.origStart

    if (state.mode === 'move') {
      const targetStart = snapToInterval(state.origStart + snappedDelta, CALENDAR_SNAP_MINUTES)
      const nextStart = clampNumber(targetStart, 0, CALENDAR_MAX_DAY_MINUTES - origDuration)
      const nextEnd = Math.min(CALENDAR_MAX_DAY_MINUTES, nextStart + origDuration)
      return { nextStart, nextEnd }
    }

    if (state.mode === 'resize-bottom') {
      const targetEnd = snapToInterval(state.origEnd + snappedDelta, CALENDAR_SNAP_MINUTES)
      const nextEnd = clampNumber(
        targetEnd,
        state.origStart + CALENDAR_MIN_DURATION_MINUTES,
        CALENDAR_MAX_DAY_MINUTES,
      )
      return { nextStart: state.origStart, nextEnd }
    }

    const targetStart = snapToInterval(state.origStart + snappedDelta, CALENDAR_SNAP_MINUTES)
    const nextStart = clampNumber(
      targetStart,
      0,
      state.origEnd - CALENDAR_MIN_DURATION_MINUTES,
    )
    return { nextStart, nextEnd: state.origEnd }
  }

  const startEventGesture = (
    pointerEvent: ReactPointerEvent<HTMLElement>,
    event: CalendarEventItem,
    mode: EventDragMode,
  ) => {
    if (pointerEvent.pointerType === 'mouse' && pointerEvent.button !== 0) return
    if (!pointerEvent.isPrimary || isPinching()) return
    pointerEvent.stopPropagation()

    const origStart = timeToMinutes(event.startTime)
    const origEnd = timeToMinutes(event.endTime)
    const isAlreadySelected = selectedEventId === event.id
    const isResize = mode === 'resize-top' || mode === 'resize-bottom'
    const isTouchUnselectedMove =
      pointerEvent.pointerType !== 'mouse' && mode === 'move' && !isAlreadySelected

    const initial: ActiveDragState = {
      event,
      mode,
      pointerId: pointerEvent.pointerId,
      pointerType: pointerEvent.pointerType,
      startClientX: pointerEvent.clientX,
      startClientY: pointerEvent.clientY,
      origStart,
      origEnd,
      previewStart: origStart,
      previewEnd: origEnd,
      isDragging: false,
      readyToDrag: !isTouchUnselectedMove,
    }

    clearHoldTimer()
    dragRef.current = initial
    setDragState(initial)

    const targetEl = pointerEvent.currentTarget
    if (!isTouchUnselectedMove) {
      if (isResize || (pointerEvent.pointerType !== 'mouse' && isAlreadySelected)) {
        lockScroll()
      }
      try {
        targetEl.setPointerCapture(pointerEvent.pointerId)
      } catch {
        // Ignorar si no soporta capture
      }
    } else {
      // En táctil sobre evento NO seleccionado: toque breve solo selecciona; mantener presionado activa arrastre
      const pointerId = pointerEvent.pointerId
      holdTimerRef.current = window.setTimeout(() => {
        const current = dragRef.current
        if (!current || current.pointerId !== pointerId || isPinching()) return
        onSelectEvent?.(event.id)
        setMode('event-drag')
        lockScroll()
        const activated: ActiveDragState = {
          ...current,
          readyToDrag: true,
          isDragging: true,
        }
        dragRef.current = activated
        setDragState(activated)
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(10)
        }
        try {
          targetEl.setPointerCapture(pointerId)
        } catch {
          // Ignorar si ya se liberó
        }
      }, UNSELECTED_TOUCH_HOLD_MS)
    }
  }

  const handleEventPointerMove = (pointerEvent: ReactPointerEvent<HTMLElement>) => {
    const current = dragRef.current
    if (!current || current.pointerId !== pointerEvent.pointerId) return

    if (isPinching()) {
      cancelAllActiveGestures(false)
      return
    }

    const movedPx = Math.hypot(
      pointerEvent.clientX - current.startClientX,
      pointerEvent.clientY - current.startClientY,
    )

    if (!current.readyToDrag) {
      if (movedPx >= CALENDAR_MOVE_CANCEL_PX) {
        clearHoldTimer()
        dragRef.current = null
        setDragState(null)
      }
      return
    }

    if (!current.isDragging && movedPx < CALENDAR_DRAG_THRESHOLD_PX) {
      return
    }

    if (!current.isDragging) {
      lockScroll()
      setMode(current.mode === 'move' ? 'event-drag' : 'event-resize')
      onSelectEvent?.(current.event.id)
    }

    const { nextStart, nextEnd } = computeNextTimes(current, pointerEvent.clientY)
    if (
      current.isDragging &&
      current.previewStart === nextStart &&
      current.previewEnd === nextEnd
    ) {
      return
    }

    const updated: ActiveDragState = {
      ...current,
      isDragging: true,
      previewStart: nextStart,
      previewEnd: nextEnd,
    }
    dragRef.current = updated
    setDragState(updated)
  }

  const finishEventGesture = (pointerEvent: ReactPointerEvent<HTMLElement>, cancelled = false) => {
    const current = dragRef.current
    if (!current || current.pointerId !== pointerEvent.pointerId) return

    clearHoldTimer()
    releaseScrollLock()
    dragRef.current = null
    setDragState(null)

    if (
      gestureModeRef &&
      (gestureModeRef.current === 'event-drag' || gestureModeRef.current === 'event-resize')
    ) {
      setMode('idle')
    }

    try {
      if (pointerEvent.currentTarget.hasPointerCapture(pointerEvent.pointerId)) {
        pointerEvent.currentTarget.releasePointerCapture(pointerEvent.pointerId)
      }
    } catch {
      // Ignorar liberación si ya no está capturado
    }

    if (cancelled) return

    if (current.isDragging) {
      suppressClickRef.current = true
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 90)

      if (
        current.previewStart !== current.origStart ||
        current.previewEnd !== current.origEnd
      ) {
        onUpdateEvent(current.event.id, {
          title: current.event.title,
          date: current.event.date,
          startTime: minutesToTime(current.previewStart),
          endTime: minutesToTime(current.previewEnd),
          calendarId: current.event.calendarId ?? DEFAULT_CALENDAR_ID,
          reminderMinutesBefore: current.event.reminderMinutesBefore ?? null,
          notes: current.event.notes,
        })
      }
    }
  }

  // Cálculo del bloque provisional visible en esta línea de tiempo (si corresponde a esta fecha)
  const provisionalBlockGeometry = useMemo(() => {
    if (!provisionalSelection) return null
    const dayDelta = diffDays(baseDate, provisionalSelection.dateKey)
    if (dayDelta < -1 || dayDelta > 1) return null

    const realStartRel = dayDelta * 1440 + provisionalSelection.startMin
    const realEndRel = dayDelta * 1440 + provisionalSelection.endMin
    if (realEndRel <= windowStartMinutes || realStartRel >= windowEndMinutes) return null

    const visStart = Math.max(realStartRel, windowStartMinutes)
    const visEnd = Math.min(realEndRel, windowEndMinutes)
    const topPx = ((visStart - windowStartMinutes) / 60) * hourHeight
    const heightPx = Math.max(22, ((visEnd - visStart) / 60) * hourHeight)

    return {
      topPx,
      heightPx,
      timeLabel: `${formatMinutes12h(provisionalSelection.startMin)} – ${formatMinutes12h(provisionalSelection.endMin)}`,
      durationLabel: formatSelectionDuration(
        provisionalSelection.startMin,
        provisionalSelection.endMin,
      ),
      isActiveDrag: provisionalSelection.isActiveDrag,
    }
  }, [provisionalSelection, baseDate, windowStartMinutes, windowEndMinutes, hourHeight])

  return (
    <div
      className={`cal-timeline${compact ? ' cal-timeline--compact' : ''}`}
      style={{ height: `${totalHeightPx}px` }}
    >
      <div className="cal-hours-col" aria-hidden="true">
        {hourLines.map((line) => (
          <div
            className="cal-hour-label cal-hour-label--abs"
            key={line.minute}
            style={{ top: `${line.topPx}px` }}
          >
            {formatHourLabel(line.hour)}
          </div>
        ))}
      </div>

      <div
        ref={gridColRef}
        className="cal-grid-col"
        role="region"
        aria-label="Línea de tiempo de eventos y tareas. Mantén presionado un espacio vacío para crear un evento."
        onPointerDown={handleGridPointerDown}
        onPointerMove={handleGridPointerMove}
        onPointerUp={(e) => finishGridPointer(e, false)}
        onPointerCancel={(e) => finishGridPointer(e, true)}
      >
        {hourLines.map((line) => (
          <div
            key={`h-${line.minute}`}
            className="cal-hour-line"
            style={{ top: `${line.topPx}px` }}
          />
        ))}

        {halfHourLines.map((line) => (
          <div
            key={`half-${line.minute}`}
            className="cal-half-line"
            style={{ top: `${line.topPx}px` }}
          />
        ))}

        {isNowInsideWindow && (
          <div
            className="cal-now-line"
            style={{ top: `${Math.max(2, nowTopPx)}px` }}
          >
            <span className="cal-now-badge">{nowTimeLabel}</span>
            <span className="cal-now-dot" />
          </div>
        )}

        <div className="cal-events-layer">
          {provisionalBlockGeometry && (
            <div
              className={`cal-provisional-block${provisionalBlockGeometry.isActiveDrag ? ' is-active-drag' : ''}`}
              style={{
                top: `${provisionalBlockGeometry.topPx}px`,
                height: `${provisionalBlockGeometry.heightPx}px`,
              }}
              aria-live="polite"
            >
              <div className="cal-provisional-pill">
                {provisionalBlockGeometry.timeLabel} · {provisionalBlockGeometry.durationLabel}
              </div>
              <span className="cal-provisional-title">Nuevo evento</span>
              {provisionalBlockGeometry.heightPx >= 36 && (
                <span className="cal-provisional-sub">
                  {provisionalBlockGeometry.timeLabel} ({provisionalBlockGeometry.durationLabel})
                </span>
              )}
            </div>
          )}

          {positionedEntries.map((entry) => {
            const topPx = ((entry.visibleStartRel - windowStartMinutes) / 60) * hourHeight
            const rawHeightPx = ((entry.visibleEndRel - entry.visibleStartRel) / 60) * hourHeight
            const minBlockPx = hourHeight < 46 ? 22 : 30
            const maxAllowedHeight = Math.max(minBlockPx, totalHeightPx - topPx)
            const heightPx = Math.min(Math.max(rawHeightPx - 2, minBlockPx), maxAllowedHeight)
            const isCompactBlock = heightPx < 46
            const widthPct = 100 / entry.totalColumns
            const leftPct = (entry.column / entry.totalColumns) * 100

            if (entry.kind === 'task') {
              const { task } = entry
              const taskColor =
                calendarColorMap[task.calendarId ?? 'cal_tasks'] ??
                calendarColorMap[DEFAULT_CALENDAR_ID] ??
                '#EAB308'
              const isRecurring = Boolean(task.effectiveRecurrenceRule || task.recurrenceRule)

              return (
                <div
                  key={entry.id}
                  data-event-block="true"
                  className={[
                    'cal-event-block',
                    'cal-task-block',
                    isCompactBlock ? 'cal-event-block--compact' : '',
                    task.completed ? 'cal-task-block--done' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={
                    {
                      top: `${topPx}px`,
                      height: `${heightPx}px`,
                      left: `calc(${leftPct}% + 2px)`,
                      width: `calc(${widthPct}% - 4px)`,
                      '--event-color': taskColor,
                    } as CSSProperties
                  }
                  onClick={(e) => {
                    e.stopPropagation()
                    onOpenTask?.(task)
                  }}
                >
                  <div className="cal-task-block-row">
                    <button
                      type="button"
                      className={`cal-task-check${task.completed ? ' done' : ''}`}
                      aria-pressed={task.completed}
                      aria-label={`Marcar tarea: ${task.title}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onToggleTask?.(task)
                      }}
                    >
                      {task.completed ? '✓' : ''}
                    </button>
                    <span className={`cal-event-title${task.completed ? ' done' : ''}`}>
                      {task.title}
                    </span>
                  </div>
                  {!isCompactBlock && (
                    <span className="cal-event-time">
                      ◷ {formatTime12h(task.dueTime!)}
                      {isRecurring ? ' · ↻' : ''}
                    </span>
                  )}
                </div>
              )
            }

            const { event, clippedTop, clippedBottom } = entry
            const isSelected = selectedEventId === event.id
            const isDraggingThis = Boolean(
              dragState?.isDragging && dragState.event.id === event.id,
            )
            const displayStart = isDraggingThis
              ? formatMinutes12h(dragState!.previewStart)
              : formatTime12h(event.startTime)
            const displayEnd = isDraggingThis
              ? formatMinutes12h(dragState!.previewEnd)
              : formatTime12h(event.endTime)
            const showNotes = Boolean(event.notes) && heightPx >= 68
            const eventColor =
              calendarColorMap[event.calendarId ?? DEFAULT_CALENDAR_ID] ?? '#7D987C'

            return (
              <div
                key={event.id}
                data-event-block="true"
                data-event-id={event.id}
                role="button"
                tabIndex={0}
                aria-selected={isSelected}
                aria-label={`${event.title}, ${displayStart} a ${displayEnd}. Toca para seleccionar o arrastra para mover.`}
                className={[
                  'cal-event-block',
                  isCompactBlock ? 'cal-event-block--compact' : '',
                  clippedTop ? 'cal-event-block--clipped-top' : '',
                  clippedBottom ? 'cal-event-block--clipped-bottom' : '',
                  isSelected ? 'cal-event-block--selected' : '',
                  isDraggingThis ? 'cal-event-block--dragging' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={
                  {
                    top: `${topPx}px`,
                    height: `${heightPx}px`,
                    left: `calc(${leftPct}% + 2px)`,
                    width: `calc(${widthPct}% - 4px)`,
                    '--event-color': eventColor,
                  } as CSSProperties
                }
                onPointerDown={(e) => startEventGesture(e, event, 'move')}
                onPointerMove={handleEventPointerMove}
                onPointerUp={(e) => finishEventGesture(e, false)}
                onPointerCancel={(e) => finishEventGesture(e, true)}
                onClick={(e) => {
                  e.stopPropagation()
                  if (suppressClickRef.current) return
                  if (onSelectEvent) {
                    onSelectEvent(event.id)
                  } else {
                    onOpenEventDetail(event)
                  }
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  onOpenEventDetail(event)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    if (isSelected) {
                      onOpenEventDetail(event)
                    } else if (onSelectEvent) {
                      onSelectEvent(event.id)
                    } else {
                      onOpenEventDetail(event)
                    }
                  }
                }}
              >
                {!clippedTop && (
                  <div
                    className="cal-resize-handle cal-resize-handle--top"
                    aria-label={`Ajustar hora de inicio de ${event.title}`}
                    onPointerDown={(e) => startEventGesture(e, event, 'resize-top')}
                    onPointerMove={handleEventPointerMove}
                    onPointerUp={(e) => finishEventGesture(e, false)}
                    onPointerCancel={(e) => finishEventGesture(e, true)}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="cal-resize-grip" aria-hidden="true" />
                  </div>
                )}

                {isDraggingThis && (
                  <div className="cal-drag-pill" aria-live="polite">
                    {displayStart} – {displayEnd}
                  </div>
                )}

                <span className="cal-event-title">{event.title}</span>
                {heightPx >= 36 && (
                  <span className="cal-event-time">
                    ◷ {displayStart} – {displayEnd}
                  </span>
                )}
                {showNotes && <span className="cal-event-notes">{event.notes}</span>}

                {!clippedBottom && (
                  <div
                    className="cal-resize-handle cal-resize-handle--bottom"
                    aria-label={`Ajustar hora de finalización de ${event.title}`}
                    onPointerDown={(e) => startEventGesture(e, event, 'resize-bottom')}
                    onPointerMove={handleEventPointerMove}
                    onPointerUp={(e) => finishEventGesture(e, false)}
                    onPointerCancel={(e) => finishEventGesture(e, true)}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="cal-resize-grip" aria-hidden="true" />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
