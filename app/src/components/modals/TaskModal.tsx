import { useState } from 'react'
import type { FormEvent } from 'react'
import { REMINDER_LEAD_OPTIONS } from '../../data/calendars'
import type { TaskInput, TaskItem, TaskPriority } from '../../types/agenda'
import { addDays, formatShortDueDate } from '../../utils/dateTime'
import { Modal } from '../ui/Modal'

interface TaskModalProps {
  isOpen: boolean
  todayKey: string
  initialTask?: TaskItem | null
  defaultDueDate?: string
  defaultPriority?: TaskPriority
  defaultTaskReminderMinutes?: number
  onClose: () => void
  onSave: (input: TaskInput) => void
  onDelete?: (taskId: string) => void
}

const PRIORITY_OPTIONS: Array<{ value: TaskPriority; label: string }> = [
  { value: 'alta', label: 'Alta' },
  { value: 'media', label: 'Media' },
  { value: 'baja', label: 'Baja' },
]

function TaskModalForm({
  todayKey,
  initialTask,
  defaultDueDate,
  defaultPriority,
  defaultTaskReminderMinutes = 15,
  onClose,
  onSave,
  onDelete,
}: Omit<TaskModalProps, 'isOpen'>) {
  const tomorrowKey = addDays(todayKey, 1)
  const initialDate = initialTask?.dueDate ?? defaultDueDate ?? ''

  const [title, setTitle] = useState(initialTask?.title ?? '')
  const [dueDate, setDueDate] = useState(initialDate)
  const [dueTime, setDueTime] = useState(initialTask?.dueTime ?? '')
  const [reminderMinutesBefore, setReminderMinutesBefore] = useState<number | null>(
    initialTask?.reminderMinutesBefore ?? null,
  )
  const [showManualDate, setShowManualDate] = useState(false)
  const [showTimeReminder, setShowTimeReminder] = useState(Boolean(initialTask?.dueTime))
  const [priority, setPriority] = useState<TaskPriority>(
    initialTask?.priority ?? defaultPriority ?? 'media',
  )
  const [completed, setCompleted] = useState(initialTask?.completed ?? false)
  const [error, setError] = useState('')

  const isCustomDate = Boolean(dueDate && dueDate !== todayKey && dueDate !== tomorrowKey)

  const handleSelectQuickDate = (nextDate: string) => {
    setDueDate(nextDate)
    setShowManualDate(false)
    if (!nextDate) {
      setDueTime('')
      setReminderMinutesBefore(null)
      setShowTimeReminder(false)
    }
  }

  const handleDueTimeChange = (nextTime: string) => {
    setDueTime(nextTime)
    if (nextTime && reminderMinutesBefore === null) {
      setReminderMinutesBefore(defaultTaskReminderMinutes)
    } else if (!nextTime) {
      setReminderMinutesBefore(null)
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = title.trim()
    if (!trimmed) {
      setError('Escribe un título para la tarea.')
      return
    }

    onSave({
      title: trimmed,
      dueDate: dueDate || undefined,
      dueTime: dueDate && dueTime ? dueTime : undefined,
      reminderMinutesBefore: dueDate && dueTime ? reminderMinutesBefore : null,
      priority,
      completed,
    })
    onClose()
  }

  return (
    <form className="modal-form" onSubmit={handleSubmit}>
      <div className="modal-form-body">
        <div className="field">
          <label htmlFor="task-title-input">Título</label>
          <input
            id="task-title-input"
            type="text"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value)
              if (error) setError('')
            }}
            placeholder="¿Qué necesitas hacer?"
            autoFocus
            required
          />
        </div>

        <div className="field">
          <label>Fecha de vencimiento (opcional)</label>
          <div className="pill-row pill-row--flush">
            <button
              type="button"
              className={`pill-btn${dueDate === todayKey ? ' active' : ''}`}
              aria-pressed={dueDate === todayKey}
              onClick={() => handleSelectQuickDate(todayKey)}
            >
              Hoy
            </button>
            <button
              type="button"
              className={`pill-btn${dueDate === tomorrowKey ? ' active' : ''}`}
              aria-pressed={dueDate === tomorrowKey}
              onClick={() => handleSelectQuickDate(tomorrowKey)}
            >
              Mañana
            </button>
            <button
              type="button"
              className={`pill-btn${dueDate === '' ? ' active' : ''}`}
              aria-pressed={dueDate === ''}
              onClick={() => handleSelectQuickDate('')}
            >
              Sin fecha
            </button>
          </div>

          <div className="manual-date-row">
            <button
              type="button"
              className={`manual-date-trigger${isCustomDate ? ' active' : ''}`}
              aria-expanded={showManualDate}
              onClick={() => setShowManualDate((current) => !current)}
            >
              {isCustomDate
                ? `Fecha elegida: ${formatShortDueDate(dueDate, todayKey)} · Cambiar`
                : '＋ Elegir fecha manualmente'}
            </button>
          </div>

          {showManualDate && (
            <div className="manual-date-picker">
              <input
                id="task-due-input"
                type="date"
                aria-label="Elegir fecha manualmente"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </div>
          )}

          {dueDate && (
            <div className="manual-date-row">
              <button
                type="button"
                className={`manual-date-trigger${dueTime ? ' active' : ''}`}
                aria-expanded={showTimeReminder}
                onClick={() => setShowTimeReminder((current) => !current)}
              >
                {dueTime
                  ? `Hora y recordatorio: ${dueTime}`
                  : '＋ Añadir hora y recordatorio'}
              </button>
            </div>
          )}

          {dueDate && showTimeReminder && (
            <div className="field-row manual-date-picker">
              <div className="field">
                <label htmlFor="task-time-input">Hora (opcional)</label>
                <input
                  id="task-time-input"
                  type="time"
                  value={dueTime}
                  onChange={(event) => handleDueTimeChange(event.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="task-reminder-select">Recordatorio</label>
                <select
                  id="task-reminder-select"
                  value={reminderMinutesBefore === null ? '' : String(reminderMinutesBefore)}
                  disabled={!dueTime}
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
              </div>
            </div>
          )}
        </div>

        <div className="field">
          <label>Prioridad</label>
          <div className="segmented" role="radiogroup" aria-label="Prioridad de la tarea">
            {PRIORITY_OPTIONS.map((option) => (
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

        {initialTask && (
          <div className="field">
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

        {error && <p className="form-error">{error}</p>}
      </div>

      <div className="modal-actions modal-actions--spread modal-actions--sticky">
        <div>
          {initialTask && onDelete && (
            <button
              type="button"
              className="danger-btn"
              onClick={() => {
                onDelete(initialTask.id)
                onClose()
              }}
            >
              Eliminar
            </button>
          )}
        </div>

        <div className="modal-actions-group">
          <button type="button" className="secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="primary">
            {initialTask ? 'Guardar cambios' : 'Guardar'}
          </button>
        </div>
      </div>
    </form>
  )
}

export function TaskModal(props: TaskModalProps) {
  const { isOpen, initialTask = null, defaultDueDate = '', defaultPriority = 'media', onClose } =
    props

  return (
    <Modal
      isOpen={isOpen}
      title={initialTask ? 'Editar tarea' : 'Nueva tarea'}
      onClose={onClose}
    >
      {isOpen && (
        <TaskModalForm
          key={initialTask?.id ?? `new-${defaultDueDate}-${defaultPriority}`}
          todayKey={props.todayKey}
          initialTask={initialTask}
          defaultDueDate={defaultDueDate}
          defaultPriority={defaultPriority}
          defaultTaskReminderMinutes={props.defaultTaskReminderMinutes}
          onClose={onClose}
          onSave={props.onSave}
          onDelete={props.onDelete}
        />
      )}
    </Modal>
  )
}
