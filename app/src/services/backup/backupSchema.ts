import type {
  CalendarCategory,
  CalendarEventItem,
  EntitySyncQueueItem,
  FinanceAccount,
  FinanceMovementItem,
  FinanceOutboxItem,
  HabitDefinition,
  HabitLogItem,
  InboxItem,
  NoteItem,
  NotificationPreferences,
  ProjectItem,
  QueuedReminderOperation,
  TaskItem,
  TaskSyncQueueItem,
  TitheObligationItem,
} from '../../types/agenda'
import type { ThemeMode } from '../theme'

export const BACKUP_APPLICATION = 'AGENTX Agenda' as const
export const BACKUP_SCHEMA_VERSION = 2 as const

export type BackupModuleId =
  | 'inbox'
  | 'tasks'
  | 'calendar'
  | 'projects'
  | 'habits'
  | 'notes'
  | 'finance'
  | 'notifications_prefs'
  | 'settings'

export type BackupImportStrategy = 'merge' | 'replace'

export interface BackupModuleDescriptor {
  id: BackupModuleId
  label: string
  description: string
  storageKeys: string[]
}

export const BACKUP_MODULES_CATALOG: BackupModuleDescriptor[] = [
  {
    id: 'inbox',
    label: 'INBOX',
    description: 'Elementos capturados pendientes por organizar.',
    storageKeys: ['agenda_agentx_inbox_v1'],
  },
  {
    id: 'tasks',
    label: 'Tareas',
    description: 'Tareas, prioridades, recurrencias, excepciones y vínculos.',
    storageKeys: ['agenda_agentx_tasks_v1'],
  },
  {
    id: 'calendar',
    label: 'Calendario y eventos',
    description: 'Calendarios personalizados, colores, eventos y zoom.',
    storageKeys: [
      'agenda_agentx_calendars_v1',
      'agenda_agentx_events_v1',
      'agenda_agentx_cal_zoom_v1',
    ],
  },
  {
    id: 'projects',
    label: 'Proyectos y tareas asociadas',
    description: 'Proyectos, subproyectos, siguientes acciones y tareas vinculadas.',
    storageKeys: ['agenda_agentx_projects_v1', 'agenda_agentx_tasks_v1'],
  },
  {
    id: 'habits',
    label: 'Hábitos y registros diarios',
    description: 'Definiciones de hábitos, frecuencias, colores e historial diario.',
    storageKeys: ['agenda_agentx_habits_v1', 'agenda_agentx_habit_logs_v1'],
  },
  {
    id: 'notes',
    label: 'Notas',
    description: 'Notas, etiquetas, favoritos y colores.',
    storageKeys: ['agenda_agentx_notes_v1'],
  },
  {
    id: 'finance',
    label: 'Finanzas',
    description: 'Cuentas, movimientos, transferencias, diezmos, tarjetas y outbox local.',
    storageKeys: [
      'agenda_agentx_finance_accounts_v1',
      'agenda_agentx_finance_v1',
      'agenda_agentx_tithe_obligations_v1',
      'agenda_agentx_finance_outbox_v1',
    ],
  },
  {
    id: 'notifications_prefs',
    label: 'Notificaciones y preferencias',
    description: 'Anticipación de avisos y cola local de recordatorios (sin claves push).',
    storageKeys: ['agenda_agentx_notification_prefs_v1', 'agenda_agentx_reminder_queue_v1'],
  },
  {
    id: 'settings',
    label: 'Configuraciones locales',
    description: 'Tema visual y zoom del calendario (sin sesiones ni tokens).',
    storageKeys: ['agenda_agentx_theme_v1', 'agenda_agentx_cal_zoom_v1'],
  },
]

export interface InboxBackupRecords {
  items: InboxItem[]
}

export interface TasksBackupRecords {
  tasks: TaskItem[]
}

export interface CalendarBackupRecords {
  calendars: CalendarCategory[]
  events: CalendarEventItem[]
  calendarZoom?: number
}

export interface ProjectsBackupRecords {
  projects: ProjectItem[]
  associatedTasks: TaskItem[]
}

export interface HabitsBackupRecords {
  habits: HabitDefinition[]
  logs: HabitLogItem[]
}

export interface NotesBackupRecords {
  notes: NoteItem[]
}

export interface FinanceBackupRecords {
  accounts: FinanceAccount[]
  movements: FinanceMovementItem[]
  titheObligations: TitheObligationItem[]
  outbox: FinanceOutboxItem[]
}

export interface NotificationsPrefsBackupRecords {
  notificationPrefs: NotificationPreferences
  reminderQueue: QueuedReminderOperation[]
}

export interface SettingsBackupRecords {
  theme: ThemeMode
  calendarZoom: number
}

