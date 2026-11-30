import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { PageHeader } from '../components/ui/PageHeader'
import { PAGE_META } from '../data/mockData'
import type {
  CalendarCategory,
  TaskDisplayItem,
  TaskInput,
  TaskItem,
  TaskPriority,
  TaskSyncStatus,
} from '../types/agenda'
import type { BogotaNow } from '../utils/dateTime'
import {
  addDays,
  formatDayColumnHeaderEs,
  formatShortDueDate,
  formatTime12h,
  getRangeDates,
} from '../utils/dateTime'
import { expandTasksForRange, RECURRENCE_SHORT_LABELS } from '../utils/recurrence'

type TasksViewMode = 'board' | 'pending' | 'completed'

interface TasksPageProps {
  tasks: TaskItem[]
  calendars: CalendarCategory[]
  calendarColorMap: Record<string, string>
  now: BogotaNow
  searchQuery: string
  syncStatus: TaskSyncStatus
  pendingSyncCount: number
  onSyncNow: () => void
  onToggleTask: (task: TaskDisplayItem) => void
  onOpenTaskDetail: (task: TaskDisplayItem) => void
  onCreateTaskScreen: (defaultDueDate?: string) => void
  onQuickCreateTask: (input: TaskInput) => void
  onRescheduleTask: (task: TaskDisplayItem, nextDueDate: string | undefined) => void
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

function sortTasksForDay(a: TaskDisplayItem, b: TaskDisplayItem): number {
  if (a.completed !== b.completed) return a.completed ? 1 : -1
  if (a.dueTime && b.dueTime && a.dueTime !== b.dueTime) {
    return a.dueTime.localeCompare(b.dueTime)
  }
  if (a.dueTime && !b.dueTime) return -1
  if (!a.dueTime && b.dueTime) return 1
  if (PRIORITY_RANK[a.priority] !== PRIORITY_RANK[b.priority]) {
    return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
  }
  return a.title.localeCompare(b.title)
}

function getSyncPillInfo(
  status: TaskSyncStatus,
  pendingCount: number,
): { label: string; tone: 'ok' | 'warn' | 'muted' } {
  switch (status) {
    case 'synced':
      return { label: 'Sincronizado', tone: 'ok' }
    case 'syncing':
      return { label: 'Sincronizando…', tone: 'muted' }
    case 'pending':
      return {
        label: `Pendiente (${pendingCount})`,
        tone: 'warn',
      }
    case 'offline':
      return {
        label: pendingCount > 0 ? `Sin conexión · ${pendingCount} en cola` : 'Sin conexión',
        tone: 'warn',
      }
    case 'error':
      return { label: 'Reintentar sincronización', tone: 'warn' }
    default:
      return { label: 'Guardado local', tone: 'muted' }
  }
}

export function TasksPage({
  tasks,
  calendarColorMap,
  now,
  searchQuery,
  syncStatus,
  pendingSyncCount,
  onSyncNow,
  onToggleTask,
  onOpenTaskDetail,
  onCreateTaskScreen,
  onQuickCreateTask,
  onRescheduleTask,
}: TasksPageProps) {
  const meta = PAGE_META.tasks
  const [viewMode, setViewMode] = useState<TasksViewMode>('board')
  const [boardOffsetDays, setBoardOffsetDays] = useState(0)
  const [showCompletedDrawer, setShowCompletedDrawer] = useState(false)

  // Captura rápida inline por día o en "Algún día"
  const [activeInlineKey, setActiveInlineKey] = useState<string | null>(null)
  const [inlineDraft, setInlineDraft] = useState('')

  const boardStartKey = useMemo(
    () => addDays(now.dateKey, boardOffsetDays),
    [now.dateKey, boardOffsetDays],
  )
  const boardDays = useMemo(() => getRangeDates(boardStartKey, 5), [boardStartKey])
  const boardEndKey = boardDays[boardDays.length - 1]?.dateKey ?? addDays(boardStartKey, 4)

  // Rango de expansión: últimos 30 días (atrasadas/historial) hasta al menos 30 días adelante
  const expandStart = useMemo(() => {
    const past30 = addDays(now.dateKey, -30)
    return boardStartKey < past30 ? boardStartKey : past30
  }, [now.dateKey, boardStartKey])

  const expandEnd = useMemo(() => {
    const future30 = addDays(now.dateKey, 30)
    return boardEndKey > future30 ? boardEndKey : future30
  }, [now.dateKey, boardEndKey])

  const expandedTasks = useMemo(
    () => expandTasksForRange(tasks, expandStart, expandEnd),
    [tasks, expandStart, expandEnd],
  )

  const normalizedQuery = searchQuery.trim().toLowerCase()

  const filteredTasks = useMemo(() => {
    if (!normalizedQuery) return expandedTasks
    return expandedTasks.filter((task) => {
      const inTitle = task.title.toLowerCase().includes(normalizedQuery)
      const inDesc = task.description?.toLowerCase().includes(normalizedQuery) ?? false
      return inTitle || inDesc
    })
  }, [expandedTasks, normalizedQuery])

  const overdueTasks = useMemo(
    () =>
      filteredTasks
        .filter((t) => !t.completed && Boolean(t.dueDate) && t.dueDate! < now.dateKey)
        .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || sortTasksForDay(a, b)),
    [filteredTasks, now.dateKey],
  )

