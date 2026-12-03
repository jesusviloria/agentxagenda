import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Card } from '../components/ui/Card'
import { Modal } from '../components/ui/Modal'
import { PageHeader } from '../components/ui/PageHeader'
import { PAGE_META } from '../data/mockData'
import {
  computeProjectMetrics,
  PROJECT_COLOR_PALETTE,
  PROJECT_STATUS_LABELS,
} from '../services/repositories/projectsRepository'
import type {
  ProjectInput,
  ProjectItem,
  ProjectStatus,
  TaskDisplayItem,
  TaskItem,
  TaskPriority,
} from '../types/agenda'
import type { BogotaNow } from '../utils/dateTime'
import { formatShortDueDate, formatTime12h } from '../utils/dateTime'

interface ProjectsPageProps {
  projects: ProjectItem[]
  tasks: TaskItem[]
  now: BogotaNow
  selectedProjectId: string | null
  onSelectProject: (projectId: string | null) => void
  onAddProject: (input: ProjectInput) => ProjectItem
  onUpdateProject: (id: string, patch: Partial<ProjectInput>) => ProjectItem | null
  onDeleteProject: (id: string) => void
  onCreateTaskForProject: (projectId: string) => void
  onOpenTaskDetail: (task: TaskDisplayItem) => void
  onToggleTask: (task: TaskDisplayItem) => void
  onSetNextAction: (projectId: string, taskId: string | null) => void
}

const STATUS_OPTIONS: ProjectStatus[] = ['active', 'paused', 'completed']

const PRIORITY_LABEL: Record<TaskPriority, string> = {
  alta: 'Alta',
  media: 'Media',
  baja: 'Baja',
}

interface ProjectFormModalProps {
  isOpen: boolean
  initialProject: ProjectItem | null
  defaultParentId: string | null
  topLevelProjects: ProjectItem[]
  onClose: () => void
  onSave: (input: ProjectInput) => void
}

