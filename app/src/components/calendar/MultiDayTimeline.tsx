import { useMemo } from 'react'
import type { CSSProperties } from 'react'
import { DEFAULT_CALENDAR_ID } from '../../data/calendars'
import type { CalendarEventItem, TaskDisplayItem } from '../../types/agenda'
import type { BogotaNow, WeekDayInfo } from '../../utils/dateTime'
import { formatHourLabel, formatTime12h, timeToMinutes } from '../../utils/dateTime'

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
  event?: CalendarEventItem
  task?: TaskDisplayItem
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
  onOpenTask,
  onToggleTask,
}: MultiDayTimelineProps) {
  const totalHeightPx = 24 * hourHeight
  const hours = useMemo(() => Array.from({ length: 24 }, (_, h) => h), [])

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
        if (evt.date !== day.dateKey) continue
        const startMin = timeToMinutes(evt.startTime)
        const endMin = timeToMinutes(evt.endTime)
        if (endMin <= startMin) continue
        entries.push({
          kind: 'event',
          id: evt.id,
          startMin,
          endMin,
          title: evt.title,
          color: calendarColorMap[evt.calendarId ?? DEFAULT_CALENDAR_ID] ?? '#7D987C',
          timeLabel: `${formatTime12h(evt.startTime)} – ${formatTime12h(evt.endTime)}`,
          event: evt,
        })
      }

      for (const task of tasks) {
        if (task.dueDate !== day.dateKey || !task.dueTime) continue
        const startMin = timeToMinutes(task.dueTime)
        const endMin = Math.min(23 * 60 + 59, startMin + 30)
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
  }, [days, events, tasks, calendarColorMap])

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
                <span className="cal-multiday-dow">{day.shortName}</span>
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

        <div className="cal-multiday-body" style={{ height: `${totalHeightPx}px` }}>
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
                className={`cal-multiday-col${isToday ? ' is-today' : ''}`}
                onClick={(e) => {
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
                  const minPx = hourHeight < 46 ? 20 : 26
                  const heightPx = Math.min(
                    Math.max(rawHeightPx - 2, minPx),
                    Math.max(minPx, totalHeightPx - topPx),
                  )
                  const widthPct = 100 / entry.totalCols
                  const leftPct = (entry.col / entry.totalCols) * 100

                  return (
                    <div
                      key={entry.id}
                      data-event-block="true"
                      className={[
                        'cal-event-block',
                        'cal-event-block--multi',
                        entry.kind === 'task' ? 'cal-task-block' : '',
                        entry.completed ? 'cal-task-block--done' : '',
                        heightPx < 40 ? 'cal-event-block--compact' : '',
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
                        if (entry.kind === 'event' && entry.event) {
                          onEditEvent(entry.event)
                        } else if (entry.kind === 'task' && entry.task) {
                          onOpenTask(entry.task)
                        }
                      }}
                    >
                      {entry.kind === 'task' && entry.task ? (
                        <div className="cal-task-block-row">
                          <button
                            type="button"
                            className={`cal-task-check${entry.completed ? ' done' : ''}`}
                            aria-label={`Marcar tarea: ${entry.title}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              onToggleTask(entry.task!)
                            }}
                          >
                            {entry.completed ? '✓' : ''}
                          </button>
                          <span className={`cal-event-title${entry.completed ? ' done' : ''}`}>
                            {entry.title}
                          </span>
                        </div>
                      ) : (
                        <span className="cal-event-title">{entry.title}</span>
                      )}
                      {heightPx >= 40 && <span className="cal-event-time">{entry.timeLabel}</span>}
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
