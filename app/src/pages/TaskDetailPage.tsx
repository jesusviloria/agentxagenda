import { useState } from 'react'
import { DEFAULT_CALENDAR_ID, REMINDER_LEAD_OPTIONS } from '../data/calendars'
import type {
  CalendarCategory,
  ProjectItem,
  TaskDisplayItem,
  TaskEditScope,
  TaskPriority,
} from '../types/agenda'
import {
  addDays,
  formatFullDateEs,
  formatTime12h,
  formatTimestampEs,
} from '../utils/dateTime'
import { formatRecurrenceSummary } from '../utils/recurrence'

interface TaskDetailPageProps {
  task: TaskDisplayItem
  todayKey: string
  calendars: CalendarCategory[]
  projects?: ProjectItem[]
  backLabel: string
  onBack: () => void
  onToggleComplete: (task: TaskDisplayItem) => void
  onEdit: (task: TaskDisplayItem, scope: TaskEditScope) => void
  onReschedule: (task: TaskDisplayItem, nextDueDate: string | undefined) => void
  onSetNextAction?: (projectId: string, taskId: string | null) => void
  onDelete: (task: TaskDisplayItem, scope: TaskEditScope) => void
}

const PRIORITY_LABEL: Record<TaskPriority, string> = {
  alta: 'Alta',
  media: 'Media',
  baja: 'Baja',
}

