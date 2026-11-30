import { useMemo } from 'react'
import type { CSSProperties } from 'react'
import { DEFAULT_CALENDAR_ID } from '../../data/calendars'
import type { CalendarEventItem, TaskDisplayItem } from '../../types/agenda'
import type { BogotaNow } from '../../utils/dateTime'
import {
  buildDateKey,
  formatFullDateEs,
  formatMonthNameEs,
  formatTime12h,
  getMonthGridDates,
  parseDateKey,
} from '../../utils/dateTime'

const DOW_HEADERS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const DOW_LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

interface CalendarMonthViewProps {
  selectedDate: string
  now: BogotaNow
  events: CalendarEventItem[]
  tasks: TaskDisplayItem[]
  calendarColorMap: Record<string, string>
  onSelectDate: (dateKey: string) => void
  onOpenDayView: (dateKey: string) => void
  onCreateEvent: (dateKey: string) => void
  onCreateTask: (dateKey: string) => void
  onEditEvent: (event: CalendarEventItem) => void
  onOpenTask: (task: TaskDisplayItem) => void
  onToggleTask: (task: TaskDisplayItem) => void
}

export function CalendarMonthView({
  selectedDate,
  now,
  events,
  tasks,
  calendarColorMap,
  onSelectDate,
  onOpenDayView,
  onCreateEvent,
  onCreateTask,
  onEditEvent,
  onOpenTask,
  onToggleTask,
}: CalendarMonthViewProps) {
  const { year, month } = parseDateKey(selectedDate)
  const cells = useMemo(() => getMonthGridDates(year, month), [year, month])

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEventItem[]>()
    for (const evt of events) {
      const list = map.get(evt.date) ?? []
      list.push(evt)
      map.set(evt.date, list)
    }
    for (const [k, list] of map.entries()) {
      map.set(
        k,
        [...list].sort((a, b) => a.startTime.localeCompare(b.startTime)),
      )
    }
    return map
  }, [events])

  const tasksByDate = useMemo(() => {
    const map = new Map<string, TaskDisplayItem[]>()
    for (const task of tasks) {
      if (!task.dueDate) continue
      const list = map.get(task.dueDate) ?? []
      list.push(task)
      map.set(task.dueDate, list)
    }
    return map
  }, [tasks])

  const selectedDayEvents = eventsByDate.get(selectedDate) ?? []
  const selectedDayTasks = tasksByDate.get(selectedDate) ?? []

  return (
    <div className="cal-month-view">
      <div className="cal-month-dows">
        {DOW_HEADERS.map((label) => (
          <div key={label} className="cal-month-dow">
            {label}
          </div>
        ))}
      </div>

      <div className="cal-month-grid">
        {cells.map((cell) => {
          const dayEvents = eventsByDate.get(cell.dateKey) ?? []
          const dayTasks = tasksByDate.get(cell.dateKey) ?? []
          const isToday = cell.dateKey === now.dateKey
          const isSelected = cell.dateKey === selectedDate

          const pills: Array<{
            id: string
            title: string
            color: string
            kind: 'event' | 'task'
            completed?: boolean
          }> = [
            ...dayEvents.map((evt) => ({
              id: evt.id,
              title: evt.title,
              color: calendarColorMap[evt.calendarId ?? DEFAULT_CALENDAR_ID] ?? '#7D987C',
              kind: 'event' as const,
            })),
            ...dayTasks.map((t) => ({
              id: t.id,
              title: t.title,
              color:
                calendarColorMap[t.calendarId ?? 'cal_tasks'] ??
                calendarColorMap[DEFAULT_CALENDAR_ID] ??
                '#EAB308',
              kind: 'task' as const,
              completed: t.completed,
            })),
          ]

          const visiblePills = pills.slice(0, 3)
          const overflowCount = pills.length - visiblePills.length

          return (
            <button
              key={cell.dateKey}
              type="button"
              className={[
                'cal-month-cell',
                !cell.inCurrentMonth ? 'is-outside' : '',
                isToday ? 'is-today' : '',
                isSelected ? 'is-selected' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => onSelectDate(cell.dateKey)}
            >
              <span className="cal-month-cell-num">{cell.dayNumber}</span>

              <div className="cal-month-cell-pills">
                {visiblePills.map((pill) => (
                  <span
                    key={pill.id}
                    className={`cal-month-pill${pill.kind === 'task' ? ' is-task' : ''}${pill.completed ? ' is-done' : ''}`}
                    style={{ '--event-color': pill.color } as CSSProperties}
                  >
                    {pill.kind === 'task' ? (pill.completed ? '✓ ' : '○ ') : ''}
                    {pill.title}
                  </span>
                ))}
                {overflowCount > 0 && (
                  <span className="cal-month-more">+{overflowCount} más</span>
                )}
              </div>

              {pills.length > 0 && (
                <div className="cal-month-cell-dots" aria-hidden="true">
                  {pills.slice(0, 4).map((pill) => (
                    <span
                      key={pill.id}
                      className="cal-month-dot"
                      style={{ backgroundColor: pill.color }}
                    />
                  ))}
                </div>
              )}
            </button>
          )
        })}
      </div>

      <div className="cal-month-agenda">
        <div className="cal-month-agenda-head">
          <div>
            <strong>{formatFullDateEs(selectedDate)}</strong>
            <span className="task-meta" style={{ display: 'block', marginTop: 2 }}>
              {selectedDayEvents.length} {selectedDayEvents.length === 1 ? 'evento' : 'eventos'} ·{' '}
              {selectedDayTasks.length} {selectedDayTasks.length === 1 ? 'tarea' : 'tareas'}
            </span>
          </div>
          <div className="cal-month-agenda-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => onOpenDayView(selectedDate)}
            >
              Ver día
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => onCreateTask(selectedDate)}
            >
              ＋ Tarea
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => onCreateEvent(selectedDate)}
            >
              ＋ Evento
            </button>
          </div>
        </div>

        {selectedDayEvents.length === 0 && selectedDayTasks.length === 0 ? (
          <p className="td-day-empty" style={{ padding: '14px 0 4px' }}>
            Sin eventos ni tareas programadas para este día.
          </p>
        ) : (
          <div className="cal-month-agenda-list">
            {selectedDayEvents.map((evt) => {
              const color = calendarColorMap[evt.calendarId ?? DEFAULT_CALENDAR_ID] ?? '#7D987C'
              return (
                <button
                  key={evt.id}
                  type="button"
                  className="cal-month-agenda-row"
                  onClick={() => onEditEvent(evt)}
                >
                  <span
                    className="cal-month-agenda-bar"
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  />
                  <div className="task-text">
                    <div className="task-title">{evt.title}</div>
                    <div className="task-meta">
                      ◷ {formatTime12h(evt.startTime)} – {formatTime12h(evt.endTime)}
                    </div>
                  </div>
                </button>
              )
            })}

            {selectedDayTasks.map((task) => {
              const color =
                calendarColorMap[task.calendarId ?? 'cal_tasks'] ??
                calendarColorMap[DEFAULT_CALENDAR_ID] ??
                '#EAB308'
              return (
                <div key={task.id} className="cal-month-agenda-row cal-month-agenda-row--task">
                  <button
                    type="button"
                    className={`check${task.completed ? ' done' : ''}`}
                    aria-label={`Marcar tarea: ${task.title}`}
                    onClick={() => onToggleTask(task)}
                  >
                    {task.completed ? '✓' : ''}
                  </button>
                  <button
                    type="button"
                    className="task-text task-row-btn"
                    onClick={() => onOpenTask(task)}
                  >
                    <div className={`task-title${task.completed ? ' done' : ''}`}>
                      <span
                        className="td-cal-dot"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                      {task.title}
                    </div>
                    <div className="task-meta">
                      {task.dueTime ? `◷ ${formatTime12h(task.dueTime)}` : 'Todo el día'}
                      {task.effectiveRecurrenceRule ? ' · ↻ Recurrente' : ''}
                    </div>
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

interface CalendarYearViewProps {
  selectedDate: string
  now: BogotaNow
  events: CalendarEventItem[]
  tasks: TaskDisplayItem[]
  onSelectMonth: (dateKey: string) => void
  onSelectDay: (dateKey: string) => void
}

export function CalendarYearView({
  selectedDate,
  now,
  events,
  tasks,
  onSelectMonth,
  onSelectDay,
}: CalendarYearViewProps) {
  const { year } = parseDateKey(selectedDate)

  const datesWithActivity = useMemo(() => {
    const set = new Set<string>()
    for (const evt of events) {
      if (evt.date.startsWith(`${year}-`)) set.add(evt.date)
    }
    for (const task of tasks) {
      if (task.dueDate && task.dueDate.startsWith(`${year}-`)) set.add(task.dueDate)
    }
    return set
  }, [events, tasks, year])

  const months = useMemo(
    () =>
      Array.from({ length: 12 }, (_, idx) => {
        const monthNum = idx + 1
        return {
          monthNum,
          name: formatMonthNameEs(monthNum),
          cells: getMonthGridDates(year, monthNum),
        }
      }),
    [year],
  )

  return (
    <div className="cal-year-grid" role="region" aria-label={`Vista anual ${year}`}>
      {months.map((m) => (
        <div key={m.monthNum} className="cal-year-month">
          <button
            type="button"
            className="cal-year-month-head"
            onClick={() => onSelectMonth(buildDateKey(year, m.monthNum, 1))}
          >
            <span>{m.name}</span>
            <span className="task-meta">Ver mes →</span>
          </button>

          <div className="cal-year-dows">
            {DOW_LETTERS.map((letter) => (
              <span key={letter}>{letter}</span>
            ))}
          </div>

          <div className="cal-year-days">
            {m.cells.map((cell) => {
              const isToday = cell.dateKey === now.dateKey
              const isSelected = cell.dateKey === selectedDate
              const hasItems = cell.inCurrentMonth && datesWithActivity.has(cell.dateKey)

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  disabled={!cell.inCurrentMonth}
                  className={[
                    'cal-year-day',
                    !cell.inCurrentMonth ? 'is-outside' : '',
                    isToday ? 'is-today' : '',
                    isSelected ? 'is-selected' : '',
                    hasItems ? 'has-items' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => cell.inCurrentMonth && onSelectDay(cell.dateKey)}
                >
                  {cell.inCurrentMonth ? cell.dayNumber : ''}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