export interface BackupModuleRecordsMap {
  inbox: InboxBackupRecords
  tasks: TasksBackupRecords
  calendar: CalendarBackupRecords
  projects: ProjectsBackupRecords
  habits: HabitsBackupRecords
  notes: NotesBackupRecords
  finance: FinanceBackupRecords
  notifications_prefs: NotificationsPrefsBackupRecords
  settings: SettingsBackupRecords
}

export interface ModuleBackupFile<M extends BackupModuleId = BackupModuleId> {
  application: typeof BACKUP_APPLICATION
  kind: 'module_backup'
  module: M
  schemaVersion: typeof BACKUP_SCHEMA_VERSION
  exportedAt: string
  records: BackupModuleRecordsMap[M]
  metadata: {
    recordCount: number
    storageKeys: string[]
    includesDeletedRecords: boolean
  }
}

export interface FullBackupSeededFlags {
  calendarsSeeded?: boolean
  projectsSeeded?: boolean
  projectTasksSeeded?: boolean
  financeAccountsSeeded?: boolean
}

export interface FullBackupSyncState {
  taskSyncQueue: TaskSyncQueueItem[]
  entitySyncQueue: EntitySyncQueueItem[]
  preSyncBackup: string | null
  seededFlags?: FullBackupSeededFlags
}

export interface BackupSyncStateSummary {
  taskQueueIncoming: number
  entityQueueIncoming: number
  incomingOperations: number
  newOperations: number
  unchangedOperations: number
  duplicateOperations: number
  updatedOperations: number
  keptLocalOperations: number
  hasPreSyncBackup: boolean
  willRestorePreSyncBackup: boolean
}

export interface FullBackupManifestEntry {
  module: BackupModuleId
  schemaVersion: typeof BACKUP_SCHEMA_VERSION
  recordCount: number
}

export interface FullBackupFile {
  application: typeof BACKUP_APPLICATION
  kind: 'full_backup'
  module: 'full'
  schemaVersion: typeof BACKUP_SCHEMA_VERSION
  exportedAt: string
  manifest: {
    modules: FullBackupManifestEntry[]
    totalRecords: number
    pendingSyncOperations?: number
    hasPreSyncBackup?: boolean
  }
  modules: BackupModuleRecordsMap
  syncState?: FullBackupSyncState
  metadata: {
    excludesAuthSecrets: true
    includesDeletedRecords: boolean
    includesSyncQueues?: boolean
  }
}

export interface BackupConflictDetail {
  module: BackupModuleId
  recordId: string
  label: string
  localUpdatedAt: string
  importedUpdatedAt: string
  resolution: 'kept_local' | 'applied_import'
}

export interface ModuleImportSummary {
  module: BackupModuleId
  label: string
  incomingCount: number
  newCount: number
  unchangedCount: number
  duplicateCount: number
  updatedFromImportCount: number
  keptLocalConflictCount: number
  conflicts: BackupConflictDetail[]
}

export interface BackupImportPreview {
  kind: 'module_backup' | 'full_backup'
  targetModule: BackupModuleId | 'full'
  sourceSchemaVersion: number
  exportedAt: string
  strategy: BackupImportStrategy
  moduleSummaries: ModuleImportSummary[]
  totals: {
    incoming: number
    newRecords: number
    unchanged: number
    duplicates: number
    updatedFromImport: number
    keptLocalConflicts: number
    totalConflicts: number
  }
  warnings: string[]
  normalizedModules: Partial<BackupModuleRecordsMap>
  normalizedSyncState?: FullBackupSyncState
  syncStateSummary?: BackupSyncStateSummary
}

export type BackupPreviewResult =
  | { ok: true; preview: BackupImportPreview }
  | { ok: false; error: string; details?: string[] }

export interface BackupLastDates {
  full?: string
  modules: Partial<Record<BackupModuleId, string>>
}

const VALID_MODULE_IDS = new Set<string>(BACKUP_MODULES_CATALOG.map((m) => m.id))

export function isBackupModuleId(value: unknown): value is BackupModuleId {
  return typeof value === 'string' && VALID_MODULE_IDS.has(value)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || value === null || typeof value === 'string'
}

export function isValidInboxRecord(value: unknown): value is InboxItem {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.content === 'string' &&
    typeof value.createdAt === 'string' &&
    isOptionalString(value.updatedAt) &&
    isOptionalString(value.deletedAt)
  )
}

