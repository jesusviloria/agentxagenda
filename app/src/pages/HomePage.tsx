import { useMemo } from 'react'
import { formatCurrencyCOP } from '../services/repositories/financeMovementsRepository'
import { computeHabitStats } from '../services/repositories/habitsRepository'
import type {
  CalendarEventItem,
  FinanceDashboardOverview,
  HabitDefinition,
  HabitLogItem,
  InboxItem,
  PageId,
  ProjectItem,
  TaskItem,
} from '../types/agenda'
import type { BogotaNow } from '../utils/dateTime'
import { formatTodaySubtitleEs } from '../utils/dateTime'
import { expandTasksForRange } from '../utils/recurrence'

interface HomePageProps {
  now: BogotaNow
  tasks: TaskItem[]
  events: CalendarEventItem[]
  inboxItems: InboxItem[]
  projects: ProjectItem[]
  habits: HabitDefinition[]
  habitLogs: HabitLogItem[]
  financeOverview: FinanceDashboardOverview
  onNavigate: (page: PageId) => void
  onCreateTask: () => void
  onOpenMenu: () => void
}

export function HomePage({
  now,
  tasks,
  events,
  inboxItems,
  projects,
  habits,
  habitLogs,
  financeOverview,
  onNavigate,
  onCreateTask,
  onOpenMenu,
}: HomePageProps) {
  const todayStats = useMemo(() => {
    const todayTasks = expandTasksForRange(tasks, now.dateKey, now.dateKey).filter(
      (t) => !t.completed,
    )
    const todayEvents = events.filter((e) => e.date === now.dateKey)
    const activeProjects = projects.filter((p) => !p.deletedAt && p.status === 'active').length
    const scheduledHabits = habits
      .filter((h) => h.active && !h.deletedAt)
      .map((h) => computeHabitStats(h, habitLogs, now.dateKey))
      .filter((s) => s.scheduledToday)
    const completedHabits = scheduledHabits.filter((s) => s.completedToday).length

    return {
      pendingTodayTasks: todayTasks.length,
      todayEventsCount: todayEvents.length,
      inboxCount: inboxItems.length,
      activeProjects,
      scheduledHabitsCount: scheduledHabits.length,
      completedHabitsCount: completedHabits,
    }
  }, [tasks, events, inboxItems, projects, habits, habitLogs, now.dateKey])

  const headlineSummary =
    todayStats.pendingTodayTasks === 0 && todayStats.todayEventsCount === 0
      ? 'Todo en orden.'
      : `${todayStats.pendingTodayTasks} ${
          todayStats.pendingTodayTasks === 1 ? 'tarea' : 'tareas'
        } · ${todayStats.todayEventsCount} ${
          todayStats.todayEventsCount === 1 ? 'evento' : 'eventos'
        }`

  return (
    <section className="home-screen" aria-label="Inicio AGENTX Agenda">
      <div className="home-hero">
        <span className="home-date-chip">{formatTodaySubtitleEs(now.dateKey)}</span>
        <h1 className="home-welcome">Tu día, bajo control.</h1>
        <p className="home-lead">Un espacio claro para organizar lo importante.</p>
      </div>

      <div className="home-grid">
        <article className="card home-panel home-panel--summary">
          <div className="home-panel-head">
            <h2>Resumen de hoy</h2>
            <button
              type="button"
              className="secondary tiny"
              onClick={() => onNavigate('today')}
            >
              Abrir Hoy ›
            </button>
          </div>
          <div className="home-metric">{headlineSummary}</div>
          <p className="home-metric-note">
            {todayStats.inboxCount > 0
              ? `Tienes ${todayStats.inboxCount} ${
                  todayStats.inboxCount === 1 ? 'elemento' : 'elementos'
                } en Inbox por organizar.`
              : 'Inbox despejado. Abre el menú para moverte por AGENTX.'}
          </p>

          <div className="home-mini-stats">
            <button
              type="button"
              className="home-mini-stat"
              onClick={() => onNavigate('finance')}
            >
              <span>Disponible neto</span>
              <strong>{formatCurrencyCOP(financeOverview.netAvailableMoney)}</strong>
            </button>
            <button
              type="button"
              className="home-mini-stat"
              onClick={() => onNavigate('projects')}
            >
              <span>Proyectos activos</span>
              <strong>{todayStats.activeProjects}</strong>
            </button>
            <button
              type="button"
              className="home-mini-stat"
              onClick={() => onNavigate('habits')}
            >
              <span>Hábitos hoy</span>
              <strong>
                {todayStats.completedHabitsCount}/{todayStats.scheduledHabitsCount}
              </strong>
            </button>
          </div>
        </article>

        <article className="card home-panel">
          <div className="home-panel-head">
            <h2>Accesos rápidos</h2>
            <button type="button" className="secondary tiny" onClick={onOpenMenu}>
              Menú ›
            </button>
          </div>
          <div className="home-quick-grid">
            <button type="button" className="home-quick-tile" onClick={onCreateTask}>
              <span className="home-quick-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </span>
              <span>Nueva tarea</span>
            </button>
            <button
              type="button"
              className="home-quick-tile"
              onClick={() => onNavigate('calendar')}
            >
              <span className="home-quick-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <rect x="3" y="5" width="18" height="16" rx="3" />
                  <path d="M16 3v4M8 3v4M3 10h18" />
                </svg>
              </span>
              <span>Ver agenda</span>
            </button>
            <button
              type="button"
              className="home-quick-tile"
              onClick={() => onNavigate('habits')}
            >
              <span className="home-quick-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              </span>
              <span>Hábitos</span>
            </button>
            <button
              type="button"
              className="home-quick-tile"
              onClick={() => onNavigate('finance')}
            >
              <span className="home-quick-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <rect x="3" y="5" width="18" height="14" rx="3" />
                  <path d="M3 9h18M7 15h4" />
                </svg>
              </span>
              <span>Finanzas</span>
            </button>
            <button
              type="button"
              className="home-quick-tile"
              onClick={() => onNavigate('inbox')}
            >
              <span className="home-quick-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <rect x="3" y="4" width="18" height="16" rx="3" />
                  <path d="M3 13h5l2 3h4l2-3h5" />
                </svg>
              </span>
              <span>Inbox</span>
            </button>
            <button
              type="button"
              className="home-quick-tile"
              onClick={() => onNavigate('projects')}
            >
              <span className="home-quick-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                </svg>
              </span>
              <span>Proyectos</span>
            </button>
          </div>
        </article>
      </div>
    </section>
  )
}
