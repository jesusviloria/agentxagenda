export type PageId =
  | 'today'
  | 'inbox'
  | 'tasks'
  | 'calendar'
  | 'projects'
  | 'notes'
  | 'habits'
  | 'finance'
  | 'agent'
  | 'settings'

export interface NavItem {
  id: PageId
  label: string
  icon: string
}

export interface PageMeta {
  title: string
  subtitle: string
  actionLabel: string
}

export type TaskPriority = 'alta' | 'media' | 'baja'

export type TaskFilter = 'all' | 'pending' | 'completed'

export type TaskRecurrenceRule = 'daily' | 'weekly' | 'monthly' | 'yearly'

export type TaskEditScope = 'single' | 'series'

export type TaskSyncStatus =
  | 'synced'
  | 'syncing'
  | 'pending'
  | 'offline'
  | 'local_only'
  | 'error'

export type CalendarViewMode = 'day' | '3days' | 'week' | 'month' | 'year'

export interface TaskItem {
  id: string
  title: string
  description?: string
  dueDate?: string
  dueTime?: string
  calendarId?: string
  reminderMinutesBefore?: number | null
  priority: TaskPriority
  completed: boolean
  completedAt?: string
  createdAt: string
  updatedAt?: string
  recurrenceRule?: TaskRecurrenceRule | null
  recurrenceEndDate?: string | null
  parentTaskId?: string | null
  occurrenceDate?: string | null
  projectId?: string | null
  isNextAction?: boolean
  deletedAt?: string | null
}

export interface TaskDisplayItem extends TaskItem {
  isVirtualOccurrence?: boolean
  seriesMasterId?: string | null
  effectiveRecurrenceRule?: TaskRecurrenceRule | null
  effectiveRecurrenceEndDate?: string | null
}

export interface TaskInput {
  title: string
  description?: string
  dueDate?: string
  dueTime?: string
  calendarId?: string
  reminderMinutesBefore?: number | null
  priority: TaskPriority
  completed?: boolean
  recurrenceRule?: TaskRecurrenceRule | null
  recurrenceEndDate?: string | null
  projectId?: string | null
  isNextAction?: boolean
}

export interface TaskSyncQueueItem {
  taskId: string
  action: 'upsert' | 'delete'
  updatedAt: string
}

export type SyncEntityType = 'calendar' | 'event' | 'inbox'

export interface EntitySyncQueueItem {
  entity: SyncEntityType
  id: string
  action: 'upsert' | 'delete'
  updatedAt: string
}

export interface InboxItem {
  id: string
  content: string
  createdAt: string
  updatedAt?: string
  deletedAt?: string | null
}

export interface CalendarCategory {
  id: string
  name: string
  color: string
  visible: boolean
  isDefault?: boolean
  createdAt?: string
  updatedAt?: string
  deletedAt?: string | null
}

export interface CalendarCategoryInput {
  name: string
  color: string
  visible?: boolean
}

export interface CalendarEventItem {
  id: string
  title: string
  date: string
  startTime: string
  endTime: string
  calendarId?: string
  reminderMinutesBefore?: number | null
  notes?: string
  createdAt: string
  updatedAt?: string
  deletedAt?: string | null
}

export interface CalendarEventInput {
  title: string
  date: string
  startTime: string
  endTime: string
  calendarId?: string
  reminderMinutesBefore?: number | null
  notes?: string
}

export interface FeaturedProject {
  id: number
  name: string
  subtitle: string
  progress: number
}

export interface HabitItem {
  id: number
  title: string
  done: boolean
}

export interface NotificationPreferences {
  enabled: boolean
  defaultEventLeadMinutes: number
  defaultTaskLeadMinutes: number
}

export type ReminderTargetType = 'event' | 'task'

export interface QueuedReminderOperation {
  idempotencyKey: string
  action: 'upsert' | 'cancel'
  itemType: ReminderTargetType
  itemId: string
  title: string
  body: string
  scheduledForIso?: string
  targetUrl: string
  updatedAt: string
  synced: boolean
}

// ============================================================================
// Módulo Proyectos (preparado para futura sincronización con Supabase)
// ============================================================================

export type ProjectStatus = 'active' | 'paused' | 'completed'

export interface ProjectItem {
  id: string
  name: string
  status: ProjectStatus
  goal?: string
  description?: string
  notes?: string
  color?: string
  parentProjectId?: string | null
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

export interface ProjectInput {
  name: string
  status: ProjectStatus
  goal?: string
  description?: string
  notes?: string
  color?: string
  parentProjectId?: string | null
}

// ============================================================================
// Módulo Hábitos (definiciones + registros diarios separados)
// ============================================================================

export type HabitFrequency = 'daily' | 'specific_days'

export interface HabitDefinition {
  id: string
  name: string
  description?: string
  color: string
  frequency: HabitFrequency
  /** Días de la semana 0=Dom..6=Sáb cuando frequency === 'specific_days' */
  daysOfWeek: number[]
  active: boolean
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

export interface HabitInput {
  name: string
  description?: string
  color: string
  frequency: HabitFrequency
  daysOfWeek?: number[]
  active?: boolean
}

export interface HabitLogItem {
  id: string
  habitId: string
  /** Fecha YYYY-MM-DD en America/Bogota */
  date: string
  completedAt: string
  createdAt: string
}

// ============================================================================
// Módulo Notas
// ============================================================================

export interface NoteItem {
  id: string
  title: string
  content: string
  color: string
  tags: string[]
  isFavorite: boolean
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

export interface NoteInput {
  title: string
  content: string
  color: string
  tags: string[]
  isFavorite?: boolean
}

// ============================================================================
// Módulo Finanzas (ingresos y gastos personales y por proyecto)
// ============================================================================

export type FinanceEntryType = 'income' | 'expense'

export type FinancePeriod = 'this_month' | 'last_30_days' | 'this_year' | 'all'

export interface FinanceEntryItem {
  id: string
  type: FinanceEntryType
  description: string
  amount: number
  category: string
  /** Fecha YYYY-MM-DD */
  date: string
  projectId?: string | null
  notes?: string
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

export interface FinanceEntryInput {
  type: FinanceEntryType
  description: string
  amount: number
  category: string
  date: string
  projectId?: string | null
  notes?: string
}
