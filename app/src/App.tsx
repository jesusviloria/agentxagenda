import { useEffect, useMemo, useState } from 'react'
import { Sidebar } from './components/layout/Sidebar'
import { Topbar } from './components/layout/Topbar'
import { CalendarManagerModal } from './components/modals/CalendarManagerModal'
import { EventModal } from './components/modals/EventModal'
import { InboxCaptureModal } from './components/modals/InboxCaptureModal'
import { TaskModal } from './components/modals/TaskModal'
import { MOCK_TODAY_HABITS, PAGE_META } from './data/mockData'
import { useAgendaData } from './hooks/useAgendaData'
import { useAppUpdate } from './hooks/useAppUpdate'
import { useAuth } from './hooks/useAuth'
import { useNetworkStatus } from './hooks/useNetworkStatus'
import { useTheme } from './hooks/useTheme'
import { CalendarPage } from './pages/CalendarPage'
import { InboxPage } from './pages/InboxPage'
import { PlaceholderPage } from './pages/PlaceholderPage'
import { SettingsPage } from './pages/SettingsPage'
import { TasksPage } from './pages/TasksPage'
import { TodayPage } from './pages/TodayPage'
import type { AgendaBackupFile } from './services/backup'
import { syncReminderQueueWithBackend } from './services/notifications'
import { agendaStorage } from './services/storage'
import { getCurrentAccessToken } from './services/supabase'
import type {
  CalendarEventInput,
  CalendarEventItem,
  HabitItem,
  NotificationPreferences,
  PageId,
  TaskInput,
  TaskItem,
  TaskPriority,
} from './types/agenda'
import { getBogotaNow, getDefaultEventTimes } from './utils/dateTime'

interface TaskModalState {
  isOpen: boolean
  task: TaskItem | null
  defaultDueDate: string
  defaultPriority: TaskPriority
}

interface EventModalState {
  isOpen: boolean
  event: CalendarEventItem | null
  defaultDate: string
  defaultStartTime: string
  defaultEndTime: string
}

