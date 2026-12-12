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
  ProjectDevSessionRecord,
  ProjectEvidenceBackupBlob,
  ProjectHistoryEvent,
  ProjectItem,
  ProjectLogEntry,
  QueuedReminderOperation,
  TaskItem,
  TaskSyncQueueItem,
  TitheObligationItem,
  TitheSettlementAllocation,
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
    label: 'Proyectos, Bitácora y tareas asociadas',
    description: 'Proyectos, subproyectos, Bitácora, sesiones IA, evidencias y tareas vinculadas.',
    storageKeys: [
      'agenda_agentx_projects_v1',
      'agenda_agentx_tasks_v1',
      'agenda_agentx_project_logs_v1',
      'agenda_agentx_project_sessions_v1',
      'agenda_agentx_project_history_v1',
    ],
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
  projectLogs?: ProjectLogEntry[]
  devSessions?: ProjectDevSessionRecord[]
  projectHistory?: ProjectHistoryEvent[]
  /** Solo presente en archivos JSON exportados (nunca se guarda base64 en localStorage) */
  evidenceImages?: ProjectEvidenceBackupBlob[]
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
    isOptionalString(value.projectLogEntryId) &&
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

function isValidGmfStatusValue(value: unknown): boolean {
  return (
    value === 'unconfigured' ||
    value === 'active' ||
    value === 'exempt' ||
    value === 'disabled'
  )
}

function isValidGmfConfigValue(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (!isValidGmfStatusValue(value.status)) return false
  if (
    value.rate !== undefined &&
    (typeof value.rate !== 'number' || !Number.isFinite(value.rate) || value.rate < 0 || value.rate > 0.1)
  ) {
    return false
  }
  if (value.applyToTransfers !== undefined && typeof value.applyToTransfers !== 'boolean') return false
  if (
    value.applyToTitheSettlements !== undefined &&
    typeof value.applyToTitheSettlements !== 'boolean'
  ) {
    return false
  }
  if (value.applyToCreditPayments !== undefined && typeof value.applyToCreditPayments !== 'boolean') {
    return false
  }
  return true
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
    (value.gmfConfig === undefined || isValidGmfConfigValue(value.gmfConfig)) &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    isOptionalString(value.deletedAt)
  )
}

export function isValidTitheAllocationsValue(
  value: unknown,
): value is TitheSettlementAllocation[] {
  if (!Array.isArray(value)) return false
  for (const item of value) {
    if (!isRecord(item)) return false
    if (typeof item.obligationId !== 'string' || item.obligationId.trim().length === 0) {
      return false
    }
    if (
      typeof item.amount !== 'number' ||
      !Number.isFinite(item.amount) ||
      item.amount <= 0
    ) {
      return false
    }
    if (item.mode !== 'directed' && item.mode !== 'fifo') {
      return false
    }
  }
  return true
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
    (value.titheObligationId === undefined ||
      value.titheObligationId === null ||
      (typeof value.titheObligationId === 'string' && value.titheObligationId.trim().length > 0)) &&
    (value.titheAllocations === undefined || isValidTitheAllocationsValue(value.titheAllocations)) &&
    (value.gmfAmount === undefined ||
      (typeof value.gmfAmount === 'number' && Number.isFinite(value.gmfAmount) && value.gmfAmount >= 0)) &&
    (value.gmfRateApplied === undefined ||
      (typeof value.gmfRateApplied === 'number' &&
        Number.isFinite(value.gmfRateApplied) &&
        value.gmfRateApplied >= 0 &&
        value.gmfRateApplied <= 0.1)) &&
    (value.gmfStatusAtTime === undefined || isValidGmfStatusValue(value.gmfStatusAtTime)) &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    isOptionalString(value.deletedAt)
  )
}

export function isValidTitheObligationRecord(value: unknown): value is TitheObligationItem {
  if (!isRecord(value)) return false
  const statusValid = value.status === 'active' || value.status === 'reversed'
  const originValid =
    value.origin === undefined ||
    value.origin === 'income' ||
    value.origin === 'opening_balance'
  if (!originValid) return false

  const isOpening = value.origin === 'opening_balance'
  const sourceValid = isOpening
    ? value.sourceMovementId === null
    : typeof value.sourceMovementId === 'string' && value.sourceMovementId.trim().length > 0

  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    sourceValid &&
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
    isOptionalString(value.periodLabel) &&
    isOptionalString(value.notes) &&
    isOptionalString(value.idempotencyKey) &&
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

export const ALLOWED_BACKUP_EVIDENCE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
])

export const MAX_BACKUP_EVIDENCE_IMAGE_BYTES = 450 * 1024 // 450 KB reales decodificados

const EVIDENCE_DATA_URL_REGEX = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/

function decodeBase64ToBytes(base64: string): Uint8Array | null {
  if (base64.length === 0 || base64.length % 4 !== 0) return null
  try {
    if (typeof atob === 'function') {
      const bin = atob(base64)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i += 1) {
        bytes[i] = bin.charCodeAt(i)
      }
      return bytes
    }
    const maybeBuffer = (globalThis as { Buffer?: { from: (s: string, enc: string) => Uint8Array } })
      .Buffer
    if (maybeBuffer) {
      const buf = maybeBuffer.from(base64, 'base64')
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
    }
    return null
  } catch {
    return null
  }
}

