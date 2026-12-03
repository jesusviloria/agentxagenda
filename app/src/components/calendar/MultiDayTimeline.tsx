import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import { DEFAULT_CALENDAR_ID } from '../../data/calendars'
import type {
  CalendarEventInput,
  CalendarEventItem,
  TaskDisplayItem,
} from '../../types/agenda'
import type { BogotaNow, WeekDayInfo } from '../../utils/dateTime'
import {
  formatHourLabel,
  formatMinutes12h,
  formatTime12h,
  minutesToTime,
  snapToInterval,
  timeToMinutes,
} from '../../utils/dateTime'

type InteractionMode = 'move' | 'resize-top' | 'resize-bottom'

interface ActiveMultiDragState {
  event: CalendarEventItem
  mode: InteractionMode
  pointerId: number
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
}

interface MultiDayTimelineProps {
  days: WeekDayInfo[]
  events: CalendarEventItem[]
  tasks: TaskDisplayItem[]
  calendarColorMap: Record<string, string>
  hourHeight: number
  now: BogotaNow
  selectedDate: string
  onSelectDate: (dateKey: string) => void
  onCreateEventAt: (dateKey: string, suggestedHour: number) => void
  onEditEvent: (event: CalendarEventItem) => void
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
  isDragging?: boolean
  event?: CalendarEventItem
  task?: TaskDisplayItem
}