function ProjectFormContent({
  initialProject,
  defaultParentId,
  topLevelProjects,
  onClose,
  onSave,
}: Omit<ProjectFormModalProps, 'isOpen'>) {
  const [name, setName] = useState(initialProject?.name ?? '')
  const [status, setStatus] = useState<ProjectStatus>(initialProject?.status ?? 'active')
  const [parentProjectId, setParentProjectId] = useState<string>(
    initialProject?.parentProjectId ?? defaultParentId ?? '',
  )
  const [goal, setGoal] = useState(initialProject?.goal ?? '')
  const [description, setDescription] = useState(initialProject?.description ?? '')
  const [notes, setNotes] = useState(initialProject?.notes ?? '')
  const [color, setColor] = useState(initialProject?.color ?? PROJECT_COLOR_PALETTE[0])
  const [error, setError] = useState('')

  const availableParents = topLevelProjects.filter((p) => p.id !== initialProject?.id)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) {
      setError('Escribe un nombre para el proyecto.')
      return
    }
    onSave({
      name: cleanName,
      status,
      parentProjectId: parentProjectId || null,
      goal: goal.trim() || undefined,
      description: description.trim() || undefined,
      notes: notes.trim() || undefined,
      color,
    })
    onClose()
  }

  return (
    <form className="modal-form" onSubmit={handleSubmit}>
      <div className="modal-form-body">
        {error && <p className="form-error">{error}</p>}

        <div className="field">
          <label htmlFor="proj-form-name">Nombre del proyecto</label>
          <input
            id="proj-form-name"
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (error) setError('')
            }}
            placeholder="Ej. Nuevo cliente o iniciativa"
            required
          />
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="proj-form-status">Estado</label>
            <select
              id="proj-form-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as ProjectStatus)}
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {PROJECT_STATUS_LABELS[opt]}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="proj-form-parent">Proyecto contenedor (opcional)</label>
            <select
              id="proj-form-parent"
              value={parentProjectId}
              onChange={(e) => setParentProjectId(e.target.value)}
            >
              <option value="">Proyecto principal</option>
              {availableParents.map((parent) => (
                <option key={parent.id} value={parent.id}>
                  {parent.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <label htmlFor="proj-form-goal">Objetivo (opcional)</label>
          <input
            id="proj-form-goal"
            type="text"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="¿Qué resultado define el éxito de este proyecto?"
          />
        </div>

        <div className="field">
          <label htmlFor="proj-form-desc">Descripción</label>
          <textarea
            id="proj-form-desc"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Contexto general del proyecto…"
          />
        </div>

        <div className="field">
          <label htmlFor="proj-form-notes">Notas</label>
          <textarea
            id="proj-form-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Acuerdos, links o notas de seguimiento…"
          />
        </div>

        <div className="field" style={{ marginBottom: 4 }}>
          <label>Color identificador</label>
          <div className="color-swatches">
            {PROJECT_COLOR_PALETTE.map((swatch) => (
              <button
                key={swatch}
                type="button"
                className={`color-swatch${color === swatch ? ' active' : ''}`}
                style={{ backgroundColor: swatch }}
                aria-label={`Color ${swatch}`}
                onClick={() => setColor(swatch)}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="modal-actions modal-actions--sticky">
        <button type="button" className="secondary" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="primary">
          {initialProject ? 'Guardar cambios' : 'Crear proyecto'}
        </button>
      </div>
    </form>
  )
}

export function ProjectsPage({
  projects,
  tasks,
  now,
  selectedProjectId,
  onSelectProject,
  onAddProject,
  onUpdateProject,
  onDeleteProject,
  onCreateTaskForProject,
  onOpenTaskDetail,
  onToggleTask,
  onSetNextAction,
}: ProjectsPageProps) {
  const meta = PAGE_META.projects
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all')
  const [modalState, setModalState] = useState<{
    isOpen: boolean
    editing: ProjectItem | null
    defaultParentId: string | null
  }>({ isOpen: false, editing: null, defaultParentId: null })
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const showFeedback = (msg: string) => {
    setFeedback(msg)
    window.setTimeout(() => {
      setFeedback((curr) => (curr === msg ? null : curr))
    }, 3200)
  }

  const activeTasks = useMemo(() => tasks.filter((t) => !t.deletedAt), [tasks])

  const topLevelProjects = useMemo(
    () => projects.filter((p) => !p.parentProjectId),
    [projects],
  )

  const childrenByParent = useMemo(() => {
    const map = new Map<string, ProjectItem[]>()
    for (const p of projects) {
      if (!p.parentProjectId) continue
      const list = map.get(p.parentProjectId) ?? []
      list.push(p)
      map.set(p.parentProjectId, list)
    }
    return map
  }, [projects])

  const selectedProject = useMemo(
    () => (selectedProjectId ? (projects.find((p) => p.id === selectedProjectId) ?? null) : null),
    [selectedProjectId, projects],
  )

  const filteredTopProjects = useMemo(() => {
    if (statusFilter === 'all') return topLevelProjects
    return topLevelProjects.filter((p) => p.status === statusFilter)
  }, [topLevelProjects, statusFilter])

  // Vista Detalle de Proyecto
  if (selectedProject) {
    const parentProject = selectedProject.parentProjectId
      ? (projects.find((p) => p.id === selectedProject.parentProjectId) ?? null)
      : null
    const childProjects = childrenByParent.get(selectedProject.id) ?? []
    const childIds = childProjects.map((c) => c.id)

    const metrics = computeProjectMetrics(selectedProject.id, activeTasks, childIds)
    const directTasks = activeTasks.filter((t) => t.projectId === selectedProject.id)
    const pendingDirect = directTasks.filter((t) => !t.completed)
    const completedDirect = directTasks.filter((t) => t.completed)
    const priorityPending = pendingDirect.filter((t) => t.priority === 'alta')
    const directNextAction = pendingDirect.find((t) => t.isNextAction) ?? null

    return (
      <section className="mod-screen" aria-label={`Proyecto ${selectedProject.name}`}>
        <div className="task-screen-topbar">
          <button
            type="button"
            className="secondary task-back-btn"
            onClick={() => {
              setConfirmDeleteId(null)
              onSelectProject(parentProject ? parentProject.id : null)
            }}
          >
            ← {parentProject ? parentProject.name : 'Proyectos'}
          </button>

          <div className="task-screen-actions">
            <button
              type="button"
              className="secondary"
              onClick={() =>
                setModalState({
                  isOpen: true,
                  editing: selectedProject,
                  defaultParentId: selectedProject.parentProjectId ?? null,
                })
              }
            >
              Editar
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => onCreateTaskForProject(selectedProject.id)}
            >
              ＋ Nueva tarea
            </button>
          </div>
        </div>

        {feedback && (
          <div className="notice-bar" role="status">
            <span>{feedback}</span>
          </div>
        )}

        {/* 1. Información general e indicadores de avance */}
        <div className="card mod-hero-card">
          <div className="mod-hero-head">
            <div className="mod-hero-title-group">
              <div className="mod-badges-row">
                <span
                  className="calendar-select-dot"
                  style={{ backgroundColor: selectedProject.color ?? '#7D987C' }}
                  aria-hidden="true"
                />
                <span className={`proj-status-pill proj-status-pill--${selectedProject.status}`}>
                  {PROJECT_STATUS_LABELS[selectedProject.status]}
                </span>
                {parentProject && <span className="tag">{parentProject.name}</span>}
              </div>
              <h1 className="mod-detail-title">{selectedProject.name}</h1>
              {selectedProject.description && (
                <p className="mod-detail-subtitle">{selectedProject.description}</p>
              )}
            </div>

            <div className="mod-kpi-row">
              <div className="mod-kpi-box">
                <span className="mod-kpi-label">Pendientes</span>
                <strong>{metrics.pendingTasks}</strong>
              </div>
              <div className="mod-kpi-box">
                <span className="mod-kpi-label">Prioritarias</span>
                <strong>{metrics.priorityPendingTasks}</strong>
              </div>
              <div className="mod-kpi-box">
                <span className="mod-kpi-label">Avance</span>
                <strong>{metrics.progressPercent}%</strong>
              </div>
            </div>
          </div>

          <div className="progress" aria-label={`Progreso ${metrics.progressPercent}%`}>
            <span style={{ width: `${metrics.progressPercent}%` }} />
          </div>
        </div>

        {/* 2. Subproyectos (para contenedores como AGENTX Business) */}
        {childProjects.length > 0 && (
          <Card
            title="Proyectos de clientes"
            badge={`${childProjects.length}`}
            headerAction={
              <button
                type="button"
                className="secondary today-add-event-btn"
                onClick={() =>
                  setModalState({
                    isOpen: true,
                    editing: null,
                    defaultParentId: selectedProject.id,
                  })
                }
              >
                ＋ Subproyecto
              </button>
            }
          >
            <div className="proj-children-grid">
              {childProjects.map((child) => {
                const cm = computeProjectMetrics(child.id, activeTasks)
                return (
                  <button
                    key={child.id}
                    type="button"
                    className="proj-child-card"
                    onClick={() => onSelectProject(child.id)}
                  >
                    <div className="proj-card-top">
                      <span className="proj-card-name-row">
                        <span
                          className="calendar-select-dot"
                          style={{ backgroundColor: child.color ?? '#7D987C' }}
                          aria-hidden="true"
                        />
                        <strong>{child.name}</strong>
                      </span>
                      <span className={`proj-status-pill proj-status-pill--${child.status}`}>
                        {PROJECT_STATUS_LABELS[child.status]}
                      </span>
                    </div>

                    <div className="proj-next-line">
                      <span className="proj-next-label">Siguiente acción:</span>
                      <span>{cm.nextAction ? cm.nextAction.title : 'Sin definir'}</span>
                    </div>

                    <div className="proj-card-stats">
                      <span>{cm.pendingTasks} pendientes</span>
                      <span>{cm.progressPercent}%</span>
                    </div>
                  </button>
                )
              })}
            </div>
          </Card>
        )}

        {/* 3. Siguiente acción destacada */}
        <Card title="Siguiente acción" badge={directNextAction ? 'Activa' : 'Por elegir'}>
          {directNextAction ? (
            <div className="proj-next-action-spotlight">
              <button
                type="button"
                className={`check check--lg${directNextAction.completed ? ' done' : ''}`}
                aria-label={`Completar siguiente acción: ${directNextAction.title}`}
                onClick={() => {
                  onToggleTask(directNextAction)
                  showFeedback('Siguiente acción completada. Elige la próxima cuando estés listo.')
                }}
              >
                {directNextAction.completed ? '✓' : ''}
              </button>

              <button
                type="button"
                className="task-text task-row-btn"
                onClick={() => onOpenTaskDetail(directNextAction)}
              >
                <div className="task-title">{directNextAction.title}</div>
                <div className="task-meta">
                  {directNextAction.dueDate
                    ? `${formatShortDueDate(directNextAction.dueDate, now.dateKey)}${directNextAction.dueTime ? ` · ${formatTime12h(directNextAction.dueTime)}` : ''}`
                    : 'Sin fecha asignada'}
                  {' · '}Prioridad {PRIORITY_LABEL[directNextAction.priority]}
                </div>
              </button>

              <button
                type="button"
                className="ghost-btn"
                onClick={() => onSetNextAction(selectedProject.id, null)}
              >
                Quitar
              </button>
            </div>
          ) : pendingDirect.length > 0 ? (
            <div className="proj-choose-next-box">
              <p className="mod-helper-text">
                Este proyecto no tiene una siguiente acción seleccionada. Elige cuál tarea pendiente
                quieres destacar:
              </p>
              <div className="proj-choose-next-list">
                {pendingDirect.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    className="proj-choose-next-item"
                    onClick={() => {
                      onSetNextAction(selectedProject.id, task.id)
                      showFeedback(`Siguiente acción actualizada: ${task.title}`)
                    }}
                  >
                    <span>★ {task.title}</span>
                    <span className="tag">Elegir</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="empty" style={{ padding: '22px 12px' }}>
              <strong>Sin tareas pendientes en este proyecto</strong>
              Crea una tarea para definir el siguiente paso concreto.
            </div>
          )}
        </Card>

        <div className="grid">
          <div className="stack">
            {/* 4. Tareas prioritarias pendientes */}
            {priorityPending.length > 0 && (
              <Card title="Prioritarias pendientes" badge={`${priorityPending.length}`}>
                {priorityPending.map((task) => (
                  <div className="task" key={task.id}>
                    <button
                      type="button"
                      className={`check${task.completed ? ' done' : ''}`}
                      aria-label={`Completar tarea: ${task.title}`}
                      onClick={() => onToggleTask(task)}
                    />
                    <button
                      type="button"
                      className="task-text task-row-btn"
                      onClick={() => onOpenTaskDetail(task)}
                    >
                      <div className="task-title">{task.title}</div>
                      <div className="task-meta">
                        {task.dueDate
                          ? formatShortDueDate(task.dueDate, now.dateKey)
                          : 'Sin fecha'}
                        {task.isNextAction ? ' · ★ Siguiente acción' : ''}
                      </div>
                    </button>
                    <span className="priority priority--alta">Alta</span>
                  </div>
                ))}
              </Card>
            )}

            {/* 5. Todas las tareas del proyecto */}
            <Card
              title="Tareas del proyecto"
              badge={`${pendingDirect.length} pendientes`}
              headerAction={
                <button
                  type="button"
                  className="secondary today-add-event-btn"
                  onClick={() => onCreateTaskForProject(selectedProject.id)}
                >
                  ＋ Tarea
                </button>
              }
            >
              {pendingDirect.length > 0 ? (
                pendingDirect.map((task) => (
                  <div className="task" key={task.id}>
                    <button
                      type="button"
                      className={`check${task.completed ? ' done' : ''}`}
                      aria-label={`Completar tarea: ${task.title}`}
                      onClick={() => onToggleTask(task)}
                    />

                    <button
                      type="button"
                      className="task-text task-row-btn"
                      onClick={() => onOpenTaskDetail(task)}
                    >
                      <div className="task-title">{task.title}</div>
                      <div className="task-meta">
                        {task.dueDate
                          ? `${formatShortDueDate(task.dueDate, now.dateKey)}${task.dueTime ? ` · ${formatTime12h(task.dueTime)}` : ''}`
                          : 'Sin fecha'}
                        {task.isNextAction ? ' · ★ Siguiente acción' : ''}
                      </div>
                    </button>

                    <div className="row-actions">
                      {!task.isNextAction && (
                        <button
                          type="button"
                          className="ghost-btn"
                          title="Marcar como siguiente acción"
                          onClick={() => {
                            onSetNextAction(selectedProject.id, task.id)
                            showFeedback('Siguiente acción actualizada.')
                          }}
                        >
                          ★ Siguiente
                        </button>
                      )}
                      <span className={`priority priority--${task.priority}`}>
                        {PRIORITY_LABEL[task.priority]}
                      </span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="empty" style={{ padding: '24px 12px' }}>
                  <strong>Todo al día</strong>
                  No hay tareas pendientes directamente en este proyecto.
                </div>
              )}

              <button
                type="button"
                className="quick"
                onClick={() => onCreateTaskForProject(selectedProject.id)}
              >
                ＋ Añadir tarea a {selectedProject.name}
              </button>
            </Card>

            {/* 6. Tareas completadas */}
            {completedDirect.length > 0 && (
              <Card title="Tareas completadas" badge={`${completedDirect.length}`}>
                {completedDirect.map((task) => (
                  <div className="task" key={task.id}>
                    <button
                      type="button"
                      className="check done"
                      aria-label={`Reabrir tarea: ${task.title}`}
                      onClick={() => onToggleTask(task)}
                    >
                      ✓
                    </button>
                    <button
                      type="button"
                      className="task-text task-row-btn"
                      onClick={() => onOpenTaskDetail(task)}
                    >
                      <div className="task-title done">{task.title}</div>
                      <div className="task-meta">
                        {task.dueDate ? formatShortDueDate(task.dueDate, now.dateKey) : 'Sin fecha'}
                      </div>
                    </button>
                  </div>
                ))}
              </Card>
            )}
          </div>

          <div className="stack">
            {/* 7. Objetivo y notas del proyecto */}
            <Card
              title="Objetivo y notas"
              headerAction={
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() =>
                    setModalState({
                      isOpen: true,
                      editing: selectedProject,
                      defaultParentId: selectedProject.parentProjectId ?? null,
                    })
                  }
                >
                  Editar
                </button>
              }
            >
              <div className="proj-notes-block">
                <span className="task-detail-label">Objetivo</span>
                <p className="proj-notes-text">
                  {selectedProject.goal || 'Sin objetivo definido todavía.'}
                </p>
              </div>

              <div className="proj-notes-block">
                <span className="task-detail-label">Notas</span>
                <p className="proj-notes-text">
                  {selectedProject.notes || 'Agrega notas, decisiones o enlaces clave al editar el proyecto.'}
                </p>
              </div>
            </Card>

            {/* Zona de acciones de proyecto */}
            <Card title="Gestión del proyecto">
              <div className="proj-status-quick-row">
                {STATUS_OPTIONS.map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`pill-btn${selectedProject.status === st ? ' active' : ''}`}
                    onClick={() => {
                      onUpdateProject(selectedProject.id, { status: st })
                      showFeedback(`Estado cambiado a ${PROJECT_STATUS_LABELS[st]}.`)
                    }}
                  >
                    {PROJECT_STATUS_LABELS[st]}
                  </button>
                ))}
              </div>

              {confirmDeleteId === selectedProject.id ? (
                <div className="cal-delete-confirm" role="alert" style={{ marginTop: 14 }}>
                  <p>
                    ¿Eliminar «{selectedProject.name}»? Sus tareas permanecerán seguras en el módulo
                    Tareas.
                  </p>
                  <div className="cal-manager-form-actions">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      className="danger-btn"
                      onClick={() => {
                        const targetId = selectedProject.id
                        setConfirmDeleteId(null)
                        onDeleteProject(targetId)
                        onSelectProject(parentProject ? parentProject.id : null)
                      }}
                    >
                      Sí, eliminar
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="ghost-btn ghost-btn--danger"
                  style={{ marginTop: 14, paddingLeft: 0 }}
                  onClick={() => setConfirmDeleteId(selectedProject.id)}
                >
                  Eliminar proyecto
                </button>
              )}
            </Card>
          </div>
        </div>

        <Modal
          isOpen={modalState.isOpen}
          title={modalState.editing ? 'Editar proyecto' : 'Nuevo proyecto'}
          onClose={() => setModalState({ isOpen: false, editing: null, defaultParentId: null })}
        >
          {modalState.isOpen && (
            <ProjectFormContent
              initialProject={modalState.editing}
              defaultParentId={modalState.defaultParentId}
              topLevelProjects={topLevelProjects}
              onClose={() =>
                setModalState({ isOpen: false, editing: null, defaultParentId: null })
              }
              onSave={(input) => {
                if (modalState.editing) {
                  onUpdateProject(modalState.editing.id, input)
                  showFeedback('Proyecto actualizado.')
                } else {
                  const created = onAddProject(input)
                  showFeedback(`Proyecto «${created.name}» creado.`)
                }
              }}
            />
          )}
        </Modal>
      </section>
    )
  }

  // Vista Principal de Proyectos
  return (
    <section className="mod-screen" aria-label="Proyectos">
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        actionLabel={meta.actionLabel}
        onAction={() => setModalState({ isOpen: true, editing: null, defaultParentId: null })}
      />

      {feedback && (
        <div className="notice-bar" role="status">
          <span>{feedback}</span>
        </div>
      )}

      <div className="tabs" role="tablist" aria-label="Filtrar proyectos por estado">
        <button
          type="button"
          role="tab"
          aria-selected={statusFilter === 'all'}
          className={statusFilter === 'all' ? 'active' : undefined}
          onClick={() => setStatusFilter('all')}
        >
          Todos ({topLevelProjects.length})
        </button>
        {STATUS_OPTIONS.map((st) => (
          <button
            key={st}
            type="button"
            role="tab"
            aria-selected={statusFilter === st}
            className={statusFilter === st ? 'active' : undefined}
            onClick={() => setStatusFilter(st)}
          >
            {PROJECT_STATUS_LABELS[st]}
          </button>
        ))}
      </div>

      {filteredTopProjects.length > 0 ? (
        <div className="proj-grid">
          {filteredTopProjects.map((project) => {
            const childProjects = childrenByParent.get(project.id) ?? []
            const childIds = childProjects.map((c) => c.id)
            const metrics = computeProjectMetrics(project.id, activeTasks, childIds)

            return (
              <div
                key={project.id}
                className={`card proj-card${childProjects.length > 0 ? ' proj-card--container' : ''}`}
              >
                <div
                  className="proj-card-clickable"
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectProject(project.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelectProject(project.id)
                    }
                  }}
                >
                  <div className="proj-card-top">
                    <div className="proj-card-name-row">
                      <span
                        className="calendar-select-dot"
                        style={{ backgroundColor: project.color ?? '#7D987C' }}
                        aria-hidden="true"
                      />
                      <h2 className="proj-card-title">{project.name}</h2>
                    </div>
                    <span className={`proj-status-pill proj-status-pill--${project.status}`}>
                      {PROJECT_STATUS_LABELS[project.status]}
                    </span>
                  </div>

                  {project.goal && <p className="proj-card-goal">{project.goal}</p>}

                  <div className="proj-next-line">
                    <span className="proj-next-label">Siguiente acción</span>
                    <span className={metrics.nextAction ? 'proj-next-value' : 'proj-next-empty'}>
                      {metrics.nextAction
                        ? metrics.nextAction.title
                        : metrics.pendingTasks > 0
                          ? 'Sin definir — toca para elegir'
                          : 'Sin pendientes'}
                    </span>
                  </div>

                  <div className="proj-card-stats">
                    <span>
                      <strong>{metrics.pendingTasks}</strong>{' '}
                      {metrics.pendingTasks === 1 ? 'pendiente' : 'pendientes'}
                    </span>
                    <span>
                      <strong>{metrics.priorityPendingTasks}</strong>{' '}
                      {metrics.priorityPendingTasks === 1 ? 'prioritaria' : 'prioritarias'}
                    </span>
                    <span>
                      <strong>{metrics.progressPercent}%</strong> avance
                    </span>
                  </div>

                  <div className="progress" aria-label={`Avance ${metrics.progressPercent}%`}>
                    <span style={{ width: `${metrics.progressPercent}%` }} />
                  </div>
                </div>

                {childProjects.length > 0 && (
                  <div className="proj-sublist" aria-label={`Clientes de ${project.name}`}>
                    <div className="proj-sublist-head">
                      <span>Clientes ({childProjects.length})</span>
                    </div>
                    <div className="proj-sublist-items">
                      {childProjects.map((child) => {
                        const cm = computeProjectMetrics(child.id, activeTasks)
                        return (
                          <button
                            key={child.id}
                            type="button"
                            className="proj-subitem-btn"
                            onClick={() => onSelectProject(child.id)}
                          >
                            <div className="proj-subitem-main">
                              <span
                                className="calendar-select-dot"
                                style={{ backgroundColor: child.color ?? '#7D987C' }}
                                aria-hidden="true"
                              />
                              <div className="proj-subitem-text">
                                <strong>{child.name}</strong>
                                <span>
                                  {cm.nextAction
                                    ? cm.nextAction.title
                                    : `${cm.pendingTasks} pendientes`}
                                </span>
                              </div>
                            </div>
                            <span className="tag">{cm.pendingTasks} pend.</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <Card>
          <div className="empty">
            <strong>No hay proyectos en este estado</strong>
            Cambia el filtro o crea un nuevo proyecto para empezar.
          </div>
        </Card>
      )}

      <Modal
        isOpen={modalState.isOpen}
        title={modalState.editing ? 'Editar proyecto' : 'Nuevo proyecto'}
        onClose={() => setModalState({ isOpen: false, editing: null, defaultParentId: null })}
      >
        {modalState.isOpen && (
          <ProjectFormContent
            initialProject={modalState.editing}
            defaultParentId={modalState.defaultParentId}
            topLevelProjects={topLevelProjects}
            onClose={() => setModalState({ isOpen: false, editing: null, defaultParentId: null })}
            onSave={(input) => {
              if (modalState.editing) {
                onUpdateProject(modalState.editing.id, input)
                showFeedback('Proyecto actualizado.')
              } else {
                const created = onAddProject(input)
                showFeedback(`Proyecto «${created.name}» creado.`)
              }
            }}
          />
        )}
      </Modal>
    </section>
  )
}
