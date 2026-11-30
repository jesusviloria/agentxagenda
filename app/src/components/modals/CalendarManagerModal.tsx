import { useState } from 'react'
import type { FormEvent } from 'react'
import { CALENDAR_COLOR_PALETTE, DEFAULT_CALENDAR_ID } from '../../data/calendars'
import type {
  CalendarCategory,
  CalendarCategoryInput,
  CalendarEventItem,
} from '../../types/agenda'
import { Modal } from '../ui/Modal'

interface CalendarManagerModalProps {
  isOpen: boolean
  calendars: CalendarCategory[]
  events: CalendarEventItem[]
  onClose: () => void
  onAddCalendar: (input: CalendarCategoryInput) => void
  onUpdateCalendar: (id: string, input: CalendarCategoryInput) => void
  onToggleVisibility: (id: string) => void
  onDeleteCalendar: (id: string, fallbackCalendarId: string) => void
}

function CalendarManagerContent({
  calendars,
  events,
  onAddCalendar,
  onUpdateCalendar,
  onToggleVisibility,
  onDeleteCalendar,
}: Omit<CalendarManagerModalProps, 'isOpen' | 'onClose'>) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [formName, setFormName] = useState('')
  const [formColor, setFormColor] = useState(CALENDAR_COLOR_PALETTE[1].hex)
  const [formError, setFormError] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const countEventsForCalendar = (calendarId: string) =>
    events.filter((event) => (event.calendarId ?? DEFAULT_CALENDAR_ID) === calendarId).length

  const startCreate = () => {
    setEditingId(null)
    setDeletingId(null)
    setIsCreating(true)
    setFormName('')
    setFormColor('#38BDF8')
    setFormError('')
  }

  const startEdit = (calendar: CalendarCategory) => {
    setIsCreating(false)
    setDeletingId(null)
    setEditingId(calendar.id)
    setFormName(calendar.name)
    setFormColor(calendar.color)
    setFormError('')
  }

  const cancelForm = () => {
    setIsCreating(false)
    setEditingId(null)
    setFormError('')
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = formName.trim()
    if (!trimmed) {
      setFormError('Escribe un nombre para el calendario.')
      return
    }

    if (editingId) {
      onUpdateCalendar(editingId, { name: trimmed, color: formColor })
      setEditingId(null)
    } else {
      onAddCalendar({ name: trimmed, color: formColor, visible: true })
      setIsCreating(false)
    }
    setFormName('')
    setFormError('')
  }

  const getFallbackCalendar = (targetId: string): CalendarCategory | undefined => {
    return (
      calendars.find((c) => c.id === DEFAULT_CALENDAR_ID && c.id !== targetId) ??
      calendars.find((c) => c.id !== targetId)
    )
  }

  return (
    <div className="cal-manager">
      <div className="cal-manager-top">
        <span className="task-meta">
          {calendars.filter((c) => c.visible).length} de {calendars.length} visibles
        </span>
        {!isCreating && !editingId && (
          <button type="button" className="secondary today-add-event-btn" onClick={startCreate}>
            ＋ Nuevo calendario
          </button>
        )}
      </div>

      {(isCreating || editingId) && (
        <form className="cal-manager-form" onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="cal-name-input">
              {editingId ? 'Editar nombre del calendario' : 'Nombre del calendario'}
            </label>
            <input
              id="cal-name-input"
              type="text"
              value={formName}
              onChange={(e) => {
                setFormName(e.target.value)
                if (formError) setFormError('')
              }}
              placeholder="Ej. Estudio, Viajes…"
              autoFocus
              required
            />
          </div>

          <div className="field">
            <label>Color</label>
            <div className="color-swatches" role="radiogroup" aria-label="Color del calendario">
              {CALENDAR_COLOR_PALETTE.map((swatch) => (
                <button
                  key={swatch.hex}
                  type="button"
                  className={`color-swatch${formColor.toUpperCase() === swatch.hex.toUpperCase() ? ' active' : ''}`}
                  style={{ backgroundColor: swatch.hex }}
                  title={swatch.label}
                  aria-label={swatch.label}
                  aria-pressed={formColor.toUpperCase() === swatch.hex.toUpperCase()}
                  onClick={() => setFormColor(swatch.hex)}
                />
              ))}
              <label className="color-custom-wrap" title="Elegir otro color">
                <input
                  type="color"
                  className="color-custom-input"
                  value={formColor}
                  onChange={(e) => setFormColor(e.target.value)}
                  aria-label="Color personalizado"
                />
              </label>
            </div>
          </div>

          {formError && <p className="form-error">{formError}</p>}

          <div className="cal-manager-form-actions">
            <button type="button" className="secondary" onClick={cancelForm}>
              Cancelar
            </button>
            <button type="submit" className="primary">
              {editingId ? 'Guardar cambios' : 'Crear calendario'}
            </button>
          </div>
        </form>
      )}

      <div className="cal-manager-list">
        {calendars.map((calendar) => {
          const eventCount = countEventsForCalendar(calendar.id)
          const isConfirmingDelete = deletingId === calendar.id
          const fallback = getFallbackCalendar(calendar.id)
          const canDelete = calendars.length > 1 && Boolean(fallback)

          return (
            <div className="cal-manager-item" key={calendar.id}>
              <div className="cal-manager-row">
                <button
                  type="button"
                  className={`cal-vis-toggle${calendar.visible ? ' visible' : ''}`}
                  aria-pressed={calendar.visible}
                  aria-label={`${calendar.visible ? 'Ocultar' : 'Mostrar'} calendario ${calendar.name}`}
                  onClick={() => onToggleVisibility(calendar.id)}
                >
                  <span
                    className="cal-vis-dot"
                    style={{
                      backgroundColor: calendar.visible ? calendar.color : 'transparent',
                      borderColor: calendar.color,
                    }}
                  />
                  <span className={`cal-manager-name${calendar.visible ? '' : ' is-hidden'}`}>
                    {calendar.name}
                  </span>
                </button>

                <div className="row-actions">
                  <span className="task-meta">{eventCount}</span>
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={() => startEdit(calendar)}
                  >
                    Editar
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      className="ghost-btn ghost-btn--danger"
                      onClick={() =>
                        setDeletingId(isConfirmingDelete ? null : calendar.id)
                      }
                    >
                      Eliminar
                    </button>
                  )}
                </div>
              </div>

              {isConfirmingDelete && fallback && (
                <div className="cal-delete-confirm">
                  <p>
                    {eventCount > 0
                      ? `Este calendario tiene ${eventCount} ${eventCount === 1 ? 'evento' : 'eventos'}. Al eliminarlo, se moverán de forma segura a «${fallback.name}».`
                      : `¿Eliminar el calendario «${calendar.name}»?`}
                  </p>
                  <div className="cal-manager-form-actions">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setDeletingId(null)}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      className="danger-btn"
                      onClick={() => {
                        onDeleteCalendar(calendar.id, fallback.id)
                        setDeletingId(null)
                      }}
                    >
                      Confirmar eliminación
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function CalendarManagerModal(props: CalendarManagerModalProps) {
  const { isOpen, onClose } = props
  return (
    <Modal isOpen={isOpen} title="Calendarios" onClose={onClose}>
      {isOpen && (
        <CalendarManagerContent
          calendars={props.calendars}
          events={props.events}
          onAddCalendar={props.onAddCalendar}
          onUpdateCalendar={props.onUpdateCalendar}
          onToggleVisibility={props.onToggleVisibility}
          onDeleteCalendar={props.onDeleteCalendar}
        />
      )}
    </Modal>
  )
}
