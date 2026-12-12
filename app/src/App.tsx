import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Sidebar } from './components/layout/Sidebar'
import { Topbar } from './components/layout/Topbar'
import { CalendarManagerModal } from './components/modals/CalendarManagerModal'
import { EventDetailModal } from './components/modals/EventDetailModal'
import { EventModal } from './components/modals/EventModal'
import { InboxCaptureModal } from './components/modals/InboxCaptureModal'
import { PAGE_META } from './data/mockData'
import { useAgendaData } from './hooks/useAgendaData'
import { useAppUpdate } from './hooks/useAppUpdate'
import { useAuth } from './hooks/useAuth'
import { useNetworkStatus } from './hooks/useNetworkStatus'
import { useTheme } from './hooks/useTheme'
import { useWorkspaceModules } from './hooks/useWorkspaceModules'
import { CalendarPage } from './pages/CalendarPage'
import { FinancePage } from './pages/FinancePage'
import { HabitsPage } from './pages/HabitsPage'
import { HomePage } from './pages/HomePage'
import { InboxPage } from './pages/InboxPage'
import { NotesPage } from './pages/NotesPage'
import { PlaceholderPage } from './pages/PlaceholderPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { SettingsPage } from './pages/SettingsPage'
import { TaskDetailPage } from './pages/TaskDetailPage'
import { TaskFormPage } from './pages/TaskFormPage'
import { TasksPage } from './pages/TasksPage'
import { TodayPage } from './pages/TodayPage'
import type { BackupModuleId } from './services/backup/backupSchema'
import { syncReminderQueueWithBackend } from './services/notifications'
import { projectLogRepository } from './services/repositories/projectLogRepository'
import { agendaStorage } from './services/storage'
import { getCurrentAccessToken } from './services/supabase'
import type { ThemeMode } from './services/theme'
import type {
  CalendarEventInput,
  CalendarEventItem,
  NotificationPreferences,
  PageId,
  TaskDisplayItem,
  TaskEditScope,
  TaskInput,
  TaskPriority,
} from './types/agenda'
import { addDays, getBogotaNow, getDefaultEventTimes } from './utils/dateTime'
import {
  buildPostSeriesSaveSnapshot,
  expandTasksForRange,
  resolveSeriesMasterForEdit,
} from './utils/recurrence'

type TaskScreenState =
  | {
      kind: 'detail'
      taskSnapshot: TaskDisplayItem
      returnPage: PageId
    }
  | {
      kind: 'create'
      defaultDueDate: string
      defaultPriority: TaskPriority
      defaultProjectId?: string | null
      returnPage: PageId
    }
  | {
      kind: 'edit'
      task: TaskDisplayItem
      originTask: TaskDisplayItem
      scope: TaskEditScope
      returnPage: PageId
    }