export function isValidTaskRecord(value: unknown): value is TaskItem {
  if (!isRecord(value)) return false
  const priorityValid =
    value.priority === 'alta' || value.priority === 'media' || value.priority === 'baja'
  const recurrenceValid =
    value.recurrenceRule === undefined ||
    value.recurrenceRule === null ||
    value.recurrenceRule === 'daily' ||
    value.recurrenceRule === 'weekly' ||
    value.recurrenceRule === 'monthly' ||
    value.recurrenceRule === 'yearly'
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.title === 'string' &&
    typeof value.completed === 'boolean' &&
    typeof value.createdAt === 'string' &&
    priorityValid &&
    recurrenceValid &&
    isOptionalString(value.description) &&
    isOptionalString(value.dueDate) &&
    isOptionalString(value.dueTime) &&
    isOptionalString(value.calendarId) &&
    isOptionalString(value.completedAt) &&
    isOptionalString(value.updatedAt) &&
    isOptionalString(value.recurrenceEndDate) &&
    isOptionalString(value.parentTaskId) &&
    isOptionalString(value.occurrenceDate) &&
    isOptionalString(value.deletedAt) &&
    isOptionalString(value.projectId) &&
    (value.isNextAction === undefined || typeof value.isNextAction === 'boolean') &&
    (value.reminderMinutesBefore === undefined ||
      value.reminderMinutesBefore === null ||
      typeof value.reminderMinutesBefore === 'number')
  )
}

export function isValidCalendarRecord(value: unknown): value is CalendarCategory {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.name === 'string' &&
    typeof value.color === 'string' &&
    typeof value.visible === 'boolean' &&
    (value.isDefault === undefined || typeof value.isDefault === 'boolean') &&
    isOptionalString(value.createdAt) &&
    isOptionalString(value.updatedAt) &&
    isOptionalString(value.deletedAt)
  )
}

export function isValidEventRecord(value: unknown): value is CalendarEventItem {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.title === 'string' &&
    typeof value.date === 'string' &&
    typeof value.startTime === 'string' &&
    typeof value.endTime === 'string' &&
    typeof value.createdAt === 'string' &&
    isOptionalString(value.calendarId) &&
    isOptionalString(value.notes) &&
    isOptionalString(value.updatedAt) &&
    isOptionalString(value.deletedAt) &&
    (value.reminderMinutesBefore === undefined ||
      value.reminderMinutesBefore === null ||
      typeof value.reminderMinutesBefore === 'number')
  )
}

export function isValidProjectRecord(value: unknown): value is ProjectItem {
  if (!isRecord(value)) return false
  const statusValid =
    value.status === 'active' || value.status === 'paused' || value.status === 'completed'
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.name === 'string' &&
    statusValid &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    isOptionalString(value.goal) &&
    isOptionalString(value.description) &&
    isOptionalString(value.notes) &&
    isOptionalString(value.color) &&
    isOptionalString(value.parentProjectId) &&
    isOptionalString(value.deletedAt)
  )
}

export function isValidHabitRecord(value: unknown): value is HabitDefinition {
  if (!isRecord(value)) return false
  const freqValid = value.frequency === 'daily' || value.frequency === 'specific_days'
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.name === 'string' &&
    typeof value.color === 'string' &&
    freqValid &&
    Array.isArray(value.daysOfWeek) &&
    value.daysOfWeek.every((d) => typeof d === 'number' && d >= 0 && d <= 6) &&
    typeof value.active === 'boolean' &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    isOptionalString(value.description) &&
    isOptionalString(value.deletedAt)
  )
}

export function isValidHabitLogRecord(value: unknown): value is HabitLogItem {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.habitId === 'string' &&
    value.habitId.trim().length > 0 &&
    typeof value.date === 'string' &&
    typeof value.completedAt === 'string' &&
    typeof value.createdAt === 'string'
  )
}

export function isValidNoteRecord(value: unknown): value is NoteItem {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.title === 'string' &&
    typeof value.content === 'string' &&
    typeof value.color === 'string' &&
    Array.isArray(value.tags) &&
    value.tags.every((t) => typeof t === 'string') &&
    typeof value.isFavorite === 'boolean' &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    isOptionalString(value.deletedAt)
  )
}

export function isValidFinanceAccountRecord(value: unknown): value is FinanceAccount {
  if (!isRecord(value)) return false
  const typeValid =
    value.type === 'cash' ||
    value.type === 'bank' ||
    value.type === 'digital_wallet' ||
    value.type === 'savings' ||
    value.type === 'credit' ||
    value.type === 'tithe'
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.name === 'string' &&
    typeValid &&
    typeof value.openingBalance === 'number' &&
    Number.isFinite(value.openingBalance) &&
    typeof value.currentBalance === 'number' &&
    Number.isFinite(value.currentBalance) &&
    typeof value.creditLimit === 'number' &&
    Number.isFinite(value.creditLimit) &&
    typeof value.creditUsed === 'number' &&
    Number.isFinite(value.creditUsed) &&
    typeof value.currency === 'string' &&
    typeof value.isActive === 'boolean' &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    isOptionalString(value.deletedAt)
  )
}

