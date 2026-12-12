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
  CALENDAR_EVENT_HOLD_MS,
  CALENDAR_LONG_PRESS_MS,
  CALENDAR_MAX_DAY_MINUTES,
  CALENDAR_MOVE_CANCEL_PX,
  CALENDAR_RESIZE_THRESHOLD_PX,
  clampNumber,
  computeEventDragRange,
  computeSelectionRange,
  formatSelectionDuration,
} from '../../utils/calendarGestures'
import type {
  CalendarGestureMode,
  CalendarProvisionalSelection,
} from '../../utils/calendarGestures'
import type { BogotaNow, WeekDayInfo } from '../../utils/dateTime'
import {
  formatHourLabel,
  formatMinutes12h,
  formatTime12h,
  minutesToTime,
  timeToMinutes,
} from '../../utils/dateTime'

type EventDragMode = 'move' | 'resize-top' | 'resize-bottom'

interface ActiveMultiDragState {
  event: CalendarEventItem
  mode: EventDragMode
  pointerId: number
  pointerType: string
  targetEl: HTMLElement
  startClientX: number
  startClientY: number
  origDate: string
  origStart: number
  origEnd: number
  previewDate: string
  previewStart: number
  previewEnd: number
  isDragging: boolean
  readyToDrag: boolean
  movedBeforeActivation: boolean
}

interface PendingMultiSelection {
  pointerId: number
  targetEl: HTMLElement
  dateKey: string
  anchorMin: number
  startClientX: number
  startClientY: number
  activated: boolean
  hasMoved: boolean
}

interface MultiDayTimelineProps {
  days: WeekDayInfo[]
  events: CalendarEventItem[]
  tasks: TaskDisplayItem[]
  calendarColorMap: Record<string, string>
  hourHeight: number
  now: BogotaNow
  selectedDate: string
  selectedEventId: string | null
  provisionalSelection: CalendarProvisionalSelection | null
  gestureModeRef: MutableRefObject<CalendarGestureMode>
  registerCancelSubGestures: (cancelFn: (() => void) | null) => void
  onSelectDate: (dateKey: string) => void
  onSelectEvent: (eventId: string | null) => void
  onSelectionChange: (selection: CalendarProvisionalSelection | null) => void
  onSelectionComplete: (selection: CalendarProvisionalSelection) => void
  onOpenEventDetail: (event: CalendarEventItem) => void
  onUpdateEvent: (id: string, input: CalendarEventInput) => void
  onOpenTask: (task: TaskDisplayItem) => void
  onToggleTask: (task: TaskDisplayItem) => void
}

interface DayGridEntry {
  kind: 'event' | 'task'
  id: string
  startMin: number
  endMin: number
  title: string
  color: string
  completed?: boolean
  timeLabel: string
  durationLabel?: string
  dragMode?: EventDragMode
  event?: CalendarEventItem
  task?: TaskDisplayItem
}

function layoutColumns(
  items: DayGridEntry[],
): Array<DayGridEntry & { col: number; totalCols: number }> {
  const sorted = [...items].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin)
  const clusters: DayGridEntry[][] = []

  for (const item of sorted) {
    const cluster = clusters[clusters.length - 1]
    if (!cluster) {
      clusters.push([item])
      continue
    }
    const maxEnd = Math.max(...cluster.map((entry) => entry.endMin))
    if (item.startMin < maxEnd) {
      cluster.push(item)
    } else {
      clusters.push([item])
    }
  }

  const out: Array<DayGridEntry & { col: number; totalCols: number }> = []
  for (const cluster of clusters) {
    const colEnds: number[] = []
    const assigned = cluster.map((item) => {
      let col = colEnds.findIndex((end) => end <= item.startMin)
      if (col === -1) {
        col = colEnds.length
        colEnds.push(item.endMin)
      } else {
        colEnds[col] = item.endMin
      }
      return { ...item, col }
    })
    for (const item of assigned) {
      out.push({ ...item, totalCols: colEnds.length })
    }
  }

  return out
}

