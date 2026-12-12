import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { EventTimeline } from '../components/calendar/EventTimeline'
import { FloatingEventComposer } from '../components/calendar/FloatingEventComposer'
import { CalendarMonthView, CalendarYearView } from '../components/calendar/MonthYearViews'
import { MultiDayTimeline } from '../components/calendar/MultiDayTimeline'
import { SelectedEventBar } from '../components/calendar/SelectedEventBar'
import { PageHeader } from '../components/ui/PageHeader'
import { DEFAULT_CALENDAR_ID } from '../data/calendars'
import { PAGE_META } from '../data/mockData'
import { agendaStorage } from '../services/storage'
import type {
  CalendarCategory,
  CalendarEventInput,
  CalendarEventItem,
  CalendarViewMode,
  TaskDisplayItem,
  TaskItem,
} from '../types/agenda'
import {
  attachCalendarPinchZoom,
  clampHourHeight,
  computeAnchoredScrollTop,
  computeFocalAnchorMinutes,
  DEFAULT_HOUR_HEIGHT,
  getCalendarHourGridElement,
  MAX_HOUR_HEIGHT,
  MIN_HOUR_HEIGHT,
  ZOOM_STEP,
} from '../utils/calendarGestures'
import type {
  CalendarGestureMode,
  CalendarProvisionalSelection,
} from '../utils/calendarGestures'
import type { BogotaNow } from '../utils/dateTime'
import {
  addDays,
  addMonthsClamped,
  addYearsClamped,
  buildDateKey,
  formatFullDateEs,
  formatMonthYearEs,
  formatShortDueDate,
  getRangeDates,
  getWeekDates,
  parseDateKey,
} from '../utils/dateTime'
import { expandTasksForRange } from '../utils/recurrence'

interface CalendarPageProps {
  events: CalendarEventItem[]
  tasks: TaskItem[]
  calendars: CalendarCategory[]
  calendarColorMap: Record<string, string>
  defaultReminderMinutes: number | null
  now: BogotaNow
  selectedDate: string
  selectedEventId: string | null
  onSelectEvent: (eventId: string | null) => void
  onSelectDate: (dateKey: string) => void
  onCreateEvent: (dateKey: string, suggestedHour?: number) => void
  onSaveNewEvent: (input: CalendarEventInput) => void
  onCreateTaskOnDate: (dateKey: string) => void
  onOpenEventDetail: (event: CalendarEventItem) => void
  onEditEventForm: (event: CalendarEventItem) => void
  onDuplicateEvent: (event: CalendarEventItem) => CalendarEventItem
  onDeleteEvent: (id: string) => void
  onUpdateEvent: (id: string, input: CalendarEventInput) => void
  onOpenTaskDetail: (task: TaskDisplayItem) => void
  onToggleTask: (task: TaskDisplayItem) => void
  onOpenCalendarManager: () => void
}

const VIEW_MODES: Array<{ value: CalendarViewMode; label: string }> = [
  { value: 'day', label: 'Día' },
  { value: '3days', label: '3 días' },
  { value: 'week', label: 'Semana' },
  { value: 'month', label: 'Mes' },
  { value: 'year', label: 'Año' },
]

