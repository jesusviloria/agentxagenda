import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import { DEFAULT_CALENDAR_ID } from '../../data/calendars'
import type {
  CalendarEventInput,
  CalendarEventItem,
  TaskDisplayItem,
} from '../../types/agenda'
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

type InteractionMode = 'move' | 'resize-top' | 'resize-bottom'

interface ActiveDragState {
  event: CalendarEventItem
  mode: InteractionMode
  pointerId: number
  pointerType: string
  startClientY: number
  origStart: number
  origEnd: number
  previewStart: number
  previewEnd: number
  isDragging: boolean
  readyToDrag: boolean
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
  onCreateEventAt: (dateKey: string, suggestedHour: number) => void
  onEditEvent: (event: CalendarEventItem) => void
  onUpdateEvent: (id: string, input: CalendarEventInput) => void
  onOpenTask?: (task: TaskDisplayItem) => void
  onToggleTask?: (task: TaskDisplayItem) => void
}

const SNAP_MINUTES = 15
const MIN_DURATION_MINUTES = 15
const TASK_SLOT_DURATION_MINUTES = 30
const MAX_DAY_MINUTES = 23 * 60 + 59
const DRAG_THRESHOLD_PX = 5
const TOUCH_HOLD_MS = 200

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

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
  onCreateEventAt,
  onEditEvent,
  onUpdateEvent,
  onOpenTask,
  onToggleTask,
}: EventTimelineProps) {
  const [dragState, setDragState] = useState<ActiveDragState | null>(null)
  const dragRef = useRef<ActiveDragState | null>(null)
  const holdTimerRef = useRef<number | null>(null)
  const suppressClickRef = useRef(false)

  const windowSpanMinutes = Math.max(60, windowEndMinutes - windowStartMinutes)
  const totalHeightPx = (windowSpanMinutes / 60) * hourHeight

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
  }

  useEffect(() => {
    return () => clearHoldTimer()
  }, [])

  useEffect(() => {
    if (!dragState?.isDragging) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        clearHoldTimer()
        dragRef.current = null
        setDragState(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [dragState?.isDragging])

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
      const taskEnd = Math.min(MAX_DAY_MINUTES, taskStart + TASK_SLOT_DURATION_MINUTES)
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

  const computeNextTimes = (
    state: ActiveDragState,
    clientY: number,
  ): { nextStart: number; nextEnd: number } => {
    const rawDeltaMinutes = ((clientY - state.startClientY) / hourHeight) * 60
    const snappedDelta = snapToInterval(rawDeltaMinutes, SNAP_MINUTES)
    const origDuration = state.origEnd - state.origStart

    if (state.mode === 'move') {
      const targetStart = snapToInterval(state.origStart + snappedDelta, SNAP_MINUTES)
      const nextStart = clamp(targetStart, 0, MAX_DAY_MINUTES - origDuration)
      const nextEnd = Math.min(MAX_DAY_MINUTES, nextStart + origDuration)
      return { nextStart, nextEnd }
    }

    if (state.mode === 'resize-bottom') {
      const targetEnd = snapToInterval(state.origEnd + snappedDelta, SNAP_MINUTES)
      const nextEnd = clamp(
        targetEnd,
        state.origStart + MIN_DURATION_MINUTES,
        MAX_DAY_MINUTES,
      )
      return { nextStart: state.origStart, nextEnd }
    }

    const targetStart = snapToInterval(state.origStart + snappedDelta, SNAP_MINUTES)
    const nextStart = clamp(targetStart, 0, state.origEnd - MIN_DURATION_MINUTES)
    return { nextStart, nextEnd: state.origEnd }
  }

  const startGesture = (
    pointerEvent: ReactPointerEvent<HTMLElement>,
    event: CalendarEventItem,
    mode: InteractionMode,
  ) => {
    if (pointerEvent.pointerType === 'mouse' && pointerEvent.button !== 0) return
    pointerEvent.stopPropagation()

    const origStart = timeToMinutes(event.startTime)
    const origEnd = timeToMinutes(event.endTime)
    const isTouchBodyMove = pointerEvent.pointerType !== 'mouse' && mode === 'move'

    const initial: ActiveDragState = {
      event,
      mode,
      pointerId: pointerEvent.pointerId,
      pointerType: pointerEvent.pointerType,
      startClientY: pointerEvent.clientY,
      origStart,
      origEnd,
      previewStart: origStart,
      previewEnd: origEnd,
      isDragging: false,
      readyToDrag: !isTouchBodyMove,
    }

    clearHoldTimer()
    dragRef.current = initial
    setDragState(initial)

    const targetEl = pointerEvent.currentTarget
    if (!isTouchBodyMove) {
      targetEl.setPointerCapture(pointerEvent.pointerId)
    } else {
      holdTimerRef.current = window.setTimeout(() => {
        const current = dragRef.current
        if (!current || current.pointerId !== pointerEvent.pointerId) return
        const activated: ActiveDragState = {
          ...current,
          readyToDrag: true,
          isDragging: true,
        }
        dragRef.current = activated
        setDragState(activated)
        try {
          targetEl.setPointerCapture(pointerEvent.pointerId)
        } catch {
          // Ignorar si el puntero ya se liberó
        }
      }, TOUCH_HOLD_MS)
    }
  }

  const handlePointerMove = (pointerEvent: ReactPointerEvent<HTMLElement>) => {
    const current = dragRef.current
    if (!current || current.pointerId !== pointerEvent.pointerId) return

    const movedPx = Math.abs(pointerEvent.clientY - current.startClientY)

    if (!current.readyToDrag) {
      if (movedPx > 8) {
        clearHoldTimer()
        dragRef.current = null
        setDragState(null)
      }
      return
    }

    if (!current.isDragging && movedPx < DRAG_THRESHOLD_PX) {
      return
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

  const finishGesture = (pointerEvent: ReactPointerEvent<HTMLElement>, cancelled = false) => {
    const current = dragRef.current
    if (!current || current.pointerId !== pointerEvent.pointerId) return

    clearHoldTimer()
    dragRef.current = null
    setDragState(null)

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
      }, 60)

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

  const handleGridClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) return
    const target = event.target as HTMLElement
    if (target.closest('[data-event-block="true"]')) return

    const rect = event.currentTarget.getBoundingClientRect()
    const offsetY = Math.max(0, event.clientY - rect.top)
    const clickedRelativeMinutes = windowStartMinutes + (offsetY / hourHeight) * 60
    const dayOffset = Math.floor(clickedRelativeMinutes / 1440)
    const minuteInDay = ((Math.floor(clickedRelativeMinutes) % 1440) + 1440) % 1440
    const targetDate = dayOffset === 0 ? baseDate : addDays(baseDate, dayOffset)
    const targetHour = Math.floor(minuteInDay / 60)

    onCreateEventAt(targetDate, targetHour)
  }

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
        className="cal-grid-col"
        role="region"
        aria-label="Línea de tiempo de eventos y tareas"
        onClick={handleGridClick}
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
                role="button"
                tabIndex={0}
                aria-label={`${event.title}, ${displayStart} a ${displayEnd}. Toca para editar o arrastra para ajustar.`}
                className={[
                  'cal-event-block',
                  isCompactBlock ? 'cal-event-block--compact' : '',
                  clippedTop ? 'cal-event-block--clipped-top' : '',
                  clippedBottom ? 'cal-event-block--clipped-bottom' : '',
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
                onPointerDown={(e) => startGesture(e, event, 'move')}
                onPointerMove={handlePointerMove}
                onPointerUp={(e) => finishGesture(e, false)}
                onPointerCancel={(e) => finishGesture(e, true)}
                onClick={(e) => {
                  e.stopPropagation()
                  if (suppressClickRef.current) return
                  onEditEvent(event)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onEditEvent(event)
                  }
                }}
              >
                {!clippedTop && (
                  <div
                    className="cal-resize-handle cal-resize-handle--top"
                    aria-label={`Ajustar hora de inicio de ${event.title}`}
                    onPointerDown={(e) => startGesture(e, event, 'resize-top')}
                    onPointerMove={handlePointerMove}
                    onPointerUp={(e) => finishGesture(e, false)}
                    onPointerCancel={(e) => finishGesture(e, true)}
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
                    onPointerDown={(e) => startGesture(e, event, 'resize-bottom')}
                    onPointerMove={handlePointerMove}
                    onPointerUp={(e) => finishGesture(e, false)}
                    onPointerCancel={(e) => finishGesture(e, true)}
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