function hasValidImageMagicHeader(mimeType: string, bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false
  if (mimeType === 'image/png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  }
  if (mimeType === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  }
  if (mimeType === 'image/gif') {
    return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38
  }
  if (mimeType === 'image/webp') {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    )
  }
  return false
}

export function validateEvidenceBackupBlob(
  value: unknown,
): { ok: true; decodedBytes: number } | { ok: false; reason: string } {
  if (!isRecord(value)) {
    return { ok: false, reason: 'estructura inválida (no es un objeto).' }
  }
  if (typeof value.id !== 'string' || value.id.trim().length === 0) {
    return { ok: false, reason: 'falta un identificador válido (id).' }
  }
  if (typeof value.entryId !== 'string' || value.entryId.trim().length === 0) {
    return { ok: false, reason: 'falta la referencia al registro de Bitácora (entryId).' }
  }
  if (typeof value.projectId !== 'string' || value.projectId.trim().length === 0) {
    return { ok: false, reason: 'falta la referencia al proyecto (projectId).' }
  }
  if (typeof value.fileName !== 'string' || value.fileName.trim().length === 0) {
    return { ok: false, reason: 'falta el nombre de archivo (fileName).' }
  }
  if (typeof value.createdAt !== 'string' || value.createdAt.trim().length === 0) {
    return { ok: false, reason: 'falta la fecha de creación (createdAt).' }
  }
  if (
    typeof value.sizeBytes !== 'number' ||
    !Number.isFinite(value.sizeBytes) ||
    value.sizeBytes <= 0 ||
    value.sizeBytes > MAX_BACKUP_EVIDENCE_IMAGE_BYTES
  ) {
    return {
      ok: false,
      reason: `el tamaño declarado (${String(value.sizeBytes)}) debe estar entre 1 B y 450 KB.`,
    }
  }
  if (typeof value.mimeType !== 'string') {
    return { ok: false, reason: 'falta el tipo MIME.' }
  }
  const declaredMime = value.mimeType.trim().toLowerCase()
  if (!ALLOWED_BACKUP_EVIDENCE_MIME_TYPES.has(declaredMime)) {
    return {
      ok: false,
      reason: `tipo MIME no permitido ("${value.mimeType}"). Solo se aceptan PNG, JPEG, WebP o GIF.`,
    }
  }
  if (typeof value.dataUrl !== 'string') {
    return { ok: false, reason: 'falta el contenido de imagen (dataUrl).' }
  }

  const match = EVIDENCE_DATA_URL_REGEX.exec(value.dataUrl)
  if (!match) {
    return {
      ok: false,
      reason: 'el contenido base64 está vacío, mal formado o contiene caracteres inválidos.',
    }
  }

  const dataUrlMime = match[1].toLowerCase()
  const base64Payload = match[2]
  if (!ALLOWED_BACKUP_EVIDENCE_MIME_TYPES.has(dataUrlMime) || dataUrlMime !== declaredMime) {
    return {
      ok: false,
      reason: `el tipo MIME del dataUrl ("${dataUrlMime}") no coincide con el declarado ("${declaredMime}").`,
    }
  }
  if (base64Payload.length < 16 || base64Payload.length % 4 !== 0) {
    return {
      ok: false,
      reason: 'el payload base64 es demasiado corto o tiene relleno inválido.',
    }
  }

  // Comprobar tamaño real decodificado ANTES de decodificar grandes payloads
  const padding = base64Payload.endsWith('==') ? 2 : base64Payload.endsWith('=') ? 1 : 0
  const expectedDecodedBytes = (base64Payload.length * 3) / 4 - padding
  if (expectedDecodedBytes <= 0) {
    return { ok: false, reason: 'la imagen está vacía (0 bytes reales).' }
  }
  if (expectedDecodedBytes > MAX_BACKUP_EVIDENCE_IMAGE_BYTES) {
    return {
      ok: false,
      reason: `el tamaño real decodificado (${Math.round(expectedDecodedBytes / 1024)} KB) supera el límite máximo de 450 KB.`,
    }
  }

  const bytes = decodeBase64ToBytes(base64Payload)
  if (!bytes || bytes.length === 0) {
    return { ok: false, reason: 'no se pudo decodificar el contenido base64 de la imagen.' }
  }
  if (bytes.length > MAX_BACKUP_EVIDENCE_IMAGE_BYTES) {
    return {
      ok: false,
      reason: `el tamaño decodificado (${Math.round(bytes.length / 1024)} KB) supera el límite de 450 KB.`,
    }
  }
  if (!hasValidImageMagicHeader(dataUrlMime, bytes)) {
    return {
      ok: false,
      reason: `la imagen está corrupta o su cabecera binaria no corresponde a ${dataUrlMime}.`,
    }
  }

  return { ok: true, decodedBytes: bytes.length }
}

export function isValidEvidenceBackupBlob(value: unknown): value is ProjectEvidenceBackupBlob {
  return validateEvidenceBackupBlob(value).ok
}

export function getModuleLabel(moduleId: BackupModuleId): string {
  return BACKUP_MODULES_CATALOG.find((m) => m.id === moduleId)?.label ?? moduleId
}