interface EventModalState {
  isOpen: boolean
  event: CalendarEventItem | null
  duplicateFrom: CalendarEventItem | null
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
  const [activePage, setActivePage] = useState<PageId>('home')
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(() => getBogotaNow().dateKey)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null)
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreferences>(() =>
    agendaStorage.loadNotificationPrefs(),
  )
  const [taskScreen, setTaskScreen] = useState<TaskScreenState | null>(null)

  const workspace = useWorkspaceModules()

  const {
    tasks,
    events,
    inboxItems,
    calendars,
    reminderQueue,
    taskSyncStatus,
    pendingTaskSyncCount,
    taskSyncError,
    lastSyncedAt,
    syncTasksNow,
    addTask,
    updateTask,
    toggleTask,
    rescheduleTask,
    setProjectNextAction,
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
  } = useAgendaData({
    userId: auth.session?.user?.id ?? null,
    isOnline,
    isSupabaseConfigured: auth.isConfigured,
  })

  const calendarColorMap = useMemo(() => {
    const map: Record<string, string> = {}
    for (const cal of calendars) {
      map[cal.id] = cal.color
    }
    return map
  }, [calendars])

  const [isCaptureOpen, setIsCaptureOpen] = useState(false)
  const [isCalendarManagerOpen, setIsCalendarManagerOpen] = useState(false)
  const [detailEventId, setDetailEventId] = useState<string | null>(null)
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null)

  const detailEvent = useMemo(
    () => (detailEventId ? (events.find((e) => e.id === detailEventId) ?? null) : null),
    [detailEventId, events],
  )

  const [eventModal, setEventModal] = useState<EventModalState>(() => {
    const defaults = getDefaultEventTimes(now)
    return {
      isOpen: false,
      event: null,
      duplicateFrom: null,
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

  // Resolver la versión viva de la tarea abierta en pantalla completa de detalle
  const resolvedDetailTask = useMemo<TaskDisplayItem | null>(() => {
    if (taskScreen?.kind !== 'detail') return null
    const snap = taskScreen.taskSnapshot
    const focusDate = snap.dueDate ?? snap.occurrenceDate ?? now.dateKey
    const expanded = expandTasksForRange(
      tasks,
      addDays(focusDate, -30),
      addDays(focusDate, 30),
    )

    const exact = expanded.find((item) => item.id === snap.id)
    if (exact) return exact

    if (snap.parentTaskId && snap.occurrenceDate) {
      const byOccurrence = expanded.find(
        (item) =>
          item.parentTaskId === snap.parentTaskId &&
          item.occurrenceDate === snap.occurrenceDate,
      )
      if (byOccurrence) return byOccurrence
    }

    const rawMatch = tasks.find((t) => t.id === snap.id && !t.deletedAt)
    return rawMatch ?? null
  }, [taskScreen, tasks, now.dateKey])

  // Navegación profunda al abrir la app desde una notificación push (URL o mensaje del SW)
  useEffect(() => {
    const handleNotificationTarget = (
      itemType: string | null,
      itemId: string | null,
      dateParam: string | null,
    ) => {
      if (itemType === 'event') {
        setTaskScreen(null)
        if (dateParam) setSelectedCalendarDate(dateParam)
        setActivePage('calendar')
        if (itemId) {
          const match = events.find((evt) => evt.id === itemId)
          if (match) {
            setSelectedCalendarDate(match.date)
            setDetailEventId(match.id)
          }
        }
      } else if (itemType === 'task') {
        setActivePage('tasks')
        if (itemId) {
          const refDate = dateParam || now.dateKey
          const expanded = expandTasksForRange(
            tasks,
            addDays(refDate, -14),
            addDays(refDate, 30),
          )
          const match = expanded.find((t) => t.id === itemId)
          if (match) {
            setTaskScreen({
              kind: 'detail',
              taskSnapshot: match,
              returnPage: 'tasks',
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

  const handleSelectPage = (page: PageId) => {
    // Cerrar teclado virtual residual y restablecer desplazamiento al cambiar de sección
    const activeEl = document.activeElement as HTMLElement | null
    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')) {
      activeEl.blur()
    }
    setSelectedEventId(null)
    setTaskScreen(null)
    setActivePage(page)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const handleUpdateNotificationPrefs = (next: NotificationPreferences) => {
    setNotificationPrefs(next)
    agendaStorage.saveNotificationPrefs(next)
  }

  const handleModuleBackupImported = (
    _appliedModules: BackupModuleId[],
    appliedTheme?: ThemeMode,
  ) => {
    reloadFromStorage()
    reloadReminderQueue()
    workspace.reloadWorkspaceFromStorage()
    setNotificationPrefs(agendaStorage.loadNotificationPrefs())
    if (appliedTheme) {
      setThemeMode(appliedTheme)
    }
  }

  // Navegación de pantallas completas de tareas (CERO modales / pop-ups)
  const openCreateTaskScreen = (
    defaultDueDate = '',
    defaultPriority: TaskPriority = 'media',
    returnPage: PageId = activePage,
    defaultProjectId: string | null = null,
  ) => {
    setTaskScreen({
      kind: 'create',
      defaultDueDate,
      defaultPriority,
      defaultProjectId,
      returnPage,
    })
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const openTaskDetailScreen = (task: TaskDisplayItem, returnPage: PageId = activePage) => {
    setTaskScreen({
      kind: 'detail',
      taskSnapshot: task,
      returnPage,
    })
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const openEditTaskScreen = (
    task: TaskDisplayItem,
    scope: TaskEditScope,
    returnPage: PageId,
  ) => {
    const editTarget =
      scope === 'series' ? resolveSeriesMasterForEdit(tasks, task) : task
    setTaskScreen({
      kind: 'edit',
      task: editTarget,
      originTask: task,
      scope,
      returnPage,
    })
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const handleSaveTaskForm = (input: TaskInput) => {
    if (!taskScreen) return
    if (taskScreen.kind === 'create') {
      addTask(input)
      setActivePage(taskScreen.returnPage)
      setTaskScreen(null)
      return
    }

    if (taskScreen.kind === 'edit') {
      const saved = updateTask(taskScreen.task, input, taskScreen.scope)
      if (saved) {
        const nextSnapshot: TaskDisplayItem =
          taskScreen.scope === 'series'
            ? buildPostSeriesSaveSnapshot(saved, taskScreen.originTask)
            : {
                ...saved,
                isVirtualOccurrence: false,
                seriesMasterId: taskScreen.task.seriesMasterId ?? saved.parentTaskId ?? null,
                effectiveRecurrenceRule:
                  taskScreen.task.effectiveRecurrenceRule ?? saved.recurrenceRule ?? null,
                effectiveRecurrenceEndDate:
                  taskScreen.task.effectiveRecurrenceEndDate ?? saved.recurrenceEndDate ?? null,
              }

        setTaskScreen({
          kind: 'detail',
          taskSnapshot: nextSnapshot,
          returnPage: taskScreen.returnPage,
        })
      } else {
        setTaskScreen(null)
      }
    }
  }

  const openCreateEvent = (dateKey: string, suggestedHour?: number) => {
    const freshNow = getBogotaNow()
    setNow(freshNow)
    const defaults = getDefaultEventTimes(freshNow, suggestedHour)
    setDetailEventId(null)
    setEventModal({
      isOpen: true,
      event: null,
      duplicateFrom: null,
      defaultDate: dateKey,
      defaultStartTime: defaults.startTime,
      defaultEndTime: defaults.endTime,
    })
  }

  const openEventDetail = (event: CalendarEventItem) => {
    setDetailEventId(event.id)
  }

  const openEditEvent = (event: CalendarEventItem) => {
    setDetailEventId(null)
    setEventModal({
      isOpen: true,
      event,
      duplicateFrom: null,
      defaultDate: event.date,
      defaultStartTime: event.startTime,
      defaultEndTime: event.endTime,
    })
  }

  const duplicateEventImmediately = (event: CalendarEventItem): CalendarEventItem => {
    setDetailEventId(null)
    const copy = addEvent({
      title: event.title,
      date: event.date,
      startTime: event.startTime,
      endTime: event.endTime,
      calendarId: event.calendarId,
      reminderMinutesBefore: event.reminderMinutesBefore ?? null,
      notes: event.notes,
    })
    setSelectedCalendarDate(copy.date)
    setSelectedEventId(copy.id)
    return copy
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
    setTaskScreen(null)
    setSelectedCalendarDate(dateKey)
    setActivePage('calendar')
  }

  const topbarSectionTitle = taskScreen
    ? taskScreen.kind === 'create'
      ? 'Nueva tarea'
      : taskScreen.kind === 'edit'
        ? 'Editar tarea'
        : 'Detalle de tarea'
    : PAGE_META[activePage].title

  const handleCloseMenu = useCallback(() => {
    setIsMenuOpen(false)
    window.setTimeout(() => {
      menuTriggerRef.current?.focus({ preventScroll: true })
    }, 30)
  }, [])

  return (
    <div className="app">
      <Sidebar
        isOpen={isMenuOpen}
        activePage={activePage}
        userEmail={auth.session?.user?.email ?? null}
        onClose={handleCloseMenu}
        onSelectPage={handleSelectPage}
      />

      <main className="main">
        <Topbar
          sectionTitle={topbarSectionTitle}
          searchQuery={searchQuery}
          theme={theme}
          isOnline={isOnline}
          isMenuOpen={isMenuOpen}
          menuTriggerRef={menuTriggerRef}
          onOpenMenu={() => setIsMenuOpen(true)}
          onSearchChange={setSearchQuery}
          onToggleTheme={toggleTheme}
          onQuickCapture={() => setIsCaptureOpen(true)}
          onOpenSettings={() => handleSelectPage('settings')}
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

        {taskScreen?.kind === 'detail' && resolvedDetailTask ? (
          <TaskDetailPage
            task={resolvedDetailTask}
            todayKey={now.dateKey}
            calendars={calendars}
            projects={workspace.projects}
            backLabel={PAGE_META[taskScreen.returnPage].title}
            onBack={() => {
              setActivePage(taskScreen.returnPage)
              setTaskScreen(null)
            }}
            onToggleComplete={toggleTask}
            onEdit={(task, scope) => openEditTaskScreen(task, scope, taskScreen.returnPage)}
            onReschedule={(task, nextDate) => {
              rescheduleTask(task, nextDate)
              setTaskScreen({
                kind: 'detail',
                taskSnapshot: { ...task, dueDate: nextDate, dueTime: nextDate ? task.dueTime : undefined },
                returnPage: taskScreen.returnPage,
              })
            }}
            onSetNextAction={setProjectNextAction}
            onDelete={(task, scope) => {
              deleteTask(task, scope)
              setActivePage(taskScreen.returnPage)
              setTaskScreen(null)
            }}
          />
        ) : taskScreen?.kind === 'create' ? (
          <TaskFormPage
            key={`create:${taskScreen.defaultDueDate}:${taskScreen.defaultPriority}:${taskScreen.defaultProjectId ?? ''}`}
            mode="create"
            scope="single"
            initialTask={null}
            defaultDueDate={taskScreen.defaultDueDate}
            defaultPriority={taskScreen.defaultPriority}
            defaultProjectId={taskScreen.defaultProjectId ?? null}
            defaultTaskReminderMinutes={notificationPrefs.defaultTaskLeadMinutes}
            todayKey={now.dateKey}
            calendars={calendars}
            projects={workspace.projects}
            backLabel={PAGE_META[taskScreen.returnPage].title}
            onCancel={() => {
              setActivePage(taskScreen.returnPage)
              setTaskScreen(null)
            }}
            onSave={handleSaveTaskForm}
          />
        ) : taskScreen?.kind === 'edit' ? (
          <TaskFormPage
            key={`edit:${taskScreen.task.id}:${taskScreen.scope}`}
            mode="edit"
            scope={taskScreen.scope}
            initialTask={taskScreen.task}
            defaultDueDate={taskScreen.task.dueDate ?? ''}
            defaultPriority={taskScreen.task.priority}
            defaultProjectId={taskScreen.task.projectId ?? null}
            defaultTaskReminderMinutes={notificationPrefs.defaultTaskLeadMinutes}
            todayKey={now.dateKey}
            calendars={calendars}
            projects={workspace.projects}
            backLabel="Detalle"
            onCancel={() =>
              setTaskScreen({
                kind: 'detail',
                taskSnapshot: taskScreen.originTask,
                returnPage: taskScreen.returnPage,
              })
            }
            onSave={handleSaveTaskForm}
          />
        ) : (
          <>
            {activePage === 'home' && (
              <HomePage
                now={now}
                tasks={tasks}
                events={events}
                inboxItems={inboxItems}
                projects={workspace.projects}
                habits={workspace.habits}
                habitLogs={workspace.habitLogs}
                financeOverview={workspace.financeOverview}
                onNavigate={handleSelectPage}
                onCreateTask={() => openCreateTaskScreen(now.dateKey, 'alta', 'home')}
                onOpenMenu={() => setIsMenuOpen(true)}
              />
            )}

            {activePage === 'today' && (
              <TodayPage
                now={now}
                tasks={tasks}
                events={events}
                calendars={calendars}
                calendarColorMap={calendarColorMap}
                projects={workspace.projects}
                habits={workspace.habits}
                habitLogs={workspace.habitLogs}
                selectedEventId={selectedEventId}
                onSelectEvent={setSelectedEventId}
                onToggleTask={toggleTask}
                onOpenTaskDetail={(task) => openTaskDetailScreen(task, 'today')}
                onCreateTaskForToday={() => openCreateTaskScreen(now.dateKey, 'alta', 'today')}
                onCreateEventAt={openCreateEvent}
                onOpenEventDetail={openEventDetail}
                onEditEventForm={openEditEvent}
                onDuplicateEvent={duplicateEventImmediately}
                onDeleteEvent={(id) => {
                  deleteEvent(id)
                  setSelectedEventId((curr) => (curr === id ? null : curr))
                }}
                onUpdateEvent={updateEvent}
                onOpenCalendarOnDate={handleOpenCalendarOnDate}
                onToggleHabit={(habitId) => workspace.toggleHabitCompletion(habitId, now.dateKey)}
                onOpenProject={(projectId) => {
                  setSelectedProjectId(projectId)
                  setActivePage('projects')
                }}
                onNavigate={handleSelectPage}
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
                onNavigate={handleSelectPage}
              />
            )}

            {activePage === 'tasks' && (
              <TasksPage
                tasks={tasks}
                calendars={calendars}
                calendarColorMap={calendarColorMap}
                now={now}
                searchQuery={searchQuery}
                syncStatus={taskSyncStatus}
                pendingSyncCount={pendingTaskSyncCount}
                onSyncNow={() => void syncTasksNow()}
                onToggleTask={toggleTask}
                onOpenTaskDetail={(task) => openTaskDetailScreen(task, 'tasks')}
                onCreateTaskScreen={(dateKey) =>
                  openCreateTaskScreen(dateKey ?? '', 'media', 'tasks')
                }
                onQuickCreateTask={addTask}
                onRescheduleTask={rescheduleTask}
              />
            )}

            {activePage === 'calendar' && (
              <CalendarPage
                events={events}
                tasks={tasks}
                calendars={calendars}
                calendarColorMap={calendarColorMap}
                defaultReminderMinutes={notificationPrefs.defaultEventLeadMinutes}
                now={now}
                selectedDate={selectedCalendarDate}
                selectedEventId={selectedEventId}
                onSelectEvent={setSelectedEventId}
                onSelectDate={setSelectedCalendarDate}
                onCreateEvent={openCreateEvent}
                onSaveNewEvent={(input) => {
                  addEvent(input)
                  setSelectedCalendarDate(input.date)
                }}
                onCreateTaskOnDate={(dateKey) =>
                  openCreateTaskScreen(dateKey, 'media', 'calendar')
                }
                onOpenEventDetail={openEventDetail}
                onEditEventForm={openEditEvent}
                onDuplicateEvent={duplicateEventImmediately}
                onDeleteEvent={(id) => {
                  deleteEvent(id)
                  setSelectedEventId((curr) => (curr === id ? null : curr))
                }}
                onUpdateEvent={updateEvent}
                onOpenTaskDetail={(task) => openTaskDetailScreen(task, 'calendar')}
                onToggleTask={toggleTask}
                onOpenCalendarManager={() => setIsCalendarManagerOpen(true)}
              />
            )}

            {activePage === 'settings' && (
              <SettingsPage
                auth={{
                  isConfigured: auth.isConfigured,
                  isInitializing: auth.isInitializing,
                  userEmail: auth.userEmail,
                  username: auth.username,
                  status: auth.status,
                  pendingEmail: auth.pendingEmail,
                  errorMessage: auth.errorMessage,
                  sessionNotice: auth.sessionNotice,
                  onSignInWithPassword: auth.signInWithPassword,
                  onSendEmailAccess: auth.sendEmailAccess,
                  onVerifyOtpCode: auth.verifyOtpCode,
                  onResetEmailFlow: auth.resetEmailFlow,
                  onSignOut: auth.signOut,
                }}
                sync={{
                  status: taskSyncStatus,
                  pendingCount: pendingTaskSyncCount,
                  errorMessage: taskSyncError,
                  lastSyncedAt,
                  onSyncNow: () => void syncTasksNow(),
                }}
                notificationPrefs={notificationPrefs}
                reminderQueue={reminderQueue}
                onUpdateNotificationPrefs={handleUpdateNotificationPrefs}
                onBackupImported={handleModuleBackupImported}
                onReminderQueueUpdated={reloadReminderQueue}
              />
            )}

            {activePage === 'projects' && (
              <ProjectsPage
                projects={workspace.projects}
                projectLogs={workspace.projectLogs}
                projectDevSessions={workspace.projectDevSessions}
                projectHistory={workspace.projectHistory}
                tasks={tasks}
                now={now}
                selectedProjectId={selectedProjectId}
                onSelectProject={setSelectedProjectId}
                onAddProject={workspace.addProject}
                onUpdateProject={workspace.updateProject}
                onDeleteProject={workspace.deleteProject}
                onAddProjectLog={workspace.addProjectLog}
                onUpdateProjectLog={workspace.updateProjectLog}
                onDeleteProjectLog={workspace.deleteProjectLog}
                onAddProjectLogAttachment={workspace.addProjectLogAttachment}
                onRemoveProjectLogAttachment={workspace.removeProjectLogAttachment}
                onConvertLogToTask={(entry) => {
                  const liveTasks = agendaStorage.loadTasks()
                  const { task } = projectLogRepository.convertEntryToTaskIdempotent({
                    entry,
                    existingTasks: liveTasks.length > 0 ? liveTasks : tasks,
                    createTask: addTask,
                    linkTask: workspace.linkTaskToProjectLog,
                  })
                  return task
                }}
                onRecordDevSession={workspace.recordProjectDevSession}
                onMarkLogsReviewed={(projectId, ids) =>
                  workspace.markProjectLogsReviewed(projectId, ids)
                }
                onCreateTaskForProject={(projectId) =>
                  openCreateTaskScreen('', 'media', 'projects', projectId)
                }
                onOpenTaskDetail={(task) => openTaskDetailScreen(task, 'projects')}
                onToggleTask={toggleTask}
                onSetNextAction={setProjectNextAction}
              />
            )}

            {activePage === 'habits' && (
              <HabitsPage
                habits={workspace.habits}
                logs={workspace.habitLogs}
                now={now}
                onAddHabit={workspace.addHabit}
                onUpdateHabit={workspace.updateHabit}
                onDeleteHabit={workspace.deleteHabit}
                onToggleCompletion={workspace.toggleHabitCompletion}
              />
            )}

            {activePage === 'notes' && (
              <NotesPage
                notes={workspace.notes}
                searchQuery={searchQuery}
                onAddNote={workspace.addNote}
                onUpdateNote={workspace.updateNote}
                onDeleteNote={workspace.deleteNote}
              />
            )}

            {activePage === 'finance' && (
              <FinancePage
                accounts={workspace.financeAccounts}
                movements={workspace.financeMovements}
                titheSummary={workspace.titheSummary}
                overview={workspace.financeOverview}
                projects={workspace.projects}
                now={now}
                onCreateAccount={workspace.createFinanceAccount}
                onUpdateAccount={workspace.updateFinanceAccount}
                onSetOpeningBalance={workspace.setFinanceAccountOpeningBalance}
                onDeleteAccount={workspace.deleteFinanceAccount}
                onRecordIncome={workspace.recordFinanceIncome}
                onRecordExpense={workspace.recordFinanceExpense}
                onRecordTransfer={workspace.recordFinanceTransfer}
                onRecordTitheSettlement={workspace.recordTitheSettlement}
                onRecordCreditPurchase={workspace.recordCreditPurchase}
                onRecordCreditPayment={workspace.recordCreditPayment}
                onReverseMovement={workspace.reverseFinanceMovement}
                onCreateOpeningTithe={workspace.createOpeningTitheObligation}
                onUpdateOpeningTithe={workspace.updateOpeningTitheObligation}
                onReverseOpeningTithe={workspace.reverseOpeningTitheObligation}
              />
            )}

            {activePage === 'agent' && <PlaceholderPage page={activePage} />}
          </>
        )}
      </main>

      <InboxCaptureModal
        isOpen={isCaptureOpen}
        onClose={() => setIsCaptureOpen(false)}
        onCapture={addInboxItem}
      />

      <EventDetailModal
        event={detailEvent}
        calendars={calendars}
        onClose={() => setDetailEventId(null)}
        onEdit={openEditEvent}
        onDuplicate={duplicateEventImmediately}
        onDelete={(id) => {
          deleteEvent(id)
          setSelectedEventId((curr) => (curr === id ? null : curr))
        }}
      />

      <EventModal
        isOpen={eventModal.isOpen}
        initialEvent={eventModal.event}
        duplicateFrom={eventModal.duplicateFrom}
        calendars={calendars}
        defaultDate={eventModal.defaultDate}
        defaultStartTime={eventModal.defaultStartTime}
        defaultEndTime={eventModal.defaultEndTime}
        defaultReminderMinutes={notificationPrefs.defaultEventLeadMinutes}
        onClose={() =>
          setEventModal((current) => ({ ...current, isOpen: false, duplicateFrom: null }))
        }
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
