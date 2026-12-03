import { useMemo } from 'react'
import { EventTimeline } from '../components/calendar/EventTimeline'
import { SelectedEventBar } from '../components/calendar/SelectedEventBar'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { DEFAULT_CALENDAR_ID } from '../data/calendars'
import { PAGE_META } from '../data/mockData'
import { computeHabitStats } from '../services/repositories/habitsRepository'
import { computeProjectMetrics } from '../services/repositories/projectsRepository'
import type {
  CalendarCategory,
  CalendarEventInput,
  CalendarEventItem,
  HabitDefinition,
  HabitLogItem,
  PageId,
  ProjectItem,
  TaskDisplayItem,
  TaskItem,
  TaskPriority,
} from '../types/agenda'
import type { BogotaNow } from '../utils/dateTime'
import {
  addDays,
  formatMinutes12h,
  formatShortDueDate,
  formatTime12h,
  formatTodaySubtitleEs,
  getUpcomingEventsWithinHours,
  getWeekDates,
} from '../utils/dateTime'
import { expandTasksForRange, RECURRENCE_SHORT_LABELS } from '../utils/recurrence'

interface TodayPageProps {
  now: BogotaNow
  tasks: TaskItem[]
  events: CalendarEventItem[]
  calendars: CalendarCategory[]
  calendarColorMap: Record<string, string>
  projects: ProjectItem[]
  habits: HabitDefinition[]
  habitLogs: HabitLogItem[]
  selectedEventId: string | null
  onSelectEvent: (eventId: string | null) => void
  onToggleTask: (task: TaskDisplayItem) => void
  onOpenTaskDetail: (task: TaskDisplayItem) => void
  onCreateTaskForToday: () => void
  onCreateEventAt: (dateKey: string, suggestedHour?: number) => void
  onOpenEventDetail: (event: CalendarEventItem) => void
  onEditEventForm: (event: CalendarEventItem) => void
  onDuplicateEvent: (event: CalendarEventItem) => CalendarEventItem
  onDeleteEvent: (id: string) => void
  onUpdateEvent: (id: string, input: CalendarEventInput) => void
  onOpenCalendarOnDate: (dateKey: string) => void
  onToggleHabit: (habitId: string) => void
  onOpenProject: (projectId: string) => void
  onNavigate: (page: PageId) => void
}

const PRIORITY_RANK: Record<TaskPriority, number> = {
  alta: 0,
  media: 1,
  baja: 2,
}

const PRIORITY_LABEL: Record<TaskPriority, string> = {
  alta: 'Alta',
  media: 'Media',
  baja: 'Baja',
}

const TODAY_WINDOW_HOURS = 3
const TODAY_HOUR_HEIGHT = 76

