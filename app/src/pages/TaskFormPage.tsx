import { useState } from 'react'
import type { FormEvent } from 'react'
import { DEFAULT_CALENDAR_ID, REMINDER_LEAD_OPTIONS } from '../data/calendars'
import type {
  CalendarCategory,
  ProjectItem,
  TaskDisplayItem,
  TaskEditScope,
  TaskInput,
  TaskPriority,
  TaskRecurrenceRule,
} from '../types/agenda'
import { addDays, formatFullDateEs } from '../utils/dateTime'
import { RECURRENCE_OPTIONS } from '../utils/recurrence'

interface TaskFormPageProps {
  mode: 'create' | 'edit'
  scope: TaskEditScope
  initialTask: TaskDisplayItem | null
  defaultDueDate: string
  defaultDueTime?: string
  defaultPriority: TaskPriority
  defaultCalendarId?: string
  defaultProjectId?: string | null
  defaultTaskReminderMinutes: number
  todayKey: string
  calendars: CalendarCategory[]
  projects?: ProjectItem[]
  backLabel: string
  onCancel: () => void
  onSave: (input: TaskInput) => void
}

const PRIORITIES: Array<{ value: TaskPriority; label: string }> = [
  { value: 'alta', label: 'Alta' },
  { value: 'media', label: 'Media' },
  { value: 'baja', label: 'Baja' },
]