  const tasksByDate = useMemo(() => {
    const map = new Map<string, TaskDisplayItem[]>()
    for (const task of filteredTasks) {
      if (!task.dueDate) continue
      const list = map.get(task.dueDate) ?? []
      list.push(task)
      map.set(task.dueDate, list)
    }
    for (const [key, list] of map.entries()) {
      map.set(key, [...list].sort(sortTasksForDay))
    }
    return map
  }, [filteredTasks])

  const somedayTasks = useMemo(
    () =>
      filteredTasks
        .filter((t) => !t.dueDate && !t.completed)
        .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || b.createdAt.localeCompare(a.createdAt)),
    [filteredTasks],
  )

  const pendingListTasks = useMemo(
    () =>
      filteredTasks
        .filter((t) => !t.completed)
        .sort((a, b) => {
          if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
            return a.dueDate.localeCompare(b.dueDate)
          }
          if (a.dueDate && !b.dueDate) return -1
          if (!a.dueDate && b.dueDate) return 1
          return sortTasksForDay(a, b)
        }),
    [filteredTasks],
  )

  const completedTasks = useMemo(
    () =>
      filteredTasks
        .filter((t) => t.completed)
        .sort((a, b) =>
          (b.completedAt ?? b.updatedAt ?? b.createdAt).localeCompare(
            a.completedAt ?? a.updatedAt ?? a.createdAt,
          ),
        ),
    [filteredTasks],
  )

  const syncPill = getSyncPillInfo(syncStatus, pendingSyncCount)

  const handleInlineSubmit = (event: FormEvent<HTMLFormElement>, targetDueDate?: string) => {
    event.preventDefault()
    const clean = inlineDraft.trim()
    if (!clean) return
    onQuickCreateTask({
      title: clean,
      dueDate: targetDueDate,
      priority: 'media',
      completed: false,
    })
    setInlineDraft('')
    setActiveInlineKey(null)
  }

  const renderTaskRow = (
    task: TaskDisplayItem,
    options: { showDate?: boolean; quickMoveTarget?: string; quickMoveLabel?: string } = {},
  ) => {
    const calColor = task.calendarId ? calendarColorMap[task.calendarId] : undefined
    const recurrenceRule = task.effectiveRecurrenceRule ?? task.recurrenceRule ?? null

    return (
      <div className={`td-item${task.completed ? ' is-done' : ''}`} key={task.id}>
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
          className="td-item-body"
          onClick={() => onOpenTaskDetail(task)}
        >
          <span className={`td-item-title${task.completed ? ' done' : ''}`}>
            {calColor && (
              <span
                className="td-cal-dot"
                style={{ backgroundColor: calColor }}
                aria-hidden="true"
              />
            )}
            {task.title}
          </span>

          {(options.showDate || task.dueTime || recurrenceRule || task.priority === 'alta') && (
            <span className="td-item-meta">
              {options.showDate && (
                <span>{formatShortDueDate(task.dueDate, now.dateKey)}</span>
              )}
              {task.dueTime && <span>◷ {formatTime12h(task.dueTime)}</span>}
              {recurrenceRule && <span>↻ {RECURRENCE_SHORT_LABELS[recurrenceRule]}</span>}
              {task.priority === 'alta' && !task.completed && (
                <span className="td-priority-dot" title="Prioridad alta">
                  ● Alta
                </span>
              )}
            </span>
          )}
        </button>

        {!task.completed && options.quickMoveTarget !== undefined && (
          <button
            type="button"
            className="td-shift-btn"
            title={options.quickMoveLabel ?? 'Reprogramar'}
            aria-label={`${options.quickMoveLabel ?? 'Reprogramar'}: ${task.title}`}
            onClick={() => onRescheduleTask(task, options.quickMoveTarget)}
          >
            {options.quickMoveLabel ?? '→'}
          </button>
        )}
      </div>
    )
  }

  return (
    <>
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        actionLabel={meta.actionLabel}
        onAction={() => onCreateTaskScreen(now.dateKey)}
      />

      <div className="tasks-toolbar">
        <div className="tabs tasks-tabs" role="tablist" aria-label="Vista de tareas">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'board'}
            className={viewMode === 'board' ? 'active' : undefined}
            onClick={() => setViewMode('board')}
          >
            Por días
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'pending'}
            className={viewMode === 'pending' ? 'active' : undefined}
            onClick={() => setViewMode('pending')}
          >
            Pendientes ({pendingListTasks.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'completed'}
            className={viewMode === 'completed' ? 'active' : undefined}
            onClick={() => setViewMode('completed')}
          >
            Completadas ({completedTasks.length})
          </button>
        </div>

        <button
          type="button"
          className={`sync-pill sync-pill--${syncPill.tone}`}
          onClick={onSyncNow}
          disabled={syncStatus === 'local_only' || syncStatus === 'offline' || syncStatus === 'syncing'}
          title="Estado de sincronización de tareas con Supabase"
        >
          <span className="sync-pill-dot" aria-hidden="true" />
          {syncPill.label}
        </button>
      </div>

      {viewMode === 'board' && (
        <div className="tasks-board-layout">
          {overdueTasks.length > 0 && (
            <section className="card td-overdue-card" aria-label="Tareas atrasadas">
              <div className="td-section-head">
                <div>
                  <h2 className="td-section-title">Atrasadas ({overdueTasks.length})</h2>
                  <p className="task-meta">Pendientes de fechas anteriores</p>
                </div>
                <button
                  type="button"
                  className="secondary td-bulk-btn"
                  onClick={() => {
                    for (const t of overdueTasks) {
                      onRescheduleTask(t, now.dateKey)
                    }
                  }}
                >
                  Mover todas a hoy
                </button>
              </div>
              <div className="td-list">
                {overdueTasks.map((task) =>
                  renderTaskRow(task, {
                    showDate: true,
                    quickMoveTarget: now.dateKey,
                    quickMoveLabel: 'Hoy',
                  }),
                )}
              </div>
            </section>
          )}

          <div className="td-board-nav">
            <div className="td-board-nav-left">
              <span className="td-board-range">
                {formatShortDueDate(boardDays[0].dateKey, now.dateKey)} –{' '}
                {formatShortDueDate(boardDays[boardDays.length - 1].dateKey, now.dateKey)}
              </span>
            </div>
            <div className="cal-nav-group">
              <button
                type="button"
                className="iconbtn"
                aria-label="Días anteriores"
                onClick={() => setBoardOffsetDays((d) => d - 5)}
              >
                ‹
              </button>
              <button
                type="button"
                className={`cal-today-btn${boardOffsetDays === 0 ? ' is-today' : ''}`}
                onClick={() => setBoardOffsetDays(0)}
              >
                Hoy
              </button>
              <button
                type="button"
                className="iconbtn"
                aria-label="Próximos días"
                onClick={() => setBoardOffsetDays((d) => d + 5)}
              >
                ›
              </button>
            </div>
          </div>

          <div className="td-days-grid" role="region" aria-label="Tareas organizadas por día">
            {boardDays.map((day) => {
              const header = formatDayColumnHeaderEs(day.dateKey, now.dateKey)
              const dayTasks = tasksByDate.get(day.dateKey) ?? []
              const pendingInDay = dayTasks.filter((t) => !t.completed).length
              const nextDayKey = addDays(day.dateKey, 1)
              const inlineKey = `day:${day.dateKey}`

              return (
                <section
                  key={day.dateKey}
                  className={`card td-day-col${header.isToday ? ' is-today' : ''}`}
                >
                  <div className="td-day-head">
                    <div>
                      <h2 className="td-day-title">{header.title}</h2>
                      <div className="td-day-sub">{header.subtitle}</div>
                    </div>
                    <div className="td-day-head-right">
                      {pendingInDay > 0 && <span className="badge">{pendingInDay}</span>}
                      <button
                        type="button"
                        className="td-day-fulladd"
                        title={`Nueva tarea detallada para ${header.title}`}
                        aria-label={`Crear tarea detallada para ${header.title}`}
                        onClick={() => onCreateTaskScreen(day.dateKey)}
                      >
                        ＋
                      </button>
                    </div>
                  </div>

                  <div className="td-list">
                    {dayTasks.length > 0 ? (
                      dayTasks.map((task) =>
                        renderTaskRow(task, {
                          quickMoveTarget: nextDayKey,
                          quickMoveLabel: '→',
                        }),
                      )
                    ) : (
                      <div className="td-day-empty">Libre</div>
                    )}
                  </div>

                  {activeInlineKey === inlineKey ? (
                    <form
                      className="td-inline-form"
                      onSubmit={(e) => handleInlineSubmit(e, day.dateKey)}
                    >
                      <input
                        type="text"
                        value={inlineDraft}
                        onChange={(e) => setInlineDraft(e.target.value)}
                        placeholder="Escribir tarea y pulsar Enter…"
                        autoFocus
                      />
                      <div className="td-inline-actions">
                        <button type="submit" className="primary td-inline-save">
                          Añadir
                        </button>
                        <button
                          type="button"
                          className="ghost-btn"
                          onClick={() => {
                            setActiveInlineKey(null)
                            setInlineDraft('')
                          }}
                        >
                          Cancelar
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      className="td-quick-add"
                      onClick={() => {
                        setActiveInlineKey(inlineKey)
                        setInlineDraft('')
                      }}
                    >
                      ＋ Añadir rápida
                    </button>
                  )}
                </section>
              )
            })}
          </div>

          <section className="card td-someday-card" aria-label="Algún día">
            <div className="td-section-head">
              <div>
                <h2 className="td-section-title">Algún día</h2>
                <p className="task-meta">
                  Tareas sin fecha fija ({somedayTasks.length})
                </p>
              </div>
              <button
                type="button"
                className="secondary td-bulk-btn"
                onClick={() => onCreateTaskScreen('')}
              >
                ＋ Detallada
              </button>
            </div>

            {somedayTasks.length > 0 ? (
              <div className="td-someday-grid">
                {somedayTasks.map((task) =>
                  renderTaskRow(task, {
                    quickMoveTarget: now.dateKey,
                    quickMoveLabel: 'Hoy',
                  }),
                )}
              </div>
            ) : (
              <p className="td-day-empty">
                No tienes tareas pendientes en «Algún día».
              </p>
            )}

            {activeInlineKey === 'someday' ? (
              <form
                className="td-inline-form td-inline-form--wide"
                onSubmit={(e) => handleInlineSubmit(e, undefined)}
              >
                <input
                  type="text"
                  value={inlineDraft}
                  onChange={(e) => setInlineDraft(e.target.value)}
                  placeholder="Añadir idea o tarea sin fecha…"
                  autoFocus
                />
                <div className="td-inline-actions">
                  <button type="submit" className="primary td-inline-save">
                    Añadir
                  </button>
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={() => {
                      setActiveInlineKey(null)
                      setInlineDraft('')
                    }}
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                className="td-quick-add"
                onClick={() => {
                  setActiveInlineKey('someday')
                  setInlineDraft('')
                }}
              >
                ＋ Añadir a «Algún día»
              </button>
            )}
          </section>

          {completedTasks.length > 0 && (
            <section className="card td-completed-card" aria-label="Completadas">
              <button
                type="button"
                className="task-expand-toggle"
                aria-expanded={showCompletedDrawer}
                onClick={() => setShowCompletedDrawer((v) => !v)}
              >
                <span>Completadas ({completedTasks.length})</span>
                <span className="task-meta">
                  {showCompletedDrawer ? 'Ocultar ▲' : 'Mostrar ▼'}
                </span>
              </button>

              {showCompletedDrawer && (
                <div className="td-list" style={{ marginTop: 10 }}>
                  {completedTasks.slice(0, 40).map((task) =>
                    renderTaskRow(task, { showDate: true }),
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {viewMode === 'pending' && (
        <section className="card narrow" aria-label="Tareas pendientes">
          {pendingListTasks.length > 0 ? (
            <div className="td-list">
              {pendingListTasks.map((task) => (
                <div className="td-list-row" key={task.id}>
                  {renderTaskRow(task, { showDate: true })}
                  <span className={`priority priority--${task.priority}`}>
                    {PRIORITY_LABEL[task.priority]}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty">
              <strong>
                {normalizedQuery ? 'Sin tareas que coincidan' : 'No tienes tareas pendientes'}
              </strong>
              {normalizedQuery
                ? 'Prueba con otro término en el buscador.'
                : 'Crea una nueva tarea para organizar tu semana.'}
            </div>
          )}

          <button
            type="button"
            className="quick"
            onClick={() => onCreateTaskScreen(now.dateKey)}
          >
            ＋ Crear tarea
          </button>
        </section>
      )}

      {viewMode === 'completed' && (
        <section className="card narrow" aria-label="Tareas completadas">
          {completedTasks.length > 0 ? (
            <div className="td-list">
              {completedTasks.map((task) => renderTaskRow(task, { showDate: true }))}
            </div>
          ) : (
            <div className="empty">
              <strong>Aún no hay tareas completadas</strong>
              Las tareas y ocurrencias recurrentes que completes aparecerán aquí como historial.
            </div>
          )}
        </section>
      )}
    </>
  )
}
