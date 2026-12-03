import { useState } from 'react'
import type { FormEvent } from 'react'
import { DEFAULT_CALENDAR_ID, REMINDER_LEAD_OPTIONS } from '../../data/calendars'
import type {
  CalendarCategory,
  CalendarEventInput,
  CalendarEventItem,
} from '../../types/agenda'
import { minutesToTime, timeToMinutes } from '../../utils/dateTime'
import { Modal } from '../ui/Modal'

interface EventModalProps {
  isOpen: boolean
  initialEvent?: CalendarEventItem | null
  duplicateFrom?: CalendarEventItem | null
  calendars: CalendarCategory[]
  defaultDate: string
  defaultStartTime: string
  defaultEndTime: string
  defaultReminderMinutes?: number | null
  onClose: () => void
  onSave: (input: CalendarEventInput) => void
  onDelete?: (eventId: string) => void
}

const DURATION_PRESETS = [
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 h' },
  { minutes: 90, label: '1.5 h' },
  { minutes: 120, label: '2 h' },
]

function EventModalForm({
  initialEvent,
  duplicateFrom,
  calendars,
  defaultDate,
  defaultStartTime,
  defaultEndTime,
  defaultReminderMinutes = null,
  onClose,
  onSave,
  onDelete,
}: Omit<EventModalProps, 'isOpen'>) {
  const sourceEvent = initialEvent ?? duplicateFrom ?? null
  const fallbackCalendarId =
    calendars.find((c) => c.id === DEFAULT_CALENDAR_ID)?.id ??
    calendars[0]?.id ??
    DEFAULT_CALENDAR_ID

  const initialCalId =
    sourceEvent?.calendarId && calendars.some((c) => c.id === sourceEvent.calendarId)
      ? sourceEvent.calendarId
      : fallbackCalendarId

  const initialDateVal = sourceEvent?.date ?? defaultDate
  const initialStartVal = sourceEvent?.startTime ?? defaultStartTime

  const [title, setTitle] = useState(sourceEvent?.title ?? '')
  const [calendarId, setCalendarId] = useState(initialCalId)
  const [date, setDate] = useState(initialDateVal)
  const [startTime, setStartTime] = useState(initialStartVal)
  const [endTime, setEndTime] = useState(sourceEvent?.endTime ?? defaultEndTime)
  const [reminderMinutesBefore, setReminderMinutesBefore] = useState<number | null>(() => {
    if (sourceEvent) return sourceEvent.reminderMinutesBefore ?? null
    const initialStartMs = Date.parse(`${initialDateVal}T${initialStartVal}:00-05:00`)
    const isInitialTimeInPast = !Number.isNaN(initialStartMs) && initialStartMs <= Date.now()
    return isInitialTimeInPast ? null : defaultReminderMinutes
  })
  const [notes, setNotes] = useState(sourceEvent?.notes ?? '')
  const [error, setError] = useState('')

  const selectedCalendar =
    calendars.find((c) => c.id === calendarId) ?? calendars[0] ?? null

  const currentDuration = timeToMinutes(endTime) - timeToMinutes(startTime)

  const applyDuration = (durationMinutes: number) => {
    const startMins = timeToMinutes(startTime)
    const nextEnd = Math.min(23 * 60 + 59, startMins + durationMinutes)
    setEndTime(minutesToTime(nextEnd))
    if (error) setError('')
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = title.trim()

    if (!trimmed) {
      setError('Escribe un título para el evento.')
      return
    }

    if (!date) {
      setError('Selecciona una fecha válida.')
      return
    }

    if (timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      setError('La hora de finalización debe ser posterior a la hora de inicio.')
      return
    }

    onSave({
      title: trimmed,
      date,
      startTime,
      endTime,
      calendarId,
      reminderMinutesBefore,
      notes: notes.trim() || undefined,
    })
    onClose()
  }

  return (
    <form className="modal-form" onSubmit={handleSubmit}>
      <div className="modal-form-body">
        <div className="field">
          <label htmlFor="event-title-input">Título</label>
          <input
            id="event-title-input"
            type="text"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value)
              if (error) setError('')
            }}
            placeholder="Ej. Reunión diaria"
            autoFocus
            required
          />
        </div>

        <div className="field">
          <label htmlFor="event-calendar-select">Calendario</label>
          <div className="calendar-select-wrap">
            <span
              className="calendar-select-dot"
              style={{ backgroundColor: selectedCalendar?.color ?? '#7D987C' }}
              aria-hidden="true"
            />
            <select
              id="event-calendar-select"
              value={calendarId}
              onChange={(event) => setCalendarId(event.target.value)}
            >
              {calendars.map((calendar) => (
                <option key={calendar.id} value={calendar.id}>
                  {calendar.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <label htmlFor="event-date-input">Fecha</label>
          <input
            id="event-date-input"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            required
          />
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="event-start-input">Hora de inicio</label>
            <input
              id="event-start-input"
              type="time"
              value={startTime}
              onChange={(event) => {
                setStartTime(event.target.value)
                if (error) setError('')
              }}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="event-end-input">Hora de finalización</label>
            <input
              id="event-end-input"
              type="time"
              value={endTime}
              onChange={(event) => {
                setEndTime(event.target.value)
                if (error) setError('')
              }}
              required
            />
          </div>
        </div>

        <div className="field">
          <label>Duración rápida</label>
          <div className="pill-row">
            {DURATION_PRESETS.map((preset) => (
              <button
                key={preset.minutes}
                type="button"
                className={`pill-btn${currentDuration === preset.minutes ? ' active' : ''}`}
                onClick={() => applyDuration(preset.minutes)}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label htmlFor="event-reminder-select">Recordatorio</label>
          <select
            id="event-reminder-select"
            value={reminderMinutesBefore === null ? '' : String(reminderMinutesBefore)}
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

        <div className="field">
          <label htmlFor="event-notes-input">Observaciones (opcional)</label>
          <textarea
            id="event-notes-input"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Lugar, enlace o nota breve…"
          />
        </div>

        {error && <p className="form-error">{error}</p>}
      </div>

      <div className="modal-actions modal-actions--spread modal-actions--sticky">
        <div>
          {initialEvent && onDelete && (
            <button
              type="button"
              className="danger-btn"
              onClick={() => {
                onDelete(initialEvent.id)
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
            {initialEvent ? 'Guardar cambios' : 'Guardar evento'}
          </button>
        </div>
      </div>
    </form>
  )
}

export function EventModal(props: EventModalProps) {
  const {
    isOpen,
    initialEvent = null,
    duplicateFrom = null,
    defaultDate,
    defaultStartTime,
    defaultEndTime,
    onClose,
  } = props

  const modalTitle = initialEvent
    ? 'Editar evento'
    : duplicateFrom
      ? 'Duplicar evento'
      : 'Nuevo evento'

  return (
    <Modal isOpen={isOpen} title={modalTitle} onClose={onClose}>
      {isOpen && (
        <EventModalForm
          key={
            initialEvent?.id ??
            (duplicateFrom ? `dup-${duplicateFrom.id}` : `new-${defaultDate}-${defaultStartTime}-${defaultEndTime}`)
          }
          initialEvent={initialEvent}
          duplicateFrom={duplicateFrom}
          calendars={props.calendars}
          defaultDate={defaultDate}
          defaultStartTime={defaultStartTime}
          defaultEndTime={defaultEndTime}
          defaultReminderMinutes={props.defaultReminderMinutes}
          onClose={onClose}
          onSave={props.onSave}
          onDelete={props.onDelete}
        />
      )}
    </Modal>
  )
}
