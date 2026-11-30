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
