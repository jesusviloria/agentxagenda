import { useState } from 'react'
import { DEFAULT_CALENDAR_ID, REMINDER_LEAD_OPTIONS } from '../../data/calendars'
import type { CalendarCategory, CalendarEventItem } from '../../types/agenda'
import { formatFullDateEs, formatTime12h, timeToMinutes } from '../../utils/dateTime'
import { Modal } from '../ui/Modal'

interface EventDetailModalProps {
  event: CalendarEventItem | null
  calendars: CalendarCategory[]
  onClose: () => void
  onEdit: (event: CalendarEventItem) => void
  onDuplicate: (event: CalendarEventItem) => void
  onDelete: (eventId: string) => void
}

function formatDurationLabel(startTime: string, endTime: string): string {
  const diff = Math.max(0, timeToMinutes(endTime) - timeToMinutes(startTime))
  if (diff < 60) return `${diff} min`
  const hours = Math.floor(diff / 60)
  const mins = diff % 60
  if (mins === 0) return `${hours} ${hours === 1 ? 'hora' : 'horas'}`
  return `${hours} h ${mins} min`
}

export function EventDetailModal({
  event,
  calendars,
  onClose,
  onEdit,
  onDuplicate,
  onDelete,
}: EventDetailModalProps) {
  const [confirmDelete, setConfirmDelete] = useState(false)

  const calendar = event
    ? (calendars.find((c) => c.id === (event.calendarId ?? DEFAULT_CALENDAR_ID)) ??
      calendars[0] ??
      null)
    : null

  const reminderLabel =
    event && event.reminderMinutesBefore !== null && event.reminderMinutesBefore !== undefined
      ? (REMINDER_LEAD_OPTIONS.find((opt) => opt.value === event.reminderMinutesBefore)?.label ??
        `${event.reminderMinutesBefore} min antes`)
      : 'Sin recordatorio'

  const handleClose = () => {
    setConfirmDelete(false)
    onClose()
  }

  return (
    <Modal isOpen={Boolean(event)} title="Detalle del evento" onClose={handleClose}>
      {event && (
        <div className="event-detail-body">
          {calendar && (
            <div className="event-detail-cal">
              <span
                className="calendar-select-dot"
                style={{ backgroundColor: calendar.color }}
                aria-hidden="true"
              />
              <span>{calendar.name}</span>
            </div>
          )}

          <h3 className="event-detail-title">{event.title}</h3>

          <div className="event-detail-meta-list">
            <div className="event-detail-meta-row">
              <span className="event-detail-label">Fecha</span>
              <strong>{formatFullDateEs(event.date)}</strong>
            </div>
            <div className="event-detail-meta-row">
              <span className="event-detail-label">Horario</span>
              <strong>
                {formatTime12h(event.startTime)} – {formatTime12h(event.endTime)} ·{' '}
                {formatDurationLabel(event.startTime, event.endTime)}
              </strong>
            </div>
            <div className="event-detail-meta-row">
              <span className="event-detail-label">Recordatorio</span>
              <strong>{reminderLabel}</strong>
            </div>
          </div>

          {event.notes && (
            <div className="event-detail-notes">
              <span className="event-detail-label">Observaciones</span>
              <p>{event.notes}</p>
            </div>
          )}

          {confirmDelete ? (
            <div className="event-detail-confirm" role="alert">
              <strong>¿Eliminar este evento definitivamente?</strong>
              <p>Se eliminará de tu calendario y se cancelará cualquier recordatorio asociado.</p>
              <div className="event-detail-confirm-actions">
                <button
                  type="button"
                  className="danger-btn"
                  onClick={() => {
                    setConfirmDelete(false)
                    onDelete(event.id)
                    onClose()
                  }}
                >
                  Sí, eliminar
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <div className="modal-actions modal-actions--spread modal-actions--sticky">
              <button
                type="button"
                className="danger-btn"
                onClick={() => setConfirmDelete(true)}
              >
                Eliminar
              </button>

              <div className="modal-actions-group">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setConfirmDelete(false)
                    onDuplicate(event)
                  }}
                >
                  Duplicar
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    setConfirmDelete(false)
                    onEdit(event)
                  }}
                >
                  Editar
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