const SNAP_MINUTES = 15
const MIN_DURATION_MINUTES = 15
const MAX_DAY_MINUTES = 23 * 60 + 59
const DRAG_THRESHOLD_PX = 6
const TOUCH_HOLD_MS = 200

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function layoutColumns(items: DayGridEntry[]): Array<DayGridEntry & { col: number; totalCols: number }> {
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
  onSelectDate,
  onCreateEventAt,
  onEditEvent,
  onUpdateEvent,
  onOpenTask,
  onToggleTask,
}: MultiDayTimelineProps) {
  const [dragState, setDragState] = useState<ActiveMultiDragState | null>(null)
  const dragRef = useRef<ActiveMultiDragState | null>(null)
  const holdTimerRef = useRef<number | null>(null)
  const suppressClickRef = useRef(false)
  const bodyRef = useRef<HTMLDivElement | null>(null)

  const totalHeightPx = 24 * hourHeight
  const hours = useMemo(() => Array.from({ length: 24 }, (_, h) => h), [])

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
          timeLabel: isDragged
            ? `${formatMinutes12h(startMin)} – ${formatMinutes12h(endMin)}`
            : `${formatTime12h(evt.startTime)} – ${formatTime12h(evt.endTime)}`,
          isDragging: isDragged,
          event: evt,
        })
      }

      for (const task of tasks) {
        if (task.dueDate !== day.dateKey || !task.dueTime) continue
        const startMin = timeToMinutes(task.dueTime)
        const endMin = Math.min(MAX_DAY_MINUTES, startMin + 30)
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

  const computeNextPosition = (
    state: ActiveMultiDragState,
    clientX: number,
    clientY: number,
  ): { nextDate: string; nextStart: number; nextEnd: number } => {
    const rawDeltaMinutes = ((clientY - state.startClientY) / hourHeight) * 60
    const snappedDelta = snapToInterval(rawDeltaMinutes, SNAP_MINUTES)
    const origDuration = state.origEnd - state.origStart

    if (state.mode === 'move') {
      const targetStart = snapToInterval(state.origStart + snappedDelta, SNAP_MINUTES)
      const nextStart = clamp(targetStart, 0, MAX_DAY_MINUTES - origDuration)
      const nextEnd = Math.min(MAX_DAY_MINUTES, nextStart + origDuration)
      const nextDate = resolveDateAtClientX(clientX, state.origDate)
      return { nextDate, nextStart, nextEnd }
    }

    if (state.mode === 'resize-bottom') {
      const targetEnd = snapToInterval(state.origEnd + snappedDelta, SNAP_MINUTES)
      const nextEnd = clamp(
        targetEnd,
        state.origStart + MIN_DURATION_MINUTES,
        MAX_DAY_MINUTES,
      )
      return { nextDate: state.origDate, nextStart: state.origStart, nextEnd }
    }

    const targetStart = snapToInterval(state.origStart + snappedDelta, SNAP_MINUTES)
    const nextStart = clamp(targetStart, 0, state.origEnd - MIN_DURATION_MINUTES)
    return { nextDate: state.origDate, nextStart, nextEnd: state.origEnd }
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

    const initial: ActiveMultiDragState = {
      event,
      mode,
      pointerId: pointerEvent.pointerId,
      startClientX: pointerEvent.clientX,
      startClientY: pointerEvent.clientY,
      origDate: event.date,
      origStart,
      origEnd,
      previewDate: event.date,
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
        const activated: ActiveMultiDragState = {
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

    const dist = Math.hypot(
      pointerEvent.clientX - current.startClientX,
      pointerEvent.clientY - current.startClientY,
    )

    if (!current.readyToDrag) {
      if (dist > 8) {
        clearHoldTimer()
        dragRef.current = null
        setDragState(null)
      }
      return
    }

    if (!current.isDragging && dist < DRAG_THRESHOLD_PX) {
      return
    }

    const { nextDate, nextStart, nextEnd } = computeNextPosition(
      current,
      pointerEvent.clientX,
      pointerEvent.clientY,
    )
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
      // Ignorar si ya no está capturado
    }

    if (cancelled) return

    if (current.isDragging) {
      suppressClickRef.current = true
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 80)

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

        <div className="cal-multiday-body" ref={bodyRef} style={{ height: `${totalHeightPx}px` }}>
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

            return (
              <div
                key={day.dateKey}
                data-day-col-date={day.dateKey}
                className={`cal-multiday-col${isToday ? ' is-today' : ''}`}
                onClick={(e) => {
                  if (suppressClickRef.current) return
                  const target = e.target as HTMLElement
                  if (target.closest('[data-event-block="true"]')) return
                  const rect = e.currentTarget.getBoundingClientRect()
                  const offsetY = Math.max(0, e.clientY - rect.top)
                  const hour = Math.min(23, Math.floor(offsetY / hourHeight))
                  onCreateEventAt(day.dateKey, hour)
                }}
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

                {dayEntries.map((entry) => {
                  const topPx = (entry.startMin / 60) * hourHeight
                  const rawHeightPx = ((entry.endMin - entry.startMin) / 60) * hourHeight
                  const minPx = hourHeight < 46 ? 20 : 28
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
                        {!isCompactBlock && <span className="cal-event-time">{entry.timeLabel}</span>}
                      </div>
                    )
                  }

                  const evt = entry.event!
                  return (
                    <div
                      key={evt.id}
                      data-event-block="true"
                      role="button"
                      tabIndex={0}
                      aria-label={`${evt.title}, ${entry.timeLabel}. Toca para ver detalle o arrastra para mover.`}
                      className={[
                        'cal-event-block',
                        'cal-event-block--multi',
                        isCompactBlock ? 'cal-event-block--compact' : '',
                        entry.isDragging ? 'cal-event-block--dragging' : '',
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
                      onPointerDown={(e) => startGesture(e, evt, 'move')}
                      onPointerMove={handlePointerMove}
                      onPointerUp={(e) => finishGesture(e, false)}
                      onPointerCancel={(e) => finishGesture(e, true)}
                      onClick={(e) => {
                        e.stopPropagation()
                        if (suppressClickRef.current) return
                        onEditEvent(evt)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onEditEvent(evt)
                        }
                      }}
                    >
                      <div
                        className="cal-resize-handle cal-resize-handle--top"
                        aria-label={`Ajustar inicio de ${evt.title}`}
                        onPointerDown={(e) => startGesture(e, evt, 'resize-top')}
                        onPointerMove={handlePointerMove}
                        onPointerUp={(e) => finishGesture(e, false)}
                        onPointerCancel={(e) => finishGesture(e, true)}
                      >
                        <span className="cal-resize-grip" aria-hidden="true" />
                      </div>

                      {entry.isDragging && (
                        <div className="cal-drag-pill" aria-live="polite">
                          {entry.timeLabel}
                        </div>
                      )}

                      <span className="cal-event-title">{evt.title}</span>
                      {!isCompactBlock && <span className="cal-event-time">{entry.timeLabel}</span>}

                      <div
                        className="cal-resize-handle cal-resize-handle--bottom"
                        aria-label={`Ajustar fin de ${evt.title}`}
                        onPointerDown={(e) => startGesture(e, evt, 'resize-bottom')}
                        onPointerMove={handlePointerMove}
                        onPointerUp={(e) => finishGesture(e, false)}
                        onPointerCancel={(e) => finishGesture(e, true)}
                      >
                        <span className="cal-resize-grip" aria-hidden="true" />
                      </div>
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