export function App() {
  const { theme, toggleTheme, setThemeMode } = useTheme()
  const isOnline = useNetworkStatus()
  const { hasUpdate, applyUpdate, dismissUpdate } = useAppUpdate()
  const auth = useAuth()
  const [now, setNow] = useState(() => getBogotaNow())
  const [activePage, setActivePage] = useState<PageId>('today')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(() => getBogotaNow().dateKey)
  const [habits, setHabits] = useState<HabitItem[]>(MOCK_TODAY_HABITS)
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreferences>(() =>
    agendaStorage.loadNotificationPrefs(),
  )

  const {
    tasks,
    events,
    inboxItems,
    calendars,
    reminderQueue,
    addTask,
    updateTask,
    toggleTask,
    deleteTask,
    addEvent,
    updateEvent,
    deleteEvent,
    addCalendar,
    updateCalendar,
    toggleCalendarVisibility,
    deleteCalendar,
    addInboxItem,
    deleteInboxItem,
    convertInboxToTask,
    reloadFromStorage,
    reloadReminderQueue,
  } = useAgendaData()

  const calendarColorMap = useMemo(() => {
    const map: Record<string, string> = {}
    for (const cal of calendars) {
      map[cal.id] = cal.color
    }
    return map
  }, [calendars])

  const [isCaptureOpen, setIsCaptureOpen] = useState(false)
  const [isCalendarManagerOpen, setIsCalendarManagerOpen] = useState(false)

  const [taskModal, setTaskModal] = useState<TaskModalState>({
    isOpen: false,
    task: null,
    defaultDueDate: '',
    defaultPriority: 'media',
  })

  const [eventModal, setEventModal] = useState<EventModalState>(() => {
    const defaults = getDefaultEventTimes(now)
    return {
      isOpen: false,
      event: null,
      defaultDate: now.dateKey,
      defaultStartTime: defaults.startTime,
      defaultEndTime: defaults.endTime,
    }
  })

  // Actualizar reloj dinámico en America/Bogota cada 30 segundos
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(getBogotaNow())
    }, 30_000)

    return () => window.clearInterval(timer)
  }, [])

  // Sincronizar automáticamente la cola de recordatorios cuando hay sesión y conexión en producción
  const pendingReminderCount = useMemo(
    () => reminderQueue.filter((item) => !item.synced).length,
    [reminderQueue],
  )

  useEffect(() => {
    if (!isOnline || !auth.session || pendingReminderCount === 0) return

    let cancelled = false
    void getCurrentAccessToken().then(async (accessToken) => {
      if (cancelled || !accessToken) return
      const { syncedCount } = await syncReminderQueueWithBackend(accessToken)
      if (!cancelled && syncedCount > 0) {
        reloadReminderQueue()
      }
    })

    return () => {
      cancelled = true
    }
  }, [isOnline, auth.session, pendingReminderCount, reloadReminderQueue])

  // Navegación profunda al abrir la app desde una notificación push (URL o mensaje del SW)
  useEffect(() => {
    const handleNotificationTarget = (
      itemType: string | null,
      itemId: string | null,
      dateParam: string | null,
    ) => {
      if (itemType === 'event') {
        if (dateParam) setSelectedCalendarDate(dateParam)
        setActivePage('calendar')
        if (itemId) {
          const match = events.find((evt) => evt.id === itemId)
          if (match) {
            setSelectedCalendarDate(match.date)
            setEventModal({
              isOpen: true,
              event: match,
              defaultDate: match.date,
              defaultStartTime: match.startTime,
              defaultEndTime: match.endTime,
            })
          }
        }
      } else if (itemType === 'task') {
        setActivePage('tasks')
        if (itemId) {
          const match = tasks.find((t) => t.id === itemId)
          if (match) {
            setTaskModal({
              isOpen: true,
              task: match,
              defaultDueDate: match.dueDate ?? '',
              defaultPriority: match.priority,
            })
          }
        }
      }
    }

    const params = new URLSearchParams(window.location.search)
    const openType = params.get('open')
    if (openType === 'event' || openType === 'task') {
      handleNotificationTarget(openType, params.get('id'), params.get('date'))
      window.history.replaceState({}, '', window.location.pathname)
    }

    if (!('serviceWorker' in navigator)) return
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'NOTIFICATION_NAVIGATE') {
        const payload = event.data.payload ?? {}
        handleNotificationTarget(payload.itemType ?? null, payload.itemId ?? null, payload.date ?? null)
      }
    }
    navigator.serviceWorker.addEventListener('message', onSwMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleUpdateNotificationPrefs = (next: NotificationPreferences) => {
    setNotificationPrefs(next)
    agendaStorage.saveNotificationPrefs(next)
  }

  const handleBackupRestored = (backup: AgendaBackupFile) => {
    reloadFromStorage()
    setNotificationPrefs(backup.data.notificationPrefs)
    setThemeMode(backup.data.theme)
  }

  const openCreateTask = (defaultDueDate = '', defaultPriority: TaskPriority = 'media') => {
    setTaskModal({
      isOpen: true,
      task: null,
      defaultDueDate,
      defaultPriority,
    })
  }

  const openEditTask = (task: TaskItem) => {
    setTaskModal({
      isOpen: true,
      task,
      defaultDueDate: task.dueDate ?? '',
      defaultPriority: task.priority,
    })
  }

  const handleSaveTask = (input: TaskInput) => {
    if (taskModal.task) {
      updateTask(taskModal.task.id, input)
    } else {
      addTask(input)
    }
  }

  const openCreateEvent = (dateKey: string, suggestedHour?: number) => {
    const freshNow = getBogotaNow()
    setNow(freshNow)
    const defaults = getDefaultEventTimes(freshNow, suggestedHour)
    setEventModal({
      isOpen: true,
      event: null,
      defaultDate: dateKey,
      defaultStartTime: defaults.startTime,
      defaultEndTime: defaults.endTime,
    })
  }

  const openEditEvent = (event: CalendarEventItem) => {
    setEventModal({
      isOpen: true,
      event,
      defaultDate: event.date,
      defaultStartTime: event.startTime,
      defaultEndTime: event.endTime,
    })
  }

  const handleSaveEvent = (input: CalendarEventInput) => {
    if (eventModal.event) {
      updateEvent(eventModal.event.id, input)
    } else {
      addEvent(input)
    }
    setSelectedCalendarDate(input.date)
  }

  const handleOpenCalendarOnDate = (dateKey: string) => {
    setSelectedCalendarDate(dateKey)
    setActivePage('calendar')
  }

  const handleToggleHabit = (habitId: number) => {
    setHabits((current) =>
      current.map((habit) =>
        habit.id === habitId ? { ...habit, done: !habit.done } : habit,
      ),
    )
  }

  return (
    <div className="app">
      <Sidebar activePage={activePage} onSelectPage={setActivePage} />

      <main className="main">
        <Topbar
          sectionTitle={PAGE_META[activePage].title}
          searchQuery={searchQuery}
          theme={theme}
          isOnline={isOnline}
          onSearchChange={setSearchQuery}
          onToggleTheme={toggleTheme}
          onQuickCapture={() => setIsCaptureOpen(true)}
        />

        {hasUpdate && (
          <div className="notice-bar update-bar" role="status" aria-live="polite">
            <span>Nueva versión de Agenda AGENTX lista para actualizar.</span>
            <div className="update-bar-actions">
              <button type="button" className="notice-link" onClick={applyUpdate}>
                Actualizar ahora
              </button>
              <button
                type="button"
                className="ghost-btn"
                aria-label="Cerrar aviso de actualización"
                onClick={dismissUpdate}
              >
                ×
              </button>
            </div>
          </div>
        )}

        {activePage === 'today' && (
          <TodayPage
            now={now}
            tasks={tasks}
            events={events}
            calendars={calendars}
            calendarColorMap={calendarColorMap}
            habits={habits}
            onToggleTask={toggleTask}
            onEditTask={openEditTask}
            onCreateTaskForToday={() => openCreateTask(now.dateKey, 'alta')}
            onCreateEventAt={openCreateEvent}
            onEditEvent={openEditEvent}
            onUpdateEvent={updateEvent}
            onOpenCalendarOnDate={handleOpenCalendarOnDate}
            onToggleHabit={handleToggleHabit}
            onNavigate={setActivePage}
          />
        )}

        {activePage === 'inbox' && (
          <InboxPage
            items={inboxItems}
            now={now}
            searchQuery={searchQuery}
            onCaptureItem={addInboxItem}
            onDeleteItem={deleteInboxItem}
            onConvertToTask={convertInboxToTask}
            onOpenCaptureModal={() => setIsCaptureOpen(true)}
            onNavigate={setActivePage}
          />
        )}

        {activePage === 'tasks' && (
          <TasksPage
            tasks={tasks}
            now={now}
            searchQuery={searchQuery}
            onToggleTask={toggleTask}
            onCreateTask={() => openCreateTask('', 'media')}
            onEditTask={openEditTask}
            onDeleteTask={deleteTask}
          />
        )}

        {activePage === 'calendar' && (
          <CalendarPage
            events={events}
            calendars={calendars}
            calendarColorMap={calendarColorMap}
            now={now}
            selectedDate={selectedCalendarDate}
            onSelectDate={setSelectedCalendarDate}
            onCreateEvent={openCreateEvent}
            onEditEvent={openEditEvent}
            onUpdateEvent={updateEvent}
            onOpenCalendarManager={() => setIsCalendarManagerOpen(true)}
          />
        )}

        {activePage === 'settings' && (
          <SettingsPage
            auth={{
              isConfigured: auth.isConfigured,
              isInitializing: auth.isInitializing,
              userEmail: auth.userEmail,
              status: auth.status,
              pendingEmail: auth.pendingEmail,
              errorMessage: auth.errorMessage,
              onSendEmailAccess: auth.sendEmailAccess,
              onVerifyOtpCode: auth.verifyOtpCode,
              onResetEmailFlow: auth.resetEmailFlow,
              onSignOut: auth.signOut,
            }}
            notificationPrefs={notificationPrefs}
            reminderQueue={reminderQueue}
            onUpdateNotificationPrefs={handleUpdateNotificationPrefs}
            onBackupRestored={handleBackupRestored}
            onReminderQueueUpdated={reloadReminderQueue}
          />
        )}

        {activePage !== 'today' &&
          activePage !== 'inbox' &&
          activePage !== 'tasks' &&
          activePage !== 'calendar' &&
          activePage !== 'settings' && <PlaceholderPage page={activePage} />}
      </main>

      <InboxCaptureModal
        isOpen={isCaptureOpen}
        onClose={() => setIsCaptureOpen(false)}
        onCapture={addInboxItem}
      />

      <TaskModal
        isOpen={taskModal.isOpen}
        todayKey={now.dateKey}
        initialTask={taskModal.task}
        defaultDueDate={taskModal.defaultDueDate}
        defaultPriority={taskModal.defaultPriority}
        defaultTaskReminderMinutes={notificationPrefs.defaultTaskLeadMinutes}
        onClose={() => setTaskModal((current) => ({ ...current, isOpen: false }))}
        onSave={handleSaveTask}
        onDelete={deleteTask}
      />

      <EventModal
        isOpen={eventModal.isOpen}
        initialEvent={eventModal.event}
        calendars={calendars}
        defaultDate={eventModal.defaultDate}
        defaultStartTime={eventModal.defaultStartTime}
        defaultEndTime={eventModal.defaultEndTime}
        defaultReminderMinutes={notificationPrefs.defaultEventLeadMinutes}
        onClose={() => setEventModal((current) => ({ ...current, isOpen: false }))}
        onSave={handleSaveEvent}
        onDelete={deleteEvent}
      />

      <CalendarManagerModal
        isOpen={isCalendarManagerOpen}
        calendars={calendars}
        events={events}
        onClose={() => setIsCalendarManagerOpen(false)}
        onAddCalendar={addCalendar}
        onUpdateCalendar={updateCalendar}
        onToggleVisibility={toggleCalendarVisibility}
        onDeleteCalendar={deleteCalendar}
      />
    </div>
  )
}

export default App