export function MultiDayTimeline({
  days,
  events,
  tasks,
  calendarColorMap,
  hourHeight,
  now,
  selectedDate,
  selectedEventId,
  provisionalSelection,
  gestureModeRef,
  registerCancelSubGestures,
  onSelectDate,
  onSelectEvent,
  onSelectionChange,
  onSelectionComplete,
  onOpenEventDetail,
  onUpdateEvent,
  onOpenTask,
  onToggleTask,
}: MultiDayTimelineProps) {
  const [dragState, setDragState] = useState<ActiveMultiDragState | null>(null)
  const dragRef = useRef<ActiveMultiDragState | null>(null)
  const holdTimerRef = useRef<number | null>(null)

  const emptySelRef = useRef<PendingMultiSelection | null>(null)
  const emptyHoldTimerRef = useRef<number | null>(null)
  const latestSelectionRef = useRef<CalendarProvisionalSelection | null>(null)

  const scrollUnlockRef = useRef<(() => void) | null>(null)
  const suppressClickUntilRef = useRef(0)
  const bodyRef = useRef<HTMLDivElement | null>(null)

  const totalHeightPx = 24 * hourHeight
  const hours = useMemo(() => Array.from({ length: 24 }, (_, h) => h), [])

  const setMode = useCallback(
    (mode: CalendarGestureMode) => {
      gestureModeRef.current = mode
    },
    [gestureModeRef],
  )

  const isPinching = useCallback(
    () => gestureModeRef.current === 'pinching',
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
        const prevDrag = dragRef.current
        dragRef.current = null
        try {
          if (prevDrag.targetEl.hasPointerCapture(prevDrag.pointerId)) {
            prevDrag.targetEl.releasePointerCapture(prevDrag.pointerId)
          }
        } catch {
          // Ignorar si ya fue liberado
        }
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
          // Ignorar si ya fue liberado
        }
        if (prev.activated && !preserveCompletedSelection) {
          latestSelectionRef.current = null
          onSelectionChange(null)
        }
      }

      if (gestureModeRef.current !== 'pinching') {
        gestureModeRef.current = 'idle'
      }
    },
    [clearHoldTimer, clearEmptyHoldTimer, releaseScrollLock, onSelectionChange, gestureModeRef],
  )

  useEffect(() => {
    registerCancelSubGestures(() => cancelAllActiveGestures(false))
    return () => {
      registerCancelSubGestures(null)
      cancelAllActiveGestures(false)
    }
  }, [registerCancelSubGestures, cancelAllActiveGestures])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        cancelAllActiveGestures(false)
        onSelectEvent(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [cancelAllActiveGestures, onSelectEvent])

  const allDayByDate = useMemo(() => {
    const map = new Map<string, TaskDisplayItem[]>()
    for (const task of tasks) {
      if (!task.dueDate || task.dueTime) continue
      const list = map.get(task.dueDate) ?? []
      list.push(task)
      map.set(task.dueDate, list)
    }
    return map
  }, [tasks])

  const hasAnyAllDay = useMemo(
    () => days.some((d) => (allDayByDate.get(d.dateKey)?.length ?? 0) > 0),
    [days, allDayByDate],
  )

  const timedByDate = useMemo(() => {
    const map = new Map<string, Array<DayGridEntry & { col: number; totalCols: number }>>()
    for (const day of days) {
      const entries: DayGridEntry[] = []

      for (const evt of events) {
        const isDragged = Boolean(dragState?.isDragging && dragState.event.id === evt.id)
        const effectiveDate = isDragged ? dragState!.previewDate : evt.date
        if (effectiveDate !== day.dateKey) continue

        const startMin = isDragged ? dragState!.previewStart : timeToMinutes(evt.startTime)
        const endMin = isDragged ? dragState!.previewEnd : timeToMinutes(evt.endTime)
        if (endMin <= startMin) continue

        entries.push({
          kind: 'event',
          id: evt.id,
          startMin,
          endMin,
          title: evt.title,
          color: calendarColorMap[evt.calendarId ?? DEFAULT_CALENDAR_ID] ?? '#7D987C',
          timeLabel: `${formatMinutes12h(startMin)} – ${formatMinutes12h(endMin)}`,
          durationLabel: formatSelectionDuration(startMin, endMin),
          dragMode: isDragged ? dragState!.mode : undefined,
          event: evt,
        })
      }

      for (const task of tasks) {
        if (task.dueDate !== day.dateKey || !task.dueTime) continue
        const startMin = timeToMinutes(task.dueTime)
        const endMin = Math.min(CALENDAR_MAX_DAY_MINUTES, startMin + 30)
        entries.push({
          kind: 'task',
          id: `mt:${task.id}`,
          startMin,
          endMin,
          title: task.title,
          color:
            calendarColorMap[task.calendarId ?? 'cal_tasks'] ??
            calendarColorMap[DEFAULT_CALENDAR_ID] ??
            '#EAB308',
          completed: task.completed,
          timeLabel: formatTime12h(task.dueTime),
          task,
        })
      }

      map.set(day.dateKey, layoutColumns(entries))
    }
    return map
  }, [days, events, tasks, calendarColorMap, dragState])

  const resolveDateAtClientX = (clientX: number, fallbackDate: string): string => {
    const container = bodyRef.current
    if (!container) return fallbackDate
    const cols = container.querySelectorAll<HTMLElement>('[data-day-col-date]')
    for (const col of cols) {
      const rect = col.getBoundingClientRect()
      if (clientX >= rect.left && clientX <= rect.right) {
        return col.dataset.dayColDate ?? fallbackDate
      }
    }
    return fallbackDate
  }

  const resolveMinuteAtClientY = (clientY: number): number => {
    const container = bodyRef.current
    if (!container) return 9 * 60
    const rect = container.getBoundingClientRect()
    const offsetY = clampNumber(clientY - rect.top, 0, totalHeightPx)
    return clampNumber(Math.round((offsetY / hourHeight) * 60), 0, CALENDAR_MAX_DAY_MINUTES)
  }

  // ============================================================================
  // ESPACIO VACÍO: Toque corto deselecciona (NO crea); Presión prolongada -> event-selection
  // ============================================================================

  const handleColPointerDown = (
    pointerEvent: ReactPointerEvent<HTMLDivElement>,
    dateKey: string,
  ) => {
    if (pointerEvent.pointerType === 'mouse' && pointerEvent.button !== 0) return
    if (!pointerEvent.isPrimary || isPinching()) return

    const target = pointerEvent.target as HTMLElement
    if (target.closest('[data-event-block="true"]') || target.closest('[data-resize-handle="true"]')) {
      return
    }

    if (selectedEventId) {
      onSelectEvent(null)
    }

    if (provisionalSelection && !provisionalSelection.isActiveDrag) {
      return
    }

    clearEmptyHoldTimer()
    const anchorMin = resolveMinuteAtClientY(pointerEvent.clientY)
    const targetEl = pointerEvent.currentTarget

    emptySelRef.current = {
      pointerId: pointerEvent.pointerId,
      targetEl,
      dateKey,
      anchorMin,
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
        // El listener touchmove global mantiene bloqueado el scroll en iOS Safari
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

  const handleColPointerMove = (pointerEvent: ReactPointerEvent<HTMLDivElement>) => {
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

    const minuteInDay = resolveMinuteAtClientY(pointerEvent.clientY)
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
    onSelectionChange(updated)
  }

  const finishColPointer = (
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

    if (gestureModeRef.current === 'event-selection') {
      setMode('idle')
    }

    if (!pending.activated) {
      return
    }

    if (cancelled) {
      latestSelectionRef.current = null
      onSelectionChange(null)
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
      onSelectionChange(committed)
      onSelectionComplete(committed)
    }
  }

  // ============================================================================
  // EVENTO EXISTENTE:
  // - Toque/clic corto -> selecciona exactamente este evento por su ID estable
  // - Presión prolongada en táctil (360 ms) o arrastre con ratón -> event-drag (vertical + entre días)
  // - Arrastre en tiradores superior/inferior (solo si seleccionado) -> event-resize
  // ============================================================================

  const startEventGesture = (
    pointerEvent: ReactPointerEvent<HTMLElement>,
    event: CalendarEventItem,
    mode: EventDragMode,
  ) => {
    if (pointerEvent.pointerType === 'mouse' && pointerEvent.button !== 0) return
    if (!pointerEvent.isPrimary || isPinching()) return
    pointerEvent.stopPropagation()

    clearEmptyHoldTimer()
    emptySelRef.current = null

    const origStart = timeToMinutes(event.startTime)
    const origEnd = timeToMinutes(event.endTime)
    const isResize = mode === 'resize-top' || mode === 'resize-bottom'
    const isTouchBody = pointerEvent.pointerType !== 'mouse' && mode === 'move'
    const targetEl = pointerEvent.currentTarget

    const initial: ActiveMultiDragState = {
      event,
      mode,
      pointerId: pointerEvent.pointerId,
      pointerType: pointerEvent.pointerType,
      targetEl,
      startClientX: pointerEvent.clientX,
      startClientY: pointerEvent.clientY,
      origDate: event.date,
      origStart,
      origEnd,
      previewDate: event.date,
      previewStart: origStart,
      previewEnd: origEnd,
      isDragging: false,
      readyToDrag: !isTouchBody,
      movedBeforeActivation: false,
    }

    clearHoldTimer()
    dragRef.current = initial

    if (isResize) {
      setMode('event-resize')
      lockScroll()
      setDragState({ ...initial, isDragging: true })
      try {
        targetEl.setPointerCapture(pointerEvent.pointerId)
      } catch {
        // Ignorar si no soporta capture
      }
      return
    }

    if (isTouchBody) {
      const pointerId = pointerEvent.pointerId
      holdTimerRef.current = window.setTimeout(() => {
        const current = dragRef.current
        if (!current || current.pointerId !== pointerId || isPinching()) return
        onSelectEvent(event.id)
        setMode('event-drag')
        lockScroll()
        const activated: ActiveMultiDragState = {
          ...current,
          readyToDrag: true,
          isDragging: true,
        }
        dragRef.current = activated
        setDragState(activated)
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(12)
        }
        try {
          targetEl.setPointerCapture(pointerId)
        } catch {
          // Ignorar si ya se liberó
        }
      }, CALENDAR_EVENT_HOLD_MS)
    }
  }

  const handleEventPointerMove = (pointerEvent: ReactPointerEvent<HTMLElement>) => {
    const current = dragRef.current
    if (!current || current.pointerId !== pointerEvent.pointerId) return

    if (isPinching()) {
      cancelAllActiveGestures(false)
      return
    }

    const dist = Math.hypot(
      pointerEvent.clientX - current.startClientX,
      pointerEvent.clientY - current.startClientY,
    )

    if (!current.readyToDrag) {
      if (dist >= CALENDAR_MOVE_CANCEL_PX) {
        current.movedBeforeActivation = true
        clearHoldTimer()
        dragRef.current = null
      }
      return
    }

    const isResize = current.mode === 'resize-top' || current.mode === 'resize-bottom'
    const threshold = isResize ? CALENDAR_RESIZE_THRESHOLD_PX : CALENDAR_DRAG_THRESHOLD_PX

    if (!current.isDragging && dist < threshold) {
      return
    }

    if (!current.isDragging) {
      lockScroll()
      setMode(isResize ? 'event-resize' : 'event-drag')
      onSelectEvent(current.event.id)
      try {
        current.targetEl.setPointerCapture(current.pointerId)
      } catch {
        // Ignorar si ya está capturado
      }
    }

    if (isResize && Math.abs(pointerEvent.clientY - current.startClientY) < threshold) {
      return
    }

    const { nextStart, nextEnd } = computeEventDragRange(
      current.mode,
      current.origStart,
      current.origEnd,
      pointerEvent.clientY - current.startClientY,
      hourHeight,
    )
    const nextDate =
      current.mode === 'move'
        ? resolveDateAtClientX(pointerEvent.clientX, current.origDate)
        : current.origDate

    if (
      current.isDragging &&
      current.previewDate === nextDate &&
      current.previewStart === nextStart &&
      current.previewEnd === nextEnd
    ) {
      return
    }

    const updated: ActiveMultiDragState = {
      ...current,
      isDragging: true,
      previewDate: nextDate,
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

    if (gestureModeRef.current === 'event-drag' || gestureModeRef.current === 'event-resize') {
      setMode('idle')
    }

    try {
      if (current.targetEl.hasPointerCapture(pointerEvent.pointerId)) {
        current.targetEl.releasePointerCapture(pointerEvent.pointerId)
      }
    } catch {
      // Ignorar si ya no está capturado
    }

    if (cancelled) return

    const isResize = current.mode === 'resize-top' || current.mode === 'resize-bottom'

    if (!isResize && !current.isDragging && !current.movedBeforeActivation) {
      suppressClickUntilRef.current = Date.now() + 260
      onSelectEvent(current.event.id)
      return
    }

    if (current.isDragging || isResize) {
      suppressClickUntilRef.current = Date.now() + 260

      if (
        current.previewDate !== current.origDate ||
        current.previewStart !== current.origStart ||
        current.previewEnd !== current.origEnd
      ) {
        onUpdateEvent(current.event.id, {
          title: current.event.title,
          date: current.previewDate,
          startTime: minutesToTime(current.previewStart),
          endTime: minutesToTime(current.previewEnd),
          calendarId: current.event.calendarId ?? DEFAULT_CALENDAR_ID,
          reminderMinutesBefore: current.event.reminderMinutesBefore ?? null,
          notes: current.event.notes,
        })
      }
    }
  }

  const nowTopPx = (now.totalMinutes / 60) * hourHeight
  const isWeekView = days.length >= 7

  return (
    <div className={`cal-multiday-wrap${isWeekView ? ' cal-multiday-wrap--week' : ''}`}>
      <div
        className="cal-multiday-inner"
        style={
          {
            '--cal-cols': days.length,
          } as CSSProperties
        }
      >
        <div className="cal-multiday-head">
          <div className="cal-multiday-corner" aria-hidden="true" />
          {days.map((day) => {
            const isToday = day.dateKey === now.dateKey
            const isSelected = day.dateKey === selectedDate
            return (
              <button
                key={day.dateKey}
                type="button"
                className={`cal-multiday-dayhead${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
                onClick={() => onSelectDate(day.dateKey)}
              >
                <span className="cal-multiday-dow">
                  {isWeekView ? day.shortLetter : day.shortName}
                </span>
                <span className="cal-multiday-num">{day.dayNumber}</span>
              </button>
            )
          })}
        </div>

        {hasAnyAllDay && (
          <div className="cal-multiday-allday">
            <div className="cal-multiday-allday-label">Todo el día</div>
            {days.map((day) => {
              const dayTasks = allDayByDate.get(day.dateKey) ?? []
              return (
                <div key={day.dateKey} className="cal-multiday-allday-cell">
                  {dayTasks.map((task) => {
                    const color =
                      calendarColorMap[task.calendarId ?? 'cal_tasks'] ??
                      calendarColorMap[DEFAULT_CALENDAR_ID] ??
                      '#EAB308'
                    return (
                      <div
                        key={task.id}
                        className={`cal-allday-chip${task.completed ? ' is-done' : ''}`}
                        style={{ '--event-color': color } as CSSProperties}
                        onClick={() => onOpenTask(task)}
                      >
                        <button
                          type="button"
                          className={`cal-task-check${task.completed ? ' done' : ''}`}
                          aria-label={`Marcar tarea: ${task.title}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            onToggleTask(task)
                          }}
                        >
                          {task.completed ? '✓' : ''}
                        </button>
                        <span className={task.completed ? 'done' : undefined}>{task.title}</span>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        )}

        <div
          className="cal-multiday-body"
          data-cal-hour-grid="true"
          ref={bodyRef}
          style={{ height: `${totalHeightPx}px` }}
        >
          <div className="cal-hours-col" aria-hidden="true">
            {hours.map((hour) => (
              <div
                key={hour}
                className="cal-hour-label cal-hour-label--abs"
                style={{ top: `${hour * hourHeight}px` }}
              >
                {formatHourLabel(hour)}
              </div>
            ))}
          </div>

          {days.map((day) => {
            const isToday = day.dateKey === now.dateKey
            const dayEntries = timedByDate.get(day.dateKey) ?? []
            const colProvisional =
              provisionalSelection && provisionalSelection.dateKey === day.dateKey
                ? provisionalSelection
                : null

            return (
              <div
                key={day.dateKey}
                data-day-col-date={day.dateKey}
                className={`cal-multiday-col${isToday ? ' is-today' : ''}`}
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => handleColPointerDown(e, day.dateKey)}
                onPointerMove={handleColPointerMove}
                onPointerUp={(e) => finishColPointer(e, false)}
                onPointerCancel={(e) => finishColPointer(e, true)}
              >
                {hours.map((hour) => (
                  <div
                    key={hour}
                    className="cal-hour-line"
                    style={{ top: `${hour * hourHeight}px` }}
                  />
                ))}

                {isToday && (
                  <div className="cal-now-line" style={{ top: `${Math.max(2, nowTopPx)}px` }}>
                    <span className="cal-now-dot" />
                  </div>
                )}

                {colProvisional && (
                  <div
                    className={`cal-provisional-block cal-provisional-block--multi${colProvisional.isActiveDrag ? ' is-active-drag' : ''}`}
                    style={{
                      top: `${(colProvisional.startMin / 60) * hourHeight}px`,
                      height: `${Math.max(20, ((colProvisional.endMin - colProvisional.startMin) / 60) * hourHeight)}px`,
                    }}
                    aria-live="polite"
                  >
                    <div className="cal-provisional-pill">
                      {formatMinutes12h(colProvisional.startMin)} –{' '}
                      {formatMinutes12h(colProvisional.endMin)} ·{' '}
                      {formatSelectionDuration(colProvisional.startMin, colProvisional.endMin)}
                    </div>
                    <span className="cal-provisional-title">Nuevo</span>
                  </div>
                )}

                {dayEntries.map((entry) => {
                  const topPx = (entry.startMin / 60) * hourHeight
                  const rawHeightPx = ((entry.endMin - entry.startMin) / 60) * hourHeight
                  const minPx = hourHeight < 46 ? 20 : 26
                  const heightPx = Math.min(
                    Math.max(rawHeightPx - 2, minPx),
                    Math.max(minPx, totalHeightPx - topPx),
                  )
                  const widthPct = 100 / entry.totalCols
                  const leftPct = (entry.col / entry.totalCols) * 100
                  const isCompactBlock = heightPx < 42

                  if (entry.kind === 'task' && entry.task) {
                    const task = entry.task
                    return (
                      <div
                        key={entry.id}
                        data-event-block="true"
                        className={[
                          'cal-event-block',
                          'cal-event-block--multi',
                          'cal-task-block',
                          entry.completed ? 'cal-task-block--done' : '',
                          isCompactBlock ? 'cal-event-block--compact' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        style={
                          {
                            top: `${topPx}px`,
                            height: `${heightPx}px`,
                            left: `calc(${leftPct}% + 2px)`,
                            width: `calc(${widthPct}% - 4px)`,
                            '--event-color': entry.color,
                          } as CSSProperties
                        }
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpenTask(task)
                        }}
                      >
                        <div className="cal-event-body">
                          <div className="cal-task-block-row">
                            <button
                              type="button"
                              className={`cal-task-check${entry.completed ? ' done' : ''}`}
                              aria-label={`Marcar tarea: ${entry.title}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                onToggleTask(task)
                              }}
                            >
                              {entry.completed ? '✓' : ''}
                            </button>
                            <span className={`cal-event-title${entry.completed ? ' done' : ''}`}>
                              {entry.title}
                            </span>
                          </div>
                          {!isCompactBlock && (
                            <span className="cal-event-time">{entry.timeLabel}</span>
                          )}
                        </div>
                      </div>
                    )
                  }

                  const evt = entry.event!
                  const isSelected = selectedEventId === evt.id
                  const isDraggingBodyThis = entry.dragMode === 'move'
                  const isResizingThis =
                    entry.dragMode === 'resize-top' || entry.dragMode === 'resize-bottom'

                  return (
                    <div
                      key={evt.id}
                      data-event-block="true"
                      data-event-id={evt.id}
                      role="button"
                      tabIndex={0}
                      aria-selected={isSelected}
                      aria-label={`${evt.title}, ${entry.timeLabel}. Toca para seleccionar o mantén presionado para mover.`}
                      className={[
                        'cal-event-block',
                        'cal-event-block--multi',
                        isCompactBlock ? 'cal-event-block--compact' : '',
                        isSelected ? 'cal-event-block--selected' : '',
                        isDraggingBodyThis ? 'cal-event-block--dragging' : '',
                        isResizingThis ? 'cal-event-block--resizing' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      style={
                        {
                          top: `${topPx}px`,
                          height: `${heightPx}px`,
                          left: `calc(${leftPct}% + 2px)`,
                          width: `calc(${widthPct}% - 4px)`,
                          '--event-color': entry.color,
                        } as CSSProperties
                      }
                      onContextMenu={(e) => e.preventDefault()}
                      onPointerDown={(e) => startEventGesture(e, evt, 'move')}
                      onPointerMove={handleEventPointerMove}
                      onPointerUp={(e) => finishEventGesture(e, false)}
                      onPointerCancel={(e) => finishEventGesture(e, true)}
                      onClick={(e) => {
                        e.stopPropagation()
                        if (Date.now() < suppressClickUntilRef.current) return
                        onSelectEvent(evt.id)
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation()
                        onOpenEventDetail(evt)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          if (isSelected) {
                            onOpenEventDetail(evt)
                          } else {
                            onSelectEvent(evt.id)
                          }
                        }
                      }}
                    >
                      {isSelected && !isDraggingBodyThis && (
                        <div
                          data-resize-handle="true"
                          className={`cal-resize-handle cal-resize-handle--top${
                            entry.dragMode === 'resize-top' ? ' is-active' : ''
                          }`}
                          aria-label={`Ajustar inicio de ${evt.title}`}
                          onContextMenu={(e) => e.preventDefault()}
                          onPointerDown={(e) => startEventGesture(e, evt, 'resize-top')}
                          onPointerMove={handleEventPointerMove}
                          onPointerUp={(e) => finishEventGesture(e, false)}
                          onPointerCancel={(e) => finishEventGesture(e, true)}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="cal-resize-knob" aria-hidden="true" />
                        </div>
                      )}

                      {(isDraggingBodyThis || isResizingThis) && (
                        <div className="cal-drag-pill" aria-live="polite">
                          {entry.timeLabel} · {entry.durationLabel}
                        </div>
                      )}

                      <div className="cal-event-body">
                        <span className="cal-event-title">{evt.title}</span>
                        {!isCompactBlock && (
                          <span className="cal-event-time">{entry.timeLabel}</span>
                        )}
                      </div>

                      {isSelected && !isDraggingBodyThis && (
                        <div
                          data-resize-handle="true"
                          className={`cal-resize-handle cal-resize-handle--bottom${
                            entry.dragMode === 'resize-bottom' ? ' is-active' : ''
                          }`}
                          aria-label={`Ajustar fin de ${evt.title}`}
                          onContextMenu={(e) => e.preventDefault()}
                          onPointerDown={(e) => startEventGesture(e, evt, 'resize-bottom')}
                          onPointerMove={handleEventPointerMove}
                          onPointerUp={(e) => finishEventGesture(e, false)}
                          onPointerCancel={(e) => finishEventGesture(e, true)}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="cal-resize-knob" aria-hidden="true" />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
