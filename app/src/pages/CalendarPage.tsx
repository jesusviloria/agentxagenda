import { useEffect, useMemo, useRef } from 'react'
import { EventTimeline } from '../components/calendar/EventTimeline'
import { PageHeader } from '../components/ui/PageHeader'
import { DEFAULT_CALENDAR_ID } from '../data/calendars'
import { PAGE_META } from '../data/mockData'
import type {
  CalendarCategory,
  CalendarEventInput,
  CalendarEventItem,
} from '../types/agenda'
import type { BogotaNow } from '../utils/dateTime'
import {
  addDays,
  formatFullDateEs,
  formatMonthYearEs,
  getWeekDates,
} from '../utils/dateTime'

interface CalendarPageProps {
  events: CalendarEventItem[]
  calendars: CalendarCategory[]
  calendarColorMap: Record<string, string>
  now: BogotaNow
  selectedDate: string
  onSelectDate: (dateKey: string) => void
  onCreateEvent: (dateKey: string, suggestedHour?: number) => void
  onEditEvent: (event: CalendarEventItem) => void
  onUpdateEvent: (id: string, input: CalendarEventInput) => void
  onOpenCalendarManager: () => void
}

const HOUR_HEIGHT = 64

export function CalendarPage({
  events,
  calendars,
  calendarColorMap,
  now,
  selectedDate,
  onSelectDate,
  onCreateEvent,
  onEditEvent,
  onUpdateEvent,
  onOpenCalendarManager,
}: CalendarPageProps) {
  const meta = PAGE_META.calendar
  const scrollRef = useRef<HTMLDivElement | null>(null)

  const weekDays = useMemo(() => getWeekDates(selectedDate), [selectedDate])

  const visibleCalendarIds = useMemo(() => {
    const set = new Set<string>()
    for (const calendar of calendars) {
      if (calendar.visible) set.add(calendar.id)
    }
    return set
  }, [calendars])

  const visibleEvents = useMemo(
    () =>
      events.filter((event) =>
        visibleCalendarIds.has(event.calendarId ?? DEFAULT_CALENDAR_ID),
      ),
    [events, visibleCalendarIds],
  )

  const datesWithEvents = useMemo(() => {
    const set = new Set<string>()
    for (const event of visibleEvents) {
      set.add(event.date)
    }
    return set
  }, [visibleEvents])

  const dayEvents = useMemo(
    () => visibleEvents.filter((event) => event.date === selectedDate),
    [visibleEvents, selectedDate],
  )

  const isViewingToday = selectedDate === now.dateKey
  const visibleCalendarsCount = visibleCalendarIds.size

  const scrollToReferenceHour = (dateKey: string) => {
    const container = scrollRef.current
    if (!container) return

    if (dateKey === now.dateKey) {
      const targetHour = Math.max(0, now.hours - 1)
      container.scrollTop = targetHour * HOUR_HEIGHT
      return
    }

    const firstEvent = visibleEvents
      .filter((event) => event.date === dateKey)
      .sort((a, b) => a.startTime.localeCompare(b.startTime))[0]

    if (firstEvent) {
      const startHour = Number(firstEvent.startTime.split(':')[0] ?? 7)
      container.scrollTop = Math.max(0, startHour - 1) * HOUR_HEIGHT
    } else {
      container.scrollTop = 7 * HOUR_HEIGHT
    }
  }

  useEffect(() => {
    scrollToReferenceHour(selectedDate)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate])

  const handleGoToday = () => {
    if (selectedDate === now.dateKey) {
      scrollToReferenceHour(now.dateKey)
    } else {
      onSelectDate(now.dateKey)
    }
  }

  return (
    <>
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        actionLabel={meta.actionLabel}
        onAction={() => onCreateEvent(selectedDate)}
      />

      <section className="card cal-shell" aria-label="Calendario diario">
        <div className="cal-header">
          <div className="cal-toolbar">
            <div className="cal-month-group">
              <h2 className="cal-month">{formatMonthYearEs(selectedDate)}</h2>
            </div>

            <div className="cal-nav-group">
              <button
                type="button"
                className="iconbtn"
                aria-label="Semana anterior"
                title="Semana anterior"
                onClick={() => onSelectDate(addDays(selectedDate, -7))}
              >
                «
              </button>
              <button
                type="button"
                className="iconbtn"
                aria-label="Día anterior"
                title="Día anterior"
                onClick={() => onSelectDate(addDays(selectedDate, -1))}
              >
                ‹
              </button>
              <button
                type="button"
                className={`cal-today-btn${isViewingToday ? ' is-today' : ''}`}
                onClick={handleGoToday}
              >
                Hoy
              </button>
              <button
                type="button"
                className="iconbtn"
                aria-label="Día siguiente"
                title="Día siguiente"
                onClick={() => onSelectDate(addDays(selectedDate, 1))}
              >
                ›
              </button>
              <button
                type="button"
                className="iconbtn"
                aria-label="Semana siguiente"
                title="Semana siguiente"
                onClick={() => onSelectDate(addDays(selectedDate, 7))}
              >
                »
              </button>
            </div>
          </div>

          <div className="cal-week" role="group" aria-label="Días de la semana">
            {weekDays.map((day) => {
              const isSelected = day.dateKey === selectedDate
              const isToday = day.dateKey === now.dateKey
              const hasEvents = datesWithEvents.has(day.dateKey)

              return (
                <button
                  key={day.dateKey}
                  type="button"
                  className={`cal-day${isSelected ? ' selected' : ''}${isToday ? ' is-today' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => onSelectDate(day.dateKey)}
                >
                  <span>{day.shortLetter}</span>
                  <span className="cal-day-num">{day.dayNumber}</span>
                  <span className={`cal-day-dot${hasEvents ? ' has-events' : ''}`} />
                </button>
              )
            })}
          </div>

          <div className="cal-date-banner">
            <span className="cal-date-text">{formatFullDateEs(selectedDate)}</span>
            <div className="cal-banner-right">
              <span className="cal-day-count">
                {dayEvents.length === 0
                  ? 'Sin eventos'
                  : `${dayEvents.length} ${dayEvents.length === 1 ? 'evento' : 'eventos'}`}
              </span>
              <button
                type="button"
                className="cal-manage-trigger"
                onClick={onOpenCalendarManager}
              >
                <span className="cal-manage-dots" aria-hidden="true">
                  {calendars.slice(0, 3).map((cal) => (
                    <span
                      key={cal.id}
                      className="cal-manage-dot"
                      style={{ backgroundColor: cal.color }}
                    />
                  ))}
                </span>
                Calendarios ({visibleCalendarsCount}/{calendars.length})
              </button>
            </div>
          </div>
        </div>

        <div className="cal-timeline-scroll" ref={scrollRef}>
          <EventTimeline
            events={dayEvents}
            calendarColorMap={calendarColorMap}
            baseDate={selectedDate}
            windowStartMinutes={0}
            windowEndMinutes={1440}
            hourHeight={HOUR_HEIGHT}
            now={now}
            showNowLine={isViewingToday}
            onCreateEventAt={onCreateEvent}
            onEditEvent={onEditEvent}
            onUpdateEvent={onUpdateEvent}
          />
        </div>
      </section>
    </>
  )
}