export function TaskFormPage({
  mode,
  scope,
  initialTask,
  defaultDueDate,
  defaultDueTime = '',
  defaultPriority,
  defaultCalendarId,
  defaultProjectId = null,
  defaultTaskReminderMinutes,
  todayKey,
  calendars,
  projects = [],
  backLabel,
  onCancel,
  onSave,
}: TaskFormPageProps) {
  const isEditingSingleOccurrence =
    mode === 'edit' &&
    scope === 'single' &&
    Boolean(initialTask?.parentTaskId || initialTask?.seriesMasterId)

  const initialRecurrence: TaskRecurrenceRule | null =
    mode === 'edit' && scope === 'series'
      ? (initialTask?.effectiveRecurrenceRule ?? initialTask?.recurrenceRule ?? null)
      : mode === 'edit' && !isEditingSingleOccurrence
        ? (initialTask?.recurrenceRule ?? null)
        : null

  const initialRecurrenceEnd: string =
    mode === 'edit' && scope === 'series'
      ? (initialTask?.effectiveRecurrenceEndDate ?? initialTask?.recurrenceEndDate ?? '')
      : mode === 'edit' && !isEditingSingleOccurrence
        ? (initialTask?.recurrenceEndDate ?? '')
        : ''

  const fallbackCalId =
    calendars.find((c) => c.id === 'cal_tasks')?.id ??
    calendars.find((c) => c.id === DEFAULT_CALENDAR_ID)?.id ??
    calendars[0]?.id ??
    DEFAULT_CALENDAR_ID

  const [title, setTitle] = useState(initialTask?.title ?? '')
  const [description, setDescription] = useState(initialTask?.description ?? '')
  const [dueDate, setDueDate] = useState(initialTask?.dueDate ?? defaultDueDate)
  const [dueTime, setDueTime] = useState(initialTask?.dueTime ?? defaultDueTime)
  const [calendarId, setCalendarId] = useState(
    initialTask?.calendarId ?? defaultCalendarId ?? fallbackCalId,
  )
  const initialProjectId = initialTask?.projectId ?? defaultProjectId ?? null
  const [projectId, setProjectId] = useState<string | null>(initialProjectId)
  const [isNextAction, setIsNextAction] = useState<boolean>(Boolean(initialTask?.isNextAction))
  const [priority, setPriority] = useState<TaskPriority>(initialTask?.priority ?? defaultPriority)
  const [completed, setCompleted] = useState(initialTask?.completed ?? false)
  const [recurrenceRule, setRecurrenceRule] = useState<TaskRecurrenceRule | null>(initialRecurrence)
  const [recurrenceEndDate, setRecurrenceEndDate] = useState(initialRecurrenceEnd)
  const [reminderMinutesBefore, setReminderMinutesBefore] = useState<number | null>(
    initialTask?.reminderMinutesBefore ??
      (defaultDueDate && defaultDueTime ? defaultTaskReminderMinutes : null),
  )

  const [showManualDate, setShowManualDate] = useState(
    Boolean(
      (initialTask?.dueDate ?? defaultDueDate) &&
        ![todayKey, addDays(todayKey, 1), addDays(todayKey, 7)].includes(
          initialTask?.dueDate ?? defaultDueDate,
        ),
    ),
  )
  const [showMoreOptions, setShowMoreOptions] = useState(
    Boolean(initialRecurrence || initialTask?.reminderMinutesBefore !== null || initialTask?.dueTime),
  )
  const [error, setError] = useState('')
  const [confirmDiscard, setConfirmDiscard] = useState(false)

  const tomorrowKey = addDays(todayKey, 1)
  const nextWeekKey = addDays(todayKey, 7)

  const isDirty =
    title !== (initialTask?.title ?? '') ||
    description !== (initialTask?.description ?? '') ||
    dueDate !== (initialTask?.dueDate ?? defaultDueDate) ||
    dueTime !== (initialTask?.dueTime ?? defaultDueTime) ||
    calendarId !== (initialTask?.calendarId ?? defaultCalendarId ?? fallbackCalId) ||
    priority !== (initialTask?.priority ?? defaultPriority) ||
    projectId !== initialProjectId ||
    isNextAction !== Boolean(initialTask?.isNextAction) ||
    recurrenceRule !== initialRecurrence ||
    recurrenceEndDate !== initialRecurrenceEnd

  const selectedCalendar = calendars.find((c) => c.id === calendarId)

  const handleRequestCancel = () => {
    if (isDirty) {
      setConfirmDiscard(true)
    } else {
      onCancel()
    }
  }

  const handleDueTimeChange = (nextTime: string) => {
    setDueTime(nextTime)
    if (nextTime && reminderMinutesBefore === null) {
      setReminderMinutesBefore(defaultTaskReminderMinutes)
    }
    if (!nextTime) {
      setReminderMinutesBefore(null)
    }
  }

  const handleRecurrenceChange = (nextRule: TaskRecurrenceRule | null) => {
    setRecurrenceRule(nextRule)
    if (nextRule && !dueDate) {
      setDueDate(todayKey)
    }
    if (!nextRule) {
      setRecurrenceEndDate('')
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setError('Escribe un título para la tarea.')
      return
    }
    if (recurrenceRule && recurrenceEndDate && dueDate && recurrenceEndDate < dueDate) {
      setError('La fecha de finalización de la repetición debe ser igual o posterior a la fecha inicial.')
      return
    }

    onSave({
      title: cleanTitle,
      description: description.trim() || undefined,
      dueDate: dueDate || undefined,
      dueTime: dueDate && dueTime ? dueTime : undefined,
      calendarId: calendarId || undefined,
      priority,
      completed: mode === 'edit' ? completed : false,
      recurrenceRule: isEditingSingleOccurrence ? null : recurrenceRule,
      recurrenceEndDate:
        !isEditingSingleOccurrence && recurrenceRule ? recurrenceEndDate || null : null,
      reminderMinutesBefore: dueDate && dueTime ? reminderMinutesBefore : null,
      projectId: projectId || null,
      isNextAction: Boolean(projectId && !(mode === 'edit' && completed) && isNextAction),
    })
  }

  const pageTitle =
    mode === 'create'
      ? 'Nueva tarea'
      : scope === 'series'
        ? 'Editar serie recurrente'
        : isEditingSingleOccurrence
          ? 'Editar esta ocurrencia'
          : 'Editar tarea'

  return (
    <section className="task-screen" aria-label={pageTitle}>
      <div className="task-screen-topbar">
        <button type="button" className="secondary task-back-btn" onClick={handleRequestCancel}>
          ← {backLabel}
        </button>
        <h1 className="task-screen-title">{pageTitle}</h1>
        <button type="submit" form="task-fullscreen-form" className="primary">
          {mode === 'create' ? 'Crear' : 'Guardar'}
        </button>
      </div>

      {confirmDiscard && (
        <div className="task-inline-panel" role="alert">
          <strong>Tienes cambios sin guardar</strong>
          <p>¿Quieres descartar las modificaciones y volver?</p>
          <div className="task-inline-panel-actions">
            <button type="button" className="danger-btn" onClick={onCancel}>
              Descartar cambios
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setConfirmDiscard(false)}
            >
              Seguir editando
            </button>
          </div>
        </div>
      )}

      <form id="task-fullscreen-form" className="task-form-layout" onSubmit={handleSubmit}>
        <div className="card task-form-card">
          {error && <p className="form-error">{error}</p>}

          <div className="field">
            <label htmlFor="task-full-title">Título</label>
            <input
              id="task-full-title"
              type="text"
              className="task-title-input"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value)
                if (error) setError('')
              }}
              placeholder="Ej. Revisar presupuesto semanal"
              autoFocus={mode === 'create'}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="task-full-desc">Descripción o notas</label>
            <textarea
              id="task-full-desc"
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Añade contexto, enlaces o pasos clave (opcional)"
            />
          </div>

          <div className="task-form-divider" />

          <div className="field">
            <label>Fecha de vencimiento</label>
            <div className="pill-row pill-row--flush">
              <button
                type="button"
                className={`pill-btn${dueDate === todayKey ? ' active' : ''}`}
                onClick={() => {
                  setDueDate(todayKey)
                  setShowManualDate(false)
                }}
              >
                Hoy
              </button>
              <button
                type="button"
                className={`pill-btn${dueDate === tomorrowKey ? ' active' : ''}`}
                onClick={() => {
                  setDueDate(tomorrowKey)
                  setShowManualDate(false)
                }}
              >
                Mañana
              </button>
              <button
                type="button"
                className={`pill-btn${dueDate === nextWeekKey ? ' active' : ''}`}
                onClick={() => {
                  setDueDate(nextWeekKey)
                  setShowManualDate(false)
                }}
              >
                En 7 días
              </button>
              {!recurrenceRule && (
                <button
                  type="button"
                  className={`pill-btn${dueDate === '' ? ' active' : ''}`}
                  onClick={() => {
                    setDueDate('')
                    setDueTime('')
                    setReminderMinutesBefore(null)
                    setShowManualDate(false)
                  }}
                >
                  Algún día
                </button>
              )}
              <button
                type="button"
                className={`pill-btn${showManualDate ? ' active' : ''}`}
                onClick={() => setShowManualDate((v) => !v)}
              >
                Elegir fecha
              </button>
            </div>

            {showManualDate && (
              <div className="manual-date-picker">
                <input
                  id="task-full-date"
                  type="date"
                  value={dueDate}
                  onChange={(event) => {
                    const val = event.target.value
                    setDueDate(val)
                    if (!val) {
                      setDueTime('')
                      setReminderMinutesBefore(null)
                    }
                  }}
                />
              </div>
            )}

            <p className="task-meta" style={{ marginTop: 8 }}>
              {dueDate ? `Programada para: ${formatFullDateEs(dueDate)}` : 'Guardada en «Algún día» (sin fecha fija)'}
            </p>
          </div>

          <div className="field-row">
            <div className="field">
              <label>Prioridad</label>
              <div className="segmented" role="group" aria-label="Prioridad">
                {PRIORITIES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`segmented-btn${priority === option.value ? ' active' : ''}`}
                    aria-pressed={priority === option.value}
                    onClick={() => setPriority(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label htmlFor="task-full-calendar">Calendario / categoría</label>
              <div className="calendar-select-wrap">
                <span
                  className="calendar-select-dot"
                  style={{ backgroundColor: selectedCalendar?.color ?? '#7D987C' }}
                  aria-hidden="true"
                />
                <select
                  id="task-full-calendar"
                  value={calendarId}
                  onChange={(event) => setCalendarId(event.target.value)}
                >
                  {calendars.map((cal) => (
                    <option key={cal.id} value={cal.id}>
                      {cal.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {projects.length > 0 && (
            <div className="field-row">
              <div className="field">
                <label htmlFor="task-full-project">Proyecto (opcional)</label>
                <select
                  id="task-full-project"
                  value={projectId ?? ''}
                  onChange={(event) => {
                    const nextProj = event.target.value || null
                    setProjectId(nextProj)
                    if (!nextProj) setIsNextAction(false)
                  }}
                >
                  <option value="">Sin proyecto</option>
                  {projects.map((proj) => {
                    const parent = proj.parentProjectId
                      ? projects.find((p) => p.id === proj.parentProjectId)
                      : null
                    return (
                      <option key={proj.id} value={proj.id}>
                        {parent ? `${parent.name} / ${proj.name}` : proj.name}
                      </option>
                    )
                  })}
                </select>
              </div>

              {projectId && (
                <div className="field" style={{ display: 'flex', alignItems: 'flex-end' }}>
                  <label className="checkbox-label" style={{ paddingBottom: 10 }}>
                    <input
                      type="checkbox"
                      checked={isNextAction}
                      onChange={(event) => setIsNextAction(event.target.checked)}
                    />
                    <span>Marcar como siguiente acción del proyecto</span>
                  </label>
                </div>
              )}
            </div>
          )}

          <div className="task-form-divider" />

          <button
            type="button"
            className="task-expand-toggle"
            aria-expanded={showMoreOptions}
            onClick={() => setShowMoreOptions((v) => !v)}
          >
            <span>Hora, repetición y recordatorio</span>
            <span className="task-meta">{showMoreOptions ? 'Ocultar ▲' : 'Configurar ▼'}</span>
          </button>

          {showMoreOptions && (
            <div className="task-advanced-section">
              <div className="field-row">
                <div className="field">
                  <label htmlFor="task-full-time">Hora de vencimiento (opcional)</label>
                  <div className="task-time-row">
                    <input
                      id="task-full-time"
                      type="time"
                      value={dueTime}
                      disabled={!dueDate}
                      onChange={(event) => handleDueTimeChange(event.target.value)}
                    />
                    {dueTime && (
                      <button
                        type="button"
                        className="ghost-btn"
                        onClick={() => handleDueTimeChange('')}
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                  {!dueDate && (
                    <p className="task-meta" style={{ marginTop: 6 }}>
                      Asigna primero una fecha para elegir hora y ubicarla en el calendario.
                    </p>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="task-full-reminder">Recordatorio push (Bogotá)</label>
                  <select
                    id="task-full-reminder"
                    value={reminderMinutesBefore === null ? '' : String(reminderMinutesBefore)}
                    disabled={!dueDate || !dueTime}
                    onChange={(event) =>
                      setReminderMinutesBefore(
                        event.target.value === '' ? null : Number(event.target.value),
                      )
                    }
                  >
                    {REMINDER_LEAD_OPTIONS.map((option) => (
                      <option
                        key={option.label}
                        value={option.value === null ? '' : String(option.value)}
                      >
                        {option.label}
                      </option>
                    ))}
                  </select>
                  {dueDate && !dueTime && (
                    <p className="task-meta" style={{ marginTop: 6 }}>
                      Define una hora para activar recordatorio automático.
                    </p>
                  )}
                </div>
              </div>

              {isEditingSingleOccurrence ? (
                <p className="task-meta">
                  Estás editando únicamente esta ocurrencia. Para modificar la frecuencia o fecha
                  límite de repetición, edita toda la serie desde el detalle de la tarea.
                </p>
              ) : (
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="task-full-recurrence">Repetición</label>
                    <select
                      id="task-full-recurrence"
                      value={recurrenceRule ?? ''}
                      onChange={(event) =>
                        handleRecurrenceChange(
                          (event.target.value || null) as TaskRecurrenceRule | null,
                        )
                      }
                    >
                      {RECURRENCE_OPTIONS.map((opt) => (
                        <option key={opt.label} value={opt.value ?? ''}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {recurrenceRule && (
                    <div className="field">
                      <label htmlFor="task-full-recurrence-end">Finaliza repetición (opcional)</label>
                      <div className="task-time-row">
                        <input
                          id="task-full-recurrence-end"
                          type="date"
                          value={recurrenceEndDate}
                          min={dueDate || todayKey}
                          onChange={(event) => setRecurrenceEndDate(event.target.value)}
                        />
                        {recurrenceEndDate && (
                          <button
                            type="button"
                            className="ghost-btn"
                            onClick={() => setRecurrenceEndDate('')}
                          >
                            Quitar
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {mode === 'edit' && scope !== 'series' && (
            <div className="field" style={{ marginTop: 14, marginBottom: 0 }}>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={completed}
                  onChange={(event) => setCompleted(event.target.checked)}
                />
                <span>Marcar como completada</span>
              </label>
            </div>
          )}
        </div>

        <div className="task-form-sticky-footer">
          <button type="button" className="secondary" onClick={handleRequestCancel}>
            Cancelar
          </button>
          <button type="submit" className="primary">
            {mode === 'create' ? 'Guardar tarea' : 'Guardar cambios'}
          </button>
        </div>
      </form>
    </section>
  )
}
