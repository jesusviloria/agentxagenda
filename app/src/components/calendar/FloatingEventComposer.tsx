import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'
import { DEFAULT_CALENDAR_ID, REMINDER_LEAD_OPTIONS } from '../../data/calendars'
import type { CalendarCategory, CalendarEventInput } from '../../types/agenda'
import {
  CALENDAR_MAX_DAY_MINUTES,
  CALENDAR_MIN_DURATION_MINUTES,
  formatSelectionDuration,
} from '../../utils/calendarGestures'
import type { CalendarProvisionalSelection } from '../../utils/calendarGestures'
import { formatFullDateEs, formatTime12h, minutesToTime, timeToMinutes } from '../../utils/dateTime'

interface FloatingEventComposerProps {
  selection: CalendarProvisionalSelection
  calendars: CalendarCategory[]
  defaultReminderMinutes: number | null
  onChangeSelection: (next: CalendarProvisionalSelection) => void
  onSave: (input: CalendarEventInput) => void
  onCancel: () => void
}

interface ViewportBox {
  width: number
  height: number
  offsetTop: number
  isKeyboardOpen: boolean
}

function readViewportBox(): ViewportBox {
  if (typeof window === 'undefined') {
    return { width: 1024, height: 768, offsetTop: 0, isKeyboardOpen: false }
  }
  const vv = window.visualViewport
  const width = Math.round(vv?.width ?? window.innerWidth)
  const height = Math.round(vv?.height ?? window.innerHeight)
  const offsetTop = Math.round(vv?.offsetTop ?? 0)
  const isKeyboardOpen = Boolean(vv && window.innerHeight - vv.height > 120)
  return { width, height, offsetTop, isKeyboardOpen }
}