export function TaskDetailPage({
  task,
  todayKey,
  calendars,
  projects = [],
  backLabel,
  onBack,
  onToggleComplete,
  onEdit,
  onReschedule,
  onSetNextAction,
  onDelete,
}: TaskDetailPageProps) {
  const [pendingAction, setPendingAction] = useState<'none' | 'confirm-delete' | 'choose-edit'>('none')
  const linkedProject = task.projectId
    ? (projects.find((p) => p.id === task.projectId) ?? null)
    : null

  const isPartOfSeries = Boolean(
    task.seriesMasterId || task.parentTaskId || task.effectiveRecurrenceRule || task.recurrenceRule,
  )
  const recurrenceRule = task.effectiveRecurrenceRule ?? task.recurrenceRule ?? null
  const recurrenceEndDate = task.effectiveRecurrenceEndDate ?? task.recurrenceEndDate ?? null

  const calendar =
    calendars.find((c) => c.id === task.calendarId) ??
    calendars.find((c) => c.id === DEFAULT_CALENDAR_ID) ??
    null

  const reminderLabel =
    task.dueDate && task.dueTime && task.reminderMinutesBefore !== null && task.reminderMinutesBefore !== undefined
      ? (REMINDER_LEAD_OPTIONS.find((opt) => opt.value === task.reminderMinutesBefore)?.label ??
        `${task.reminderMinutesBefore} min antes`)
      : null

  const tomorrowKey = addDays(todayKey, 1)
  const nextWeekKey = addDays(todayKey, 7)

  const handleEditClick = () => {
    if (isPartOfSeries) {
      setPendingAction((current) => (current === 'choose-edit' ? 'none' : 'choose-edit'))
    } else {
      onEdit(task, 'single')
    }
  }

  return (
    <section className="task-screen" aria-label="Detalle de tarea">
      <div className="task-screen-topbar">
        <button type="button" className="secondary task-back-btn" onClick={onBack}>
          ← {backLabel}
        </button>

        <div className="task-screen-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => onToggleComplete(task)}
          >
            {task.completed ? 'Reabrir' : 'Completar'}
          </button>
          <button type="button" className="primary" onClick={handleEditClick}>
            Editar
          </button>
        </div>
      </div>

      {pendingAction === 'choose-edit' && (
        <div className="task-inline-panel" role="region" aria-label="Elegir alcance de edición">
          <strong>Esta tarea forma parte de una serie recurrente</strong>
          <p>Elige si quieres editar únicamente esta ocurrencia o actualizar toda la serie.</p>
          <div className="task-inline-panel-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setPendingAction('none')
                onEdit(task, 'single')
              }}
            >
              Solo esta ocurrencia
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setPendingAction('none')
                onEdit(task, 'series')
              }}
            >
              Toda la serie
            </button>
            <button
              type="button"
              className="ghost-btn"
              onClick={() => setPendingAction('none')}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {pendingAction === 'confirm-delete' && (
        <div className="task-inline-panel task-inline-panel--danger" role="alert">
          <strong>
            {isPartOfSeries ? '¿Eliminar esta tarea recurrente?' : '¿Eliminar esta tarea definitivamente?'}
          </strong>
          <p>
            {isPartOfSeries
              ? 'Puedes quitar solo esta fecha o eliminar toda la serie y sus recordatorios futuros.'
              : 'Esta acción eliminará la tarea de tu agenda y cancelará cualquier recordatorio asociado.'}
          </p>
          <div className="task-inline-panel-actions">
            {isPartOfSeries ? (
              <>
                <button
                  type="button"
                  className="danger-btn"
                  onClick={() => onDelete(task, 'single')}
                >
                  Solo esta ocurrencia
                </button>
                <button
                  type="button"
                  className="danger-btn"
                  onClick={() => onDelete(task, 'series')}
                >
                  Toda la serie
                </button>
              </>
            ) : (
              <button
                type="button"
                className="danger-btn"
                onClick={() => onDelete(task, 'single')}
              >
                Sí, eliminar
              </button>
            )}
            <button
              type="button"
              className="secondary"
              onClick={() => setPendingAction('none')}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="card task-detail-card">
        <div className="task-detail-hero">
          <button
            type="button"
            className={`check check--lg${task.completed ? ' done' : ''}`}
            aria-pressed={task.completed}
            aria-label={task.completed ? 'Marcar como pendiente' : 'Marcar como completada'}
            onClick={() => onToggleComplete(task)}
          >
            {task.completed ? '✓' : ''}
          </button>

          <div className="task-detail-heading">
            <div className="task-detail-badges">
              <span className={`priority priority--${task.priority}`}>
                Prioridad {PRIORITY_LABEL[task.priority]}
              </span>
              <span className={`tag${task.completed ? ' tag--done' : ''}`}>
                {task.completed ? 'Completada' : 'Pendiente'}
              </span>
              {task.isNextAction && !task.completed && (
                <span className="tag tag--next-action">★ Siguiente acción</span>
              )}
              {recurrenceRule && (
                <span className="tag">↻ {formatRecurrenceSummary(recurrenceRule, null, todayKey)}</span>
              )}
            </div>
            <h1 className={`task-detail-title${task.completed ? ' done' : ''}`}>{task.title}</h1>
          </div>
        </div>

        {task.description && (
          <div className="task-detail-section">
            <div className="task-detail-label">Notas</div>
            <p className="task-detail-description">{task.description}</p>
          </div>
        )}

        <div className="task-detail-grid">
          <div className="task-meta-card">
            <span className="task-detail-label">Fecha</span>
            <strong>{task.dueDate ? formatFullDateEs(task.dueDate) : 'Algún día (sin fecha)'}</strong>
          </div>

          {task.dueTime && (
            <div className="task-meta-card">
              <span className="task-detail-label">Hora</span>
              <strong>{formatTime12h(task.dueTime)} · Bogotá</strong>
            </div>
          )}

          {calendar && (
            <div className="task-meta-card">
              <span className="task-detail-label">Calendario</span>
              <strong className="task-meta-calendar">
                <span
                  className="calendar-select-dot"
                  style={{ backgroundColor: calendar.color }}
                  aria-hidden="true"
                />
                {calendar.name}
              </strong>
            </div>
          )}

          {recurrenceRule && (
            <div className="task-meta-card">
              <span className="task-detail-label">Repetición</span>
              <strong>{formatRecurrenceSummary(recurrenceRule, recurrenceEndDate, todayKey)}</strong>
            </div>
          )}

          {reminderLabel && (
            <div className="task-meta-card">
              <span className="task-detail-label">Recordatorio</span>
              <strong>{reminderLabel}</strong>
            </div>
          )}

          {linkedProject && (
            <div className="task-meta-card">
              <span className="task-detail-label">Proyecto</span>
              <strong className="task-meta-calendar">
                <span
                  className="calendar-select-dot"
                  style={{ backgroundColor: linkedProject.color ?? '#7D987C' }}
                  aria-hidden="true"
                />
                {linkedProject.name}
              </strong>
              {!task.completed && onSetNextAction && (
                <button
                  type="button"
                  className="ghost-btn"
                  style={{ marginTop: 6, paddingLeft: 0 }}
                  onClick={() =>
                    onSetNextAction(linkedProject.id, task.isNextAction ? null : task.id)
                  }
                >
                  {task.isNextAction
                    ? 'Quitar como siguiente acción'
                    : '★ Marcar como siguiente acción'}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="task-detail-section">
          <div className="task-detail-label">Reprogramar rápido</div>
          <div className="pill-row">
            <button
              type="button"
              className={`pill-btn${task.dueDate === todayKey ? ' active' : ''}`}
              onClick={() => onReschedule(task, todayKey)}
            >
              Hoy
            </button>
            <button
              type="button"
              className={`pill-btn${task.dueDate === tomorrowKey ? ' active' : ''}`}
              onClick={() => onReschedule(task, tomorrowKey)}
            >
              Mañana
            </button>
            <button
              type="button"
              className={`pill-btn${task.dueDate === nextWeekKey ? ' active' : ''}`}
              onClick={() => onReschedule(task, nextWeekKey)}
            >
              En 7 días
            </button>
            {!isPartOfSeries && (
              <button
                type="button"
                className={`pill-btn${!task.dueDate ? ' active' : ''}`}
                onClick={() => onReschedule(task, undefined)}
              >
                Algún día
              </button>
            )}
          </div>
        </div>

        <div className="task-detail-footer">
          <div className="task-detail-timestamps">
            <span>Creada: {formatTimestampEs(task.createdAt)}</span>
            {task.updatedAt && <span>Actualizada: {formatTimestampEs(task.updatedAt)}</span>}
            {task.completed && task.completedAt && (
              <span>Completada: {formatTimestampEs(task.completedAt)}</span>
            )}
          </div>

          <button
            type="button"
            className="danger-btn"
            onClick={() =>
              setPendingAction((current) =>
                current === 'confirm-delete' ? 'none' : 'confirm-delete',
              )
            }
          >
            Eliminar tarea
          </button>
        </div>
      </div>
    </section>
  )
}