export function TodayPage({
  now,
  tasks,
  events,
  calendars,
  calendarColorMap,
  projects,
  habits,
  habitLogs,
  selectedEventId,
  onSelectEvent,
  onToggleTask,
  onOpenTaskDetail,
  onCreateTaskForToday,
  onCreateEventAt,
  onOpenEventDetail,
  onEditEventForm,
  onDuplicateEvent,
  onDeleteEvent,
  onUpdateEvent,
  onOpenCalendarOnDate,
  onToggleHabit,
  onOpenProject,
  onNavigate,
}: TodayPageProps) {
  const meta = PAGE_META.today
  const weekDays = useMemo(() => getWeekDates(now.dateKey), [now.dateKey])

  const windowStartMinutes = now.totalMinutes
  const windowEndMinutes = now.totalMinutes + TODAY_WINDOW_HOURS * 60
  const windowRangeLabel = `${formatMinutes12h(windowStartMinutes)} – ${formatMinutes12h(windowEndMinutes)}`

  const visibleCalendarIds = useMemo(
    () => new Set(calendars.filter((c) => c.visible).map((c) => c.id)),
    [calendars],
  )

  const visibleEvents = useMemo(
    () =>
      events.filter((event) =>
        visibleCalendarIds.has(event.calendarId ?? DEFAULT_CALENDAR_ID),
      ),
    [events, visibleCalendarIds],
  )

  const selectedEvent = useMemo(
    () => (selectedEventId ? (visibleEvents.find((e) => e.id === selectedEventId) ?? null) : null),
    [selectedEventId, visibleEvents],
  )

  const expandedTasks = useMemo(
    () => expandTasksForRange(tasks, addDays(now.dateKey, -7), addDays(now.dateKey, 14)),
    [tasks, now.dateKey],
  )

  const todayTimedTasks = useMemo(
    () =>
      expandedTasks.filter((task) => {
        if (!task.dueDate || !task.dueTime) return false
        if (task.calendarId && !visibleCalendarIds.has(task.calendarId)) return false
        return task.dueDate === now.dateKey || task.dueDate === addDays(now.dateKey, 1)
      }),
    [expandedTasks, visibleCalendarIds, now.dateKey],
  )

  const pendingTasks = useMemo(
    () =>
      expandedTasks
        .filter((task) => !task.completed)
        .sort((a, b) => {
          if (PRIORITY_RANK[a.priority] !== PRIORITY_RANK[b.priority]) {
            return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
          }
          if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
            return a.dueDate.localeCompare(b.dueDate)
          }
          if (a.dueDate && !b.dueDate) return -1
          if (!a.dueDate && b.dueDate) return 1
          return b.createdAt.localeCompare(a.createdAt)
        }),
    [expandedTasks],
  )

  const priorityTasks = useMemo(() => {
    const highOrMedium = pendingTasks.filter(
      (task) => task.priority === 'alta' || task.priority === 'media',
    )
    const source = highOrMedium.length > 0 ? highOrMedium : pendingTasks
    return source.slice(0, 5)
  }, [pendingTasks])

  const windowEventsCount = useMemo(
    () => getUpcomingEventsWithinHours(visibleEvents, now, TODAY_WINDOW_HOURS).length,
    [visibleEvents, now],
  )

  const activeProjectsSummary = useMemo(() => {
    const activeTasksList = tasks.filter((t) => !t.deletedAt)
    return projects
      .filter((p) => !p.parentProjectId && p.status === 'active')
      .slice(0, 3)
      .map((project) => {
        const childIds = projects.filter((c) => c.parentProjectId === project.id).map((c) => c.id)
        return {
          project,
          metrics: computeProjectMetrics(project.id, activeTasksList, childIds),
        }
      })
  }, [projects, tasks])

  const todayHabits = useMemo(
    () =>
      habits
        .filter((h) => h.active)
        .map((habit) => ({
          habit,
          stats: computeHabitStats(habit, habitLogs, now.dateKey),
        }))
        .filter((item) => item.stats.scheduledToday)
        .slice(0, 5),
    [habits, habitLogs, now.dateKey],
  )

  return (
    <>
      <PageHeader title={meta.title} subtitle={formatTodaySubtitleEs(now.dateKey)} />

      <div className="grid">
        <div className="stack">
          <Card
            title="Tu día"
            badge={windowRangeLabel}
            headerAction={
              <button
                type="button"
                className="secondary today-add-event-btn"
                onClick={() => onCreateEventAt(now.dateKey)}
              >
                ＋ Evento
              </button>
            }
          >
            <div className="week" role="group" aria-label="Semana actual">
              {weekDays.map((day) => {
                const isToday = day.dateKey === now.dateKey
                return (
                  <button
                    key={day.dateKey}
                    type="button"
                    className={`day${isToday ? ' selected' : ''}`}
                    aria-pressed={isToday}
                    onClick={() => onOpenCalendarOnDate(day.dateKey)}
                  >
                    {day.shortLetter}
                    <strong>{day.dayNumber}</strong>
                  </button>
                )
              })}
            </div>

            <div className="today-timeline-wrap">
              <EventTimeline
                events={visibleEvents}
                timedTasks={todayTimedTasks}
                calendarColorMap={calendarColorMap}
                baseDate={now.dateKey}
                windowStartMinutes={windowStartMinutes}
                windowEndMinutes={windowEndMinutes}
                hourHeight={TODAY_HOUR_HEIGHT}
                now={now}
                showNowLine
                compact
                selectedEventId={selectedEventId}
                onSelectEvent={onSelectEvent}
                onOpenEventDetail={onOpenEventDetail}
                onUpdateEvent={onUpdateEvent}
                onOpenTask={onOpenTaskDetail}
                onToggleTask={onToggleTask}
              />
            </div>

            {windowEventsCount === 0 && (
              <p className="task-meta today-timeline-hint">
                Sin eventos visibles en las próximas 3 horas. Usa «＋ Evento» o abre el calendario completo para agendar.
              </p>
            )}

            <button
              type="button"
              className="quick"
              onClick={() => onOpenCalendarOnDate(now.dateKey)}
            >
              Abrir calendario completo →
            </button>
          </Card>

          <Card
            title="Prioridades"
            badge={`${pendingTasks.length} ${pendingTasks.length === 1 ? 'pendiente' : 'pendientes'}`}
          >
            {priorityTasks.length > 0 ? (
              <div>
                {priorityTasks.map((task) => {
                  const recurrenceRule = task.effectiveRecurrenceRule ?? task.recurrenceRule
                  return (
                    <div className="task" key={task.id}>
                      <button
                        type="button"
                        className={`check${task.completed ? ' done' : ''}`}
                        aria-pressed={task.completed}
                        aria-label={`Marcar tarea: ${task.title}`}
                        onClick={() => onToggleTask(task)}
                      >
                        {task.completed ? '✓' : ''}
                      </button>

                      <button
                        type="button"
                        className="task-text task-row-btn"
                        onClick={() => onOpenTaskDetail(task)}
                      >
                        <div className={`task-title${task.completed ? ' done' : ''}`}>
                          {task.title}
                        </div>
                        <div className="task-meta">
                          {formatShortDueDate(task.dueDate, now.dateKey)}
                          {task.dueTime ? ` · ${formatTime12h(task.dueTime)}` : ''}
                          {recurrenceRule ? ` · ↻ ${RECURRENCE_SHORT_LABELS[recurrenceRule]}` : ''}
                        </div>
                      </button>

                      <span className={`priority priority--${task.priority}`}>
                        {PRIORITY_LABEL[task.priority]}
                      </span>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="empty">
                <strong>Sin prioridades pendientes</strong>
                Agrega una tarea para enfocar tu día.
              </div>
            )}

            <button type="button" className="quick" onClick={onCreateTaskForToday}>
              ＋ Añadir una tarea para hoy
            </button>
          </Card>
        </div>

        <div className="stack">
          <Card title="En movimiento" badge="Proyectos">
            {activeProjectsSummary.length > 0 ? (
              <div className="stack" style={{ gap: 12 }}>
                {activeProjectsSummary.map(({ project, metrics }) => (
                  <button
                    key={project.id}
                    type="button"
                    className="today-proj-item"
                    onClick={() => onOpenProject(project.id)}
                  >
                    <div className="list-row" style={{ padding: '4px 0', borderBottom: 0 }}>
                      <div className="task-text" style={{ textAlign: 'left' }}>
                        <div className="task-title">{project.name}</div>
                        <div className="task-meta">
                          {metrics.nextAction
                            ? `★ ${metrics.nextAction.title}`
                            : `${metrics.pendingTasks} pendientes`}
                        </div>
                      </div>
                      <span className="tag">{metrics.progressPercent}%</span>
                    </div>
                    <div
                      className="progress"
                      style={{ marginTop: 6 }}
                      aria-label={`Progreso ${metrics.progressPercent}%`}
                    >
                      <span style={{ width: `${metrics.progressPercent}%` }} />
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="empty" style={{ padding: '20px 10px' }}>
                <strong>Sin proyectos activos</strong>
                Organiza tus objetivos en la sección Proyectos.
              </div>
            )}

            <button type="button" className="quick" onClick={() => onNavigate('projects')}>
              Ver todos los proyectos →
            </button>
          </Card>

          <Card title="Pequeños pasos" badge="Hábitos">
            {todayHabits.length > 0 ? (
              <div>
                {todayHabits.map(({ habit, stats }) => (
                  <div className="task" key={habit.id}>
                    <button
                      type="button"
                      className={`check${stats.completedToday ? ' done' : ''}`}
                      aria-pressed={stats.completedToday}
                      aria-label={`Marcar hábito: ${habit.name}`}
                      onClick={() => onToggleHabit(habit.id)}
                    >
                      {stats.completedToday ? '✓' : ''}
                    </button>
                    <div className="task-text">
                      <div className={`task-title${stats.completedToday ? ' done' : ''}`}>
                        {habit.name}
                      </div>
                      <div className="task-meta">🔥 {stats.currentStreak} d</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty" style={{ padding: '20px 10px' }}>
                <strong>Sin hábitos programados hoy</strong>
                Crea tus hábitos diarios en la sección Hábitos.
              </div>
            )}

            <button type="button" className="quick" onClick={() => onNavigate('habits')}>
              Ir a Hábitos →
            </button>
          </Card>
        </div>
      </div>

      <p className="task-meta demo-footnote">
        Tus proyectos, tareas, hábitos, notas y finanzas persisten localmente sin conexión; tareas, eventos e Inbox se sincronizan con Supabase al iniciar sesión.
      </p>

      {selectedEvent && (
        <SelectedEventBar
          key={selectedEvent.id}
          event={selectedEvent}
          calendarColorMap={calendarColorMap}
          onOpenDetail={onOpenEventDetail}
          onEdit={onEditEventForm}
          onDuplicate={(evt) => {
            onDuplicateEvent(evt)
          }}
          onDelete={onDeleteEvent}
          onClear={() => onSelectEvent(null)}
        />
      )}
    </>
  )
}