export function FloatingEventComposer({
  selection,
  calendars,
  defaultReminderMinutes,
  onChangeSelection,
  onSave,
  onCancel,
}: FloatingEventComposerProps) {
  const fallbackCalendarId =
    calendars.find((c) => c.id === DEFAULT_CALENDAR_ID)?.id ??
    calendars[0]?.id ??
    DEFAULT_CALENDAR_ID

  const [title, setTitle] = useState('')
  const [calendarId, setCalendarId] = useState(fallbackCalendarId)
  const [date, setDate] = useState(selection.dateKey)
  const [startTime, setStartTime] = useState(() => minutesToTime(selection.startMin))
  const [endTime, setEndTime] = useState(() => minutesToTime(selection.endMin))
  const [reminderMinutesBefore, setReminderMinutesBefore] = useState<number | null>(() => {
    const startIso = `${selection.dateKey}T${minutesToTime(selection.startMin)}:00-05:00`
    const startMs = Date.parse(startIso)
    const isPast = !Number.isNaN(startMs) && startMs <= Date.now()
    return isPast ? null : defaultReminderMinutes
  })
  const [error, setError] = useState('')
  const [viewport, setViewport] = useState<ViewportBox>(() => readViewportBox())
  const [measuredHeight, setMeasuredHeight] = useState(410)

  const panelRef = useRef<HTMLDivElement | null>(null)
  const titleInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches) {
      titleInputRef.current?.focus()
    }
  }, [])

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCancel()
      }
    }

    const vv = window.visualViewport
    const syncViewport = () => {
      setViewport(readViewportBox())
    }

    syncViewport()
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('resize', syncViewport)
    vv?.addEventListener('resize', syncViewport)
    vv?.addEventListener('scroll', syncViewport)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', syncViewport)
      vv?.removeEventListener('resize', syncViewport)
      vv?.removeEventListener('scroll', syncViewport)
    }
  }, [onCancel])

  useLayoutEffect(() => {
    const el = panelRef.current
    if (!el) return
    const h = Math.round(el.getBoundingClientRect().height)
    if (h > 0 && Math.abs(h - measuredHeight) > 4) {
      setMeasuredHeight(h)
    }
  }, [error, measuredHeight, viewport.width])

  const selectedCalendar =
    calendars.find((c) => c.id === calendarId) ?? calendars[0] ?? null

  const startMin = timeToMinutes(startTime)
  const endMin = timeToMinutes(endTime)
  const durationLabel =
    endMin > startMin ? formatSelectionDuration(startMin, endMin) : 'Rango inválido'

  const propagatePreview = (nextDate: string, nextStart: string, nextEnd: string) => {
    const s = timeToMinutes(nextStart)
    const e = timeToMinutes(nextEnd)
    if (e > s) {
      onChangeSelection({
        ...selection,
        dateKey: nextDate,
        startMin: s,
        endMin: Math.min(CALENDAR_MAX_DAY_MINUTES, e),
        isActiveDrag: false,
      })
    }
  }

  const handleStartChange = (nextStart: string) => {
    const nextStartMin = timeToMinutes(nextStart)
    const currentDuration = Math.max(CALENDAR_MIN_DURATION_MINUTES, endMin - startMin)
    let nextEnd = endTime
    if (endMin <= nextStartMin) {
      nextEnd = minutesToTime(
        Math.min(CALENDAR_MAX_DAY_MINUTES, nextStartMin + currentDuration),
      )
      setEndTime(nextEnd)
    }
    setStartTime(nextStart)
    if (error) setError('')
    propagatePreview(date, nextStart, nextEnd)
  }

  const handleEndChange = (nextEnd: string) => {
    setEndTime(nextEnd)
    if (error) setError('')
    propagatePreview(date, startTime, nextEnd)
  }

  const handleDateChange = (nextDate: string) => {
    setDate(nextDate)
    if (error) setError('')
    propagatePreview(nextDate, startTime, endTime)
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = title.trim()
    if (!trimmed) {
      setError('Escribe un nombre para el evento.')
      titleInputRef.current?.focus()
      return
    }
    if (endMin <= startMin) {
      setError('La hora final debe ser posterior a la hora inicial.')
      return
    }

    onSave({
      title: trimmed,
      date,
      startTime,
      endTime,
      calendarId,
      reminderMinutesBefore,
    })
  }

  const isMobile = viewport.width <= 640

  const backdropStyle: CSSProperties = {
    '--vv-height': `${viewport.height}px`,
    '--vv-offset-top': `${viewport.offsetTop}px`,
  } as CSSProperties

  const desktopCardWidth = Math.min(368, Math.max(280, viewport.width - 24))
  const desktopPanelStyle: CSSProperties | undefined = isMobile
    ? undefined
    : (() => {
        const margin = 12
        const effectiveHeight = Math.min(measuredHeight, viewport.height - margin * 2)
        const preferredLeft =
          selection.anchorClientX + 18 + desktopCardWidth <= viewport.width - margin
            ? selection.anchorClientX + 18
            : selection.anchorClientX - desktopCardWidth - 18
        const left = Math.max(
          margin,
          Math.min(viewport.width - desktopCardWidth - margin, preferredLeft),
        )
        const preferredTop = selection.anchorClientY - 56
        const top = Math.max(
          margin,
          Math.min(viewport.height - effectiveHeight - margin, preferredTop),
        )
        return {
          left: `${Math.round(left)}px`,
          top: `${Math.round(top)}px`,
          width: `${desktopCardWidth}px`,
          maxHeight: `${Math.max(260, viewport.height - margin * 2)}px`,
        }
      })()

  return (
    <div
      className={`floating-composer-backdrop${
        isMobile ? ' floating-composer-backdrop--mobile' : ''
      }${viewport.isKeyboardOpen ? ' is-keyboard-open' : ''}`}
      style={backdropStyle}
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onCancel()
        }
      }}
    >
      <div
        ref={panelRef}
        className={`floating-composer${isMobile ? ' floating-composer--mobile' : ''}`}
        style={desktopPanelStyle}
        role="dialog"
        aria-modal="true"
        aria-label="Nuevo evento seleccionado"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="floating-composer-head">
          <div className="floating-composer-summary">
            <span
              className="calendar-select-dot"
              style={{ backgroundColor: selectedCalendar?.color ?? '#7D987C' }}
              aria-hidden="true"
            />
            <div className="floating-composer-meta">
              <strong className="floating-composer-range">
                {formatTime12h(startTime)} – {formatTime12h(endTime)}
              </strong>
              <span className="floating-composer-sub">
                {formatFullDateEs(date)} · {durationLabel}
              </span>
            </div>
          </div>

          <button
            type="button"
            className="iconbtn floating-composer-close"
            aria-label="Cancelar selección"
            onClick={onCancel}
          >
            ×
          </button>
        </div>

        <form className="floating-composer-form" onSubmit={handleSubmit}>
          <div className="floating-composer-body">
            <div className="field floating-composer-field">
              <label htmlFor="floating-event-title">Nombre del evento</label>
              <input
                ref={titleInputRef}
                id="floating-event-title"
                type="text"
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value)
                  if (error) setError('')
                }}
                placeholder="Ej. Reunión, enfoque, entrenamiento…"
                autoComplete="off"
              />
            </div>

            <div className="floating-composer-grid floating-composer-grid--stack-mobile">
              <div className="field floating-composer-field">
                <label htmlFor="floating-event-calendar">Calendario</label>
                <select
                  id="floating-event-calendar"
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

              <div className="field floating-composer-field">
                <label htmlFor="floating-event-date">Fecha</label>
                <input
                  id="floating-event-date"
                  type="date"
                  value={date}
                  onChange={(event) => handleDateChange(event.target.value)}
                  required
                />
              </div>
            </div>

            <div className="floating-composer-grid floating-composer-grid--times">
              <div className="field floating-composer-field">
                <label htmlFor="floating-event-start">Inicio</label>
                <input
                  id="floating-event-start"
                  type="time"
                  value={startTime}
                  onChange={(event) => handleStartChange(event.target.value)}
                  required
                />
              </div>

              <div className="field floating-composer-field">
                <label htmlFor="floating-event-end">Fin</label>
                <input
                  id="floating-event-end"
                  type="time"
                  value={endTime}
                  onChange={(event) => handleEndChange(event.target.value)}
                  required
                />
              </div>
            </div>

            <div className="field floating-composer-field">
              <label htmlFor="floating-event-reminder">Recordatorio</label>
              <select
                id="floating-event-reminder"
                value={reminderMinutesBefore === null ? '' : String(reminderMinutesBefore)}
                onChange={(event) =>
                  setReminderMinutesBefore(
                    event.target.value === '' ? null : Number(event.target.value),
                  )
                }
              >
                {REMINDER_LEAD_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.value === null ? '' : String(opt.value)}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {error && <p className="form-error">{error}</p>}
          </div>

          <div className="floating-composer-footer">
            <button type="button" className="secondary" onClick={onCancel}>
              Cancelar
            </button>
            <button type="submit" className="primary">
              Guardar
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
