import { useMemo, useState } from 'react'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { PAGE_META } from '../data/mockData'
import type { TaskFilter, TaskItem, TaskPriority } from '../types/agenda'
import type { BogotaNow } from '../utils/dateTime'
import { formatShortDueDate } from '../utils/dateTime'

interface TasksPageProps {
  tasks: TaskItem[]
  now: BogotaNow
  searchQuery: string
  onToggleTask: (id: string) => void
  onCreateTask: () => void
  onEditTask: (task: TaskItem) => void
  onDeleteTask: (id: string) => void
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

export function TasksPage({
  tasks,
  now,
  searchQuery,
  onToggleTask,
  onCreateTask,
  onEditTask,
  onDeleteTask,
}: TasksPageProps) {
  const meta = PAGE_META.tasks
  const [filter, setFilter] = useState<TaskFilter>('all')

  const pendingCount = tasks.filter((task) => !task.completed).length
  const completedCount = tasks.length - pendingCount

  const visibleTasks = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()

    return tasks
      .filter((task) => {
        if (filter === 'pending' && task.completed) return false
        if (filter === 'completed' && !task.completed) return false
        if (query && !task.title.toLowerCase().includes(query)) return false
        return true
      })
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1
        if (PRIORITY_RANK[a.priority] !== PRIORITY_RANK[b.priority]) {
          return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
        }
        if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
          return a.dueDate.localeCompare(b.dueDate)
        }
        if (a.dueDate && !b.dueDate) return -1
        if (!a.dueDate && b.dueDate) return 1
        return b.createdAt.localeCompare(a.createdAt)
      })
  }, [tasks, filter, searchQuery])

  return (
    <>
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        actionLabel={meta.actionLabel}
        onAction={onCreateTask}
      />

      <div className="tabs" role="tablist" aria-label="Filtrar tareas">
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'all'}
          className={filter === 'all' ? 'active' : undefined}
          onClick={() => setFilter('all')}
        >
          Todas ({tasks.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'pending'}
          className={filter === 'pending' ? 'active' : undefined}
          onClick={() => setFilter('pending')}
        >
          Pendientes ({pendingCount})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'completed'}
          className={filter === 'completed' ? 'active' : undefined}
          onClick={() => setFilter('completed')}
        >
          Completadas ({completedCount})
        </button>
      </div>

      <Card narrow>
        {visibleTasks.length > 0 ? (
          <div>
            {visibleTasks.map((task) => (
              <div className="task" key={task.id}>
                <button
                  type="button"
                  className={`check${task.completed ? ' done' : ''}`}
                  aria-pressed={task.completed}
                  aria-label={`Marcar tarea: ${task.title}`}
                  onClick={() => onToggleTask(task.id)}
                >
                  {task.completed ? '✓' : ''}
                </button>

                <button
                  type="button"
                  className="task-text task-row-btn"
                  onClick={() => onEditTask(task)}
                >
                  <div className={`task-title${task.completed ? ' done' : ''}`}>
                    {task.title}
                  </div>
                  <div className="task-meta">
                    {formatShortDueDate(task.dueDate, now.dateKey)}
                  </div>
                </button>

                <span className={`priority priority--${task.priority}`}>
                  {PRIORITY_LABEL[task.priority]}
                </span>

                <div className="row-actions">
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={() => onEditTask(task)}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    className="ghost-btn ghost-btn--danger"
                    aria-label={`Eliminar tarea: ${task.title}`}
                    onClick={() => onDeleteTask(task.id)}
                  >
                    Eliminar
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">
            <strong>
              {searchQuery.trim()
                ? 'Sin tareas que coincidan'
                : filter === 'completed'
                  ? 'Aún no hay tareas completadas'
                  : 'No tienes tareas pendientes'}
            </strong>
            {searchQuery.trim()
              ? 'Prueba con otro término en el buscador.'
              : 'Crea una nueva tarea para organizar tu día.'}
          </div>
        )}

        <button type="button" className="quick" onClick={onCreateTask}>
          ＋ Añadir una tarea
        </button>
      </Card>
    </>
  )
}
