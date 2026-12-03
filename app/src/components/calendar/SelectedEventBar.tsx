import { useState } from 'react'
import { DEFAULT_CALENDAR_ID } from '../../data/calendars'
import type { CalendarEventItem } from '../../types/agenda'
import { formatTime12h } from '../../utils/dateTime'

interface SelectedEventBarProps {
  event: CalendarEventItem
  calendarColorMap: Record<string, string>
  onOpenDetail: (event: CalendarEventItem) => void
  onEdit: (event: CalendarEventItem) => void
  onDuplicate: (event: CalendarEventItem) => void
  onDelete: (eventId: string) => void
  onClear: () => void
}

export function SelectedEventBar({
  event,
  calendarColorMap,
  onOpenDetail,
  onEdit,
  onDuplicate,
  onDelete,
  onClear,
}: SelectedEventBarProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const color = calendarColorMap[event.calendarId ?? DEFAULT_CALENDAR_ID] ?? '#7D987C'

  return (
    <div
      className="cal-selected-bar"
      role="region"
      aria-label={`Evento seleccionado: ${event.title}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="cal-selected-bar-info">
        <span
          className="cal-selected-bar-dot"
          style={{ backgroundColor: color }}
          aria-hidden="true"
        />
        <div className="cal-selected-bar-text">
          <strong className="cal-selected-bar-title">{event.title}</strong>
          <span className="cal-selected-bar-time">
            {formatTime12h(event.startTime)} – {formatTime12h(event.endTime)}
          </span>
        </div>
      </div>

      <div className="cal-selected-bar-actions">
        {confirmingDelete ? (
          <>
            <span className="cal-selected-bar-confirm-label">¿Eliminar?</span>
            <button
              type="button"
              className="cal-selected-bar-btn cal-selected-bar-btn--danger"
              onClick={() => {
                setConfirmingDelete(false)
                onDelete(event.id)
                onClear()
              }}
            >
              Sí, eliminar
            </button>
            <button
              type="button"
              className="cal-selected-bar-btn"
              onClick={() => setConfirmingDelete(false)}
            >
              Cancelar
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="cal-selected-bar-btn cal-selected-bar-btn--primary"
              onClick={() => onOpenDetail(event)}
            >
              Detalle
            </button>
            <button
              type="button"
              className="cal-selected-bar-btn"
              onClick={() => onEdit(event)}
            >
              Editar
            </button>
            <button
              type="button"
              className="cal-selected-bar-btn"
              onClick={() => onDuplicate(event)}
            >
              Duplicar
            </button>
            <button
              type="button"
              className="cal-selected-bar-btn cal-selected-bar-btn--danger"
              onClick={() => setConfirmingDelete(true)}
            >
              Eliminar
            </button>
            <button
              type="button"
              className="cal-selected-bar-close"
              aria-label="Deseleccionar evento"
              onClick={onClear}
            >
              ×
            </button>
          </>
        )}
      </div>
    </div>
  )
}