export function CalendarPage({
  events,
  tasks,
  calendars,
  calendarColorMap,
  defaultReminderMinutes,
  now,
  selectedDate,
  selectedEventId,
  onSelectEvent,
  onSelectDate,
  onCreateEvent,
  onSaveNewEvent,
  onCreateTaskOnDate,
  onOpenEventDetail,
  onEditEventForm,
  onDuplicateEvent,
  onDeleteEvent,
  onUpdateEvent,
  onOpenTaskDetail,
  onToggleTask,
  onOpenCalendarManager,
}: CalendarPageProps) {
  const meta = PAGE_META.calendar
  const [viewMode, setViewMode] = useState<CalendarViewMode>('day')
  const [hourHeight, setHourHeight] = useState<number>(() =>
    clampHourHeight(agendaStorage.loadCalendarZoom(DEFAULT_HOUR_HEIGHT)),
  )
  const [provisionalSelection, setProvisionalSelection] =
    useState<CalendarProvisionalSelection | null>(null)
  const [composerSessionId, setComposerSessionId] = useState(0)
  const [isComposerOpen, setIsComposerOpen] = useState(false)

  const hourHeightRef = useRef(hourHeight)
  useEffect(() => {
    hourHeightRef.current = hourHeight
  }, [hourHeight])

  const timelineWrapperRef = useRef<HTMLDivElement | null>(null)
  const [timelineWrapperEl, setTimelineWrapperEl] = useState<HTMLDivElement | null>(null)
  const handleTimelineWrapperRef = useCallback((node: HTMLDivElement | null) => {
    timelineWrapperRef.current = node
    setTimelineWrapperEl(node)
  }, [])

  const pendingAnchorScrollRef = useRef<{
    anchorMinutes: number
    anchorViewportY: number
    hourGridTopDoc: number
  } | null>(null)

  const gestureModeRef = useRef<CalendarGestureMode>('idle')
  const cancelSubGesturesRef = useRef<(() => void) | null>(null)

  const registerCancelSubGestures = useCallback((fn: (() => void) | null) => {
    cancelSubGesturesRef.current = fn
  }, [])

  const weekDays = useMemo(() => getWeekDates(selectedDate), [selectedDate])
  const threeDays = useMemo(() => getRangeDates(selectedDate, 3), [selectedDate])

  // Ventana exacta de expansión de recurrencias para la vista activa
  const { rangeStart, rangeEnd } = useMemo(() => {
    const { year, month } = parseDateKey(selectedDate)
    if (viewMode === 'year') {
      return {
        rangeStart: buildDateKey(year, 1, 1),
        rangeEnd: buildDateKey(year, 12, 31),
      }
    }
    if (viewMode === 'month') {
      return {
        rangeStart: addDays(buildDateKey(year, month, 1), -7),
        rangeEnd: addDays(buildDateKey(year, month, 28), 14),
      }
    }
    if (viewMode === 'week') {
      return {
        rangeStart: weekDays[0].dateKey,
        rangeEnd: weekDays[6].dateKey,
      }
    }
    if (viewMode === '3days') {
      return {
        rangeStart: threeDays[0].dateKey,
        rangeEnd: threeDays[2].dateKey,
      }
    }
    return {
      rangeStart: weekDays[0].dateKey,
      rangeEnd: weekDays[6].dateKey,
    }
  }, [selectedDate, viewMode, weekDays, threeDays])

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

  const selectedEvent = useMemo(
    () => (selectedEventId ? (visibleEvents.find((e) => e.id === selectedEventId) ?? null) : null),
    [selectedEventId, visibleEvents],
  )

  const visibleTasksInRange = useMemo(() => {
    const expanded = expandTasksForRange(tasks, rangeStart, rangeEnd)
    return expanded.filter((task) => {
      if (!task.dueDate) return false
      if (!task.calendarId) return true
      return visibleCalendarIds.has(task.calendarId)
    })
  }, [tasks, rangeStart, rangeEnd, visibleCalendarIds])

  const datesWithActivity = useMemo(() => {
    const set = new Set<string>()
    for (const event of visibleEvents) set.add(event.date)
    for (const task of visibleTasksInRange) {
      if (task.dueDate) set.add(task.dueDate)
    }
    return set
  }, [visibleEvents, visibleTasksInRange])

  const dayEvents = useMemo(
    () => visibleEvents.filter((event) => event.date === selectedDate),
    [visibleEvents, selectedDate],
  )

  const dayTasks = useMemo(
    () => visibleTasksInRange.filter((task) => task.dueDate === selectedDate),
    [visibleTasksInRange, selectedDate],
  )

  const dayAllDayTasks = useMemo(() => dayTasks.filter((t) => !t.dueTime), [dayTasks])
  const dayTimedTasks = useMemo(() => dayTasks.filter((t) => Boolean(t.dueTime)), [dayTasks])

  const isViewingToday = selectedDate === now.dateKey
  const visibleCalendarsCount = visibleCalendarIds.size
  const isTimelineView = viewMode === 'day' || viewMode === '3days' || viewMode === 'week'

  const applyZoomAnchored = useCallback(
    (
      nextHeightRaw: number,
      anchorMinutes?: number,
      anchorViewportY?: number,
      anchorHourGridTopDoc?: number,
      persist: boolean = false,
    ) => {
      const nextHeight = clampHourHeight(nextHeightRaw)
      if (nextHeight === hourHeightRef.current) {
        if (persist) agendaStorage.saveCalendarZoom(nextHeight)
        return
      }

      const wrapper = timelineWrapperRef.current
      const hourGridEl = wrapper ? getCalendarHourGridElement(wrapper) : null
      const hourGridTopDoc =
        anchorHourGridTopDoc ??
        (hourGridEl ? hourGridEl.getBoundingClientRect().top + window.scrollY : undefined)

      if (
        hourGridTopDoc !== undefined &&
        anchorMinutes !== undefined &&
        anchorViewportY !== undefined
      ) {
        pendingAnchorScrollRef.current = {
          anchorMinutes,
          anchorViewportY,
          hourGridTopDoc,
        }
      } else {
        pendingAnchorScrollRef.current = null
      }

      hourHeightRef.current = nextHeight
      setHourHeight(nextHeight)
      if (persist) agendaStorage.saveCalendarZoom(nextHeight)
    },
    [],
  )

  // Aplicar el ajuste de scroll focal exactamente tras el commit del nuevo hourHeight en el DOM
  useLayoutEffect(() => {
    const pending = pendingAnchorScrollRef.current
    if (!pending) return
    pendingAnchorScrollRef.current = null
    const desiredScrollY = computeAnchoredScrollTop(
      pending.hourGridTopDoc,
      pending.anchorMinutes,
      hourHeight,
      pending.anchorViewportY,
    )
    window.scrollTo({ top: desiredScrollY, behavior: 'auto' })
  }, [hourHeight])

  const updateZoom = (nextHeight: number) => {
    const wrapper = timelineWrapperRef.current
    if (wrapper) {
      const hourGridEl = getCalendarHourGridElement(wrapper)
      const viewportMid = window.innerHeight * 0.45
      const rect = hourGridEl.getBoundingClientRect()
      const hourGridTopDoc = rect.top + window.scrollY
      const anchorMinutes = computeFocalAnchorMinutes(
        viewportMid,
        rect.top,
        hourHeightRef.current,
      )
      applyZoomAnchored(nextHeight, anchorMinutes, viewportMid, hourGridTopDoc, true)
    } else {
      applyZoomAnchored(nextHeight, undefined, undefined, undefined, true)
    }
  }

  // Auto-desplazamiento en el ÚNICO scroll principal al cambiar vista horaria o fecha
  useEffect(() => {
    if (!isTimelineView || !timelineWrapperEl) return

    const timer = window.setTimeout(() => {
      const hourGridEl = getCalendarHourGridElement(timelineWrapperEl)
      const targetHour =
        selectedDate === now.dateKey
          ? Math.max(0, now.hours - 1)
          : (() => {
              const firstEvt = dayEvents
                .slice()
                .sort((a, b) => a.startTime.localeCompare(b.startTime))[0]
              if (firstEvt) return Math.max(0, Number(firstEvt.startTime.split(':')[0] ?? 7) - 1)
              return 7
            })()

      const hourGridTopDoc = hourGridEl.getBoundingClientRect().top + window.scrollY
      const targetScrollY = Math.max(0, hourGridTopDoc + targetHour * hourHeightRef.current - 90)
      window.scrollTo({ top: targetScrollY, behavior: 'auto' })
    }, 30)

    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, selectedDate, timelineWrapperEl])

  // ============================================================================
  // Máquina de estados unificada para Pinch-to-Zoom estable en Día, 3 días y Semana:
  // - Asociada siempre al nodo DOM realmente montado (`timelineWrapperEl`) y al `viewMode` activo.
  // - Limpieza completa de listeners y estados al cambiar de vista o desmontar.
  // - Punto focal exacto calculado sobre `[data-cal-hour-grid="true"]` (descontando encabezados sticky).
  // - Soporta inicio con dedos muy cercanos y entrada desde scroll vertical en curso.
  // ============================================================================
  useEffect(() => {
    if (!isTimelineView || !timelineWrapperEl) return

    return attachCalendarPinchZoom(timelineWrapperEl, {
      getHourHeight: () => hourHeightRef.current,
      getGestureMode: () => gestureModeRef.current,
      setGestureMode: (mode) => {
        gestureModeRef.current = mode
      },
      onCancelSubGestures: () => {
        cancelSubGesturesRef.current?.()
      },
      onApplyZoom: ({ nextHeight, anchorMinutes, anchorViewportY, hourGridTopDoc }) => {
        applyZoomAnchored(nextHeight, anchorMinutes, anchorViewportY, hourGridTopDoc, false)
      },
      onPersistZoom: (height) => {
        agendaStorage.saveCalendarZoom(height)
      },
    })
  }, [isTimelineView, timelineWrapperEl, viewMode, applyZoomAnchored])

  const handleNavigateStep = (direction: -1 | 1, large: boolean = false) => {
    onSelectEvent(null)
    setProvisionalSelection(null)
    setIsComposerOpen(false)
    if (viewMode === 'year') {
      onSelectDate(addYearsClamped(selectedDate, direction))
      return
    }
    if (viewMode === 'month') {
      onSelectDate(
        large
          ? addYearsClamped(selectedDate, direction)
          : addMonthsClamped(selectedDate, direction),
      )
      return
    }
    if (viewMode === 'week') {
      onSelectDate(addDays(selectedDate, direction * (large ? 28 : 7)))
      return
    }
    if (viewMode === '3days') {
      onSelectDate(addDays(selectedDate, direction * (large ? 7 : 3)))
      return
    }
    onSelectDate(addDays(selectedDate, direction * (large ? 7 : 1)))
  }

  const handleGoToday = () => {
    onSelectEvent(null)
    onSelectDate(now.dateKey)
  }

  const handleSwitchView = (nextMode: CalendarViewMode) => {
    cancelSubGesturesRef.current?.()
    pendingAnchorScrollRef.current = null
    gestureModeRef.current = 'idle'
    onSelectEvent(null)
    setProvisionalSelection(null)
    setIsComposerOpen(false)
    setViewMode(nextMode)
  }

  const handleSelectionComplete = useCallback(
    (selection: CalendarProvisionalSelection) => {
      onSelectEvent(null)
      setProvisionalSelection(selection)
      setComposerSessionId((id) => id + 1)
      setIsComposerOpen(true)
    },
    [onSelectEvent],
  )

  const handleCancelComposer = useCallback(() => {
    setIsComposerOpen(false)
    setProvisionalSelection(null)
  }, [])

  const handleSaveComposer = useCallback(
    (input: CalendarEventInput) => {
      onSaveNewEvent(input)
      setIsComposerOpen(false)
      setProvisionalSelection(null)
    },
    [onSaveNewEvent],
  )

  const zoomPercent = Math.round((hourHeight / DEFAULT_HOUR_HEIGHT) * 100)
  const { year } = parseDateKey(selectedDate)

  const headingTitle =
    viewMode === 'year'
      ? `${year}`
      : viewMode === '3days'
        ? `${formatShortDueDate(threeDays[0].dateKey, now.dateKey)} – ${formatShortDueDate(threeDays[2].dateKey, now.dateKey)}`
        : formatMonthYearEs(selectedDate)

  return (
    <>
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        actionLabel={meta.actionLabel}
        onAction={() => onCreateEvent(selectedDate)}
      />

      <section className="card cal-shell cal-shell--single-scroll" aria-label="Calendario">
        <div className="cal-header">
          <div className="cal-toolbar">
            <div className="cal-month-group">
              <h2 className="cal-month">{headingTitle}</h2>
            </div>

            <div className="cal-nav-group">
              <button
                type="button"
                className="iconbtn"
                aria-label="Retroceder período amplio"
                onClick={() => handleNavigateStep(-1, true)}
              >
                «
              </button>
              <button
                type="button"
                className="iconbtn"
                aria-label="Anterior"
                onClick={() => handleNavigateStep(-1, false)}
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
                aria-label="Siguiente"
                onClick={() => handleNavigateStep(1, false)}
              >
                ›
              </button>
              <button
                type="button"
                className="iconbtn"
                aria-label="Avanzar período amplio"
                onClick={() => handleNavigateStep(1, true)}
              >
                »
              </button>
            </div>
          </div>

          <div className="cal-controls-row">
            <div className="tabs cal-view-tabs" role="tablist" aria-label="Vista del calendario">
              {VIEW_MODES.map((mode) => (
                <button
                  key={mode.value}
                  type="button"
                  role="tab"
                  aria-selected={viewMode === mode.value}
                  className={viewMode === mode.value ? 'active' : undefined}
                  onClick={() => handleSwitchView(mode.value)}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            <div className="cal-controls-right">
              {isTimelineView && (
                <div className="cal-zoom-controls" role="group" aria-label="Escala del calendario">
                  <button
                    type="button"
                    className="cal-zoom-btn"
                    aria-label="Alejar escala del calendario"
                    disabled={hourHeight <= MIN_HOUR_HEIGHT}
                    onClick={() => updateZoom(hourHeight - ZOOM_STEP)}
                  >
                    −
                  </button>
                  <button
                    type="button"
                    className="cal-zoom-reset"
                    title="Restablecer escala al 100%"
                    onClick={() => updateZoom(DEFAULT_HOUR_HEIGHT)}
                  >
                    {zoomPercent}%
                  </button>
                  <button
                    type="button"
                    className="cal-zoom-btn"
                    aria-label="Acercar escala del calendario"
                    disabled={hourHeight >= MAX_HOUR_HEIGHT}
                    onClick={() => updateZoom(hourHeight + ZOOM_STEP)}
                  >
                    +
                  </button>
                </div>
              )}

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

          {viewMode === 'day' && (
            <>
              <div className="cal-week" role="group" aria-label="Días de la semana">
                {weekDays.map((day) => {
                  const isSelected = day.dateKey === selectedDate
                  const isToday = day.dateKey === now.dateKey
                  const hasItems = datesWithActivity.has(day.dateKey)

                  return (
                    <button
                      key={day.dateKey}
                      type="button"
                      className={`cal-day${isSelected ? ' selected' : ''}${isToday ? ' is-today' : ''}`}
                      aria-pressed={isSelected}
                      onClick={() => {
                        onSelectEvent(null)
                        onSelectDate(day.dateKey)
                      }}
                    >
                      <span>{day.shortLetter}</span>
                      <span className="cal-day-num">{day.dayNumber}</span>
                      <span className={`cal-day-dot${hasItems ? ' has-events' : ''}`} />
                    </button>
                  )
                })}
              </div>

              <div className="cal-date-banner">
                <span className="cal-date-text">{formatFullDateEs(selectedDate)}</span>
                <div className="cal-banner-right">
                  <span className="cal-day-count">
                    {dayEvents.length} {dayEvents.length === 1 ? 'evento' : 'eventos'} ·{' '}
                    {dayTasks.length} {dayTasks.length === 1 ? 'tarea' : 'tareas'}
                  </span>
                  <button
                    type="button"
                    className="secondary cal-add-task-btn"
                    onClick={() => onCreateTaskOnDate(selectedDate)}
                  >
                    ＋ Tarea
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {viewMode === 'day' && dayAllDayTasks.length > 0 && (
          <div className="cal-allday-strip" aria-label="Tareas de todo el día">
            <span className="cal-allday-strip-label">Todo el día</span>
            <div className="cal-allday-strip-list">
              {dayAllDayTasks.map((task) => {
                const color =
                  calendarColorMap[task.calendarId ?? 'cal_tasks'] ??
                  calendarColorMap[DEFAULT_CALENDAR_ID] ??
                  '#EAB308'
                return (
                  <div
                    key={task.id}
                    className={`cal-allday-chip${task.completed ? ' is-done' : ''}`}
                    style={{ '--event-color': color } as CSSProperties}
                    onClick={() => onOpenTaskDetail(task)}
                  >
                    <button
                      type="button"
                      className={`cal-task-check${task.completed ? ' done' : ''}`}
                      aria-pressed={task.completed}
                      aria-label={`Marcar tarea: ${task.title}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onToggleTask(task)
                      }}
                    >
                      {task.completed ? '✓' : ''}
                    </button>
                    <span className={task.completed ? 'done' : undefined}>
                      {task.title}
                      {task.effectiveRecurrenceRule ? ' · ↻' : ''}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {isTimelineView && (
          <div
            className="cal-timeline-flow"
            data-cal-view={viewMode}
            ref={handleTimelineWrapperRef}
          >
            {viewMode === 'day' ? (
              <EventTimeline
                events={dayEvents}
                timedTasks={dayTimedTasks}
                calendarColorMap={calendarColorMap}
                baseDate={selectedDate}
                windowStartMinutes={0}
                windowEndMinutes={1440}
                hourHeight={hourHeight}
                now={now}
                showNowLine={isViewingToday}
                selectedEventId={selectedEventId}
                provisionalSelection={provisionalSelection}
                gestureModeRef={gestureModeRef}
                registerCancelSubGestures={registerCancelSubGestures}
                onSelectEvent={onSelectEvent}
                onSelectionChange={setProvisionalSelection}
                onSelectionComplete={handleSelectionComplete}
                onOpenEventDetail={onOpenEventDetail}
                onUpdateEvent={onUpdateEvent}
                onOpenTask={onOpenTaskDetail}
                onToggleTask={onToggleTask}
              />
            ) : (
              <MultiDayTimeline
                days={viewMode === '3days' ? threeDays : weekDays}
                events={visibleEvents}
                tasks={visibleTasksInRange}
                calendarColorMap={calendarColorMap}
                hourHeight={hourHeight}
                now={now}
                selectedDate={selectedDate}
                selectedEventId={selectedEventId}
                provisionalSelection={provisionalSelection}
                gestureModeRef={gestureModeRef}
                registerCancelSubGestures={registerCancelSubGestures}
                onSelectDate={(dateKey) => {
                  cancelSubGesturesRef.current?.()
                  pendingAnchorScrollRef.current = null
                  gestureModeRef.current = 'idle'
                  onSelectEvent(null)
                  onSelectDate(dateKey)
                  setViewMode('day')
                }}
                onSelectEvent={onSelectEvent}
                onSelectionChange={setProvisionalSelection}
                onSelectionComplete={handleSelectionComplete}
                onOpenEventDetail={onOpenEventDetail}
                onUpdateEvent={onUpdateEvent}
                onOpenTask={onOpenTaskDetail}
                onToggleTask={onToggleTask}
              />
            )}
          </div>
        )}

        {viewMode === 'month' && (
          <CalendarMonthView
            selectedDate={selectedDate}
            now={now}
            events={visibleEvents}
            tasks={visibleTasksInRange}
            calendarColorMap={calendarColorMap}
            onSelectDate={onSelectDate}
            onOpenDayView={(dateKey) => {
              onSelectDate(dateKey)
              setViewMode('day')
            }}
            onCreateEvent={onCreateEvent}
            onCreateTask={onCreateTaskOnDate}
            onEditEvent={onOpenEventDetail}
            onOpenTask={onOpenTaskDetail}
            onToggleTask={onToggleTask}
          />
        )}

        {viewMode === 'year' && (
          <CalendarYearView
            selectedDate={selectedDate}
            now={now}
            events={visibleEvents}
            tasks={visibleTasksInRange}
            onSelectMonth={(dateKey) => {
              onSelectDate(dateKey)
              setViewMode('month')
            }}
            onSelectDay={(dateKey) => {
              onSelectDate(dateKey)
              setViewMode('day')
            }}
          />
        )}
      </section>

      {selectedEvent && !isComposerOpen && (
        <SelectedEventBar
          key={selectedEvent.id}
          event={selectedEvent}
          calendarColorMap={calendarColorMap}
          onOpenDetail={onOpenEventDetail}
          onEdit={onEditEventForm}
          onDuplicate={(evt) => {
            onDuplicateEvent(evt)
          }}
          onDelete={onDeleteEvent}
          onClear={() => onSelectEvent(null)}
        />
      )}

      {isComposerOpen && provisionalSelection && (
        <FloatingEventComposer
          key={composerSessionId}
          selection={provisionalSelection}
          calendars={calendars}
          defaultReminderMinutes={defaultReminderMinutes}
          onChangeSelection={setProvisionalSelection}
          onSave={handleSaveComposer}
          onCancel={handleCancelComposer}
        />
      )}
    </>
  )
}