export function isValidFinanceMovementRecord(value: unknown): value is FinanceMovementItem {
  if (!isRecord(value)) return false
  const typeValid =
    value.type === 'income' ||
    value.type === 'expense' ||
    value.type === 'transfer' ||
    value.type === 'credit_purchase' ||
    value.type === 'credit_payment' ||
    value.type === 'opening_balance' ||
    value.type === 'tithe_settlement' ||
    value.type === 'reversal'
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeValid &&
    typeof value.description === 'string' &&
    typeof value.amount === 'number' &&
    Number.isFinite(value.amount) &&
    value.amount >= 0 &&
    typeof value.category === 'string' &&
    typeof value.date === 'string' &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    isOptionalString(value.deletedAt)
  )
}

export function isValidTitheObligationRecord(value: unknown): value is TitheObligationItem {
  if (!isRecord(value)) return false
  const statusValid = value.status === 'active' || value.status === 'reversed'
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.sourceMovementId === 'string' &&
    value.sourceMovementId.trim().length > 0 &&
    (value.accountId === null || typeof value.accountId === 'string') &&
    typeof value.grossIncomeAmount === 'number' &&
    Number.isFinite(value.grossIncomeAmount) &&
    value.grossIncomeAmount >= 0 &&
    typeof value.titheAmount === 'number' &&
    Number.isFinite(value.titheAmount) &&
    value.titheAmount >= 0 &&
    typeof value.netIncomeAmount === 'number' &&
    Number.isFinite(value.netIncomeAmount) &&
    value.netIncomeAmount >= 0 &&
    typeof value.date === 'string' &&
    typeof value.description === 'string' &&
    statusValid &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    isOptionalString(value.deletedAt)
  )
}

export function isValidFinanceOutboxRecord(value: unknown): value is FinanceOutboxItem {
  if (!isRecord(value)) return false
  const entityValid =
    value.entityType === 'account' ||
    value.entityType === 'movement' ||
    value.entityType === 'tithe_obligation'
  const actionValid = value.action === 'upsert' || value.action === 'delete'
  const statusValid =
    value.syncStatus === 'pending' ||
    value.syncStatus === 'synced' ||
    value.syncStatus === 'error'
  return (
    typeof value.idempotencyKey === 'string' &&
    value.idempotencyKey.trim().length > 0 &&
    entityValid &&
    typeof value.entityId === 'string' &&
    actionValid &&
    typeof value.payloadUpdatedAt === 'string' &&
    statusValid &&
    typeof value.attempts === 'number' &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string'
  )
}

export function isValidNotificationPrefsRecord(value: unknown): value is NotificationPreferences {
  if (!isRecord(value)) return false
  return (
    typeof value.enabled === 'boolean' &&
    typeof value.defaultEventLeadMinutes === 'number' &&
    Number.isFinite(value.defaultEventLeadMinutes) &&
    typeof value.defaultTaskLeadMinutes === 'number' &&
    Number.isFinite(value.defaultTaskLeadMinutes)
  )
}

export function isValidReminderRecord(value: unknown): value is QueuedReminderOperation {
  if (!isRecord(value)) return false
  return (
    typeof value.idempotencyKey === 'string' &&
    value.idempotencyKey.trim().length > 0 &&
    (value.action === 'upsert' || value.action === 'cancel') &&
    (value.itemType === 'event' || value.itemType === 'task') &&
    typeof value.itemId === 'string' &&
    typeof value.title === 'string' &&
    typeof value.body === 'string' &&
    typeof value.targetUrl === 'string' &&
    typeof value.updatedAt === 'string' &&
    typeof value.synced === 'boolean' &&
    isOptionalString(value.scheduledForIso)
  )
}

export function isValidTaskSyncQueueRecord(value: unknown): value is TaskSyncQueueItem {
  if (!isRecord(value)) return false
  return (
    typeof value.taskId === 'string' &&
    value.taskId.trim().length > 0 &&
    (value.action === 'upsert' || value.action === 'delete') &&
    typeof value.updatedAt === 'string' &&
    value.updatedAt.trim().length > 0
  )
}

export function isValidEntitySyncQueueRecord(value: unknown): value is EntitySyncQueueItem {
  if (!isRecord(value)) return false
  return (
    (value.entity === 'calendar' || value.entity === 'event' || value.entity === 'inbox') &&
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    (value.action === 'upsert' || value.action === 'delete') &&
    typeof value.updatedAt === 'string' &&
    value.updatedAt.trim().length > 0
  )
}

export function isValidPreSyncBackupString(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) return false
  try {
    const parsed: unknown = JSON.parse(value)
    return isRecord(parsed)
  } catch {
    return false
  }
}

export function getModuleLabel(moduleId: BackupModuleId): string {
  return BACKUP_MODULES_CATALOG.find((m) => m.id === moduleId)?.label ?? moduleId
}
