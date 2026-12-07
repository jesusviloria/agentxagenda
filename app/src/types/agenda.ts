export type PageId =
  | 'home'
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
// Módulo Finanzas (cuentas, diezmo selectivo, transferencias, crédito e historial)
// ============================================================================

export type FinanceEntryType = 'income' | 'expense'

export type FinanceMovementType =
  | 'income'
  | 'expense'
  | 'transfer'
  | 'credit_purchase'
  | 'credit_payment'
  | 'opening_balance'
  | 'tithe_settlement'
  | 'reversal'

export type FinanceAccountType =
  | 'cash'
  | 'bank'
  | 'digital_wallet'
  | 'savings'
  | 'credit'
  | 'tithe'

export type FinancePeriod = 'this_month' | 'last_30_days' | 'this_year' | 'all'

export type FinanceSyncStatus = 'pending' | 'synced' | 'error'

export interface FinanceAccount {
  id: string
  name: string
  type: FinanceAccountType
  /** Banco o entidad opcional (ideal para cuentas bancarias y tarjetas) */
  institution?: string
  /** Saldo de apertura registrado (para crédito: deuda inicial) */
  openingBalance: number
  /** Saldo calculado dinámicamente a partir de movimientos (no es fuente duplicada) */
  currentBalance: number
  /** Cupo total asignado (solo para cuentas tipo credit) */
  creditLimit: number
  /** Cupo utilizado calculado (solo para cuentas tipo credit) */
  creditUsed: number
  currency: string
  isActive: boolean
  /** Permite saldo negativo explícitamente en cuentas líquidas */
  allowNegative?: boolean
  /** Permite sobregiro explícitamente en tarjetas de crédito */
  allowOverdraft?: boolean
  /** Estado de sincronización preparado para futura integración con Supabase */
  syncStatus?: FinanceSyncStatus
  lastSyncedAt?: string | null
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

export interface FinanceAccountInput {
  name: string
  type: Exclude<FinanceAccountType, 'tithe'>
  institution?: string
  openingBalance?: number
  creditLimit?: number
  currency?: string
  allowNegative?: boolean
  allowOverdraft?: boolean
}

export interface FinanceAccountSnapshot extends FinanceAccount {
  /** Cupo disponible = creditLimit - creditUsed (solo tarjetas de crédito) */
  creditAvailable: number
  /** Porcentaje del cupo utilizado (0..100+, solo tarjetas) */
  creditUtilizationPercent: number
  /** Obligación de diezmo pendiente (solo cuenta especial Diezmo) */
  pendingTithe: number
}

export interface FinanceMovementItem {
  id: string
  type: FinanceMovementType
  description: string
  amount: number
  category: string
  /** Fecha YYYY-MM-DD */
  date: string
  /** Cuenta de origen (gastos, transferencias, pagos de tarjeta, liquidación de diezmo) */
  sourceAccountId?: string | null
  /** Cuenta de destino (ingresos, transferencias, saldo inicial, referencia a diezmo) */
  destinationAccountId?: string | null
  /** Tarjeta de crédito (compras con tarjeta, pagos de tarjeta, saldo inicial de deuda) */
  cardAccountId?: string | null
  /** Proyecto opcional asociado */
  projectId?: string | null
  /** Indica si un ingreso está sujeto a diezmo (10%) */
  subjectToTithe?: boolean
  /** ID de la obligación de diezmo generada o liquidada, si aplica */
  titheObligationId?: string | null
  /** ID del movimiento relacionado (ej. movimiento original que se revierte) */
  relatedMovementId?: string | null
  /** Tipo original del movimiento revertido cuando type === 'reversal' */
  reversesType?: Exclude<FinanceMovementType, 'reversal'> | null
  /** ID de la reversión que anuló este movimiento, si fue revertido */
  reversedByMovementId?: string | null
  /** Identificador compartido de pares de transferencia o auditoría */
  transferGroupId?: string | null
  /** Marca explícita de registros legados sin cuenta asignada */
  isLegacyUnassigned?: boolean
  /** Clave idempotente de operación para evitar duplicados al reintentar o pulsar varias veces */
  idempotencyKey?: string | null
  /** Estado de sincronización preparado para futura integración con Supabase */
  syncStatus?: FinanceSyncStatus
  lastSyncedAt?: string | null
  notes?: string
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

export interface FinanceEntryItem extends FinanceMovementItem {
  type: FinanceEntryType
}

export interface FinanceEntryInput {
  type: FinanceEntryType
  description: string
  amount: number
  category: string
  date: string
  projectId?: string | null
  notes?: string
  sourceAccountId?: string | null
  destinationAccountId?: string | null
  subjectToTithe?: boolean
}

export interface TitheObligationItem {
  id: string
  /** Movimiento de ingreso que originó esta obligación (clave única anti-duplicado) */
  sourceMovementId: string
  accountId: string | null
  grossIncomeAmount: number
  /** Exactamente el 10% del ingreso bruto */
  titheAmount: number
  /** Exactamente el 90% restante disponible para planificación */
  netIncomeAmount: number
  date: string
  description: string
  status: 'active' | 'reversed'
  syncStatus?: FinanceSyncStatus
  lastSyncedAt?: string | null
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

export type FinanceSyncEntityType = 'account' | 'movement' | 'tithe_obligation'

export interface FinanceOutboxItem {
  /** Clave idempotente única por entidad/operación */
  idempotencyKey: string
  entityType: FinanceSyncEntityType
  entityId: string
  action: 'upsert' | 'delete'
  payloadUpdatedAt: string
  syncStatus: FinanceSyncStatus
  attempts: number
  lastError?: string | null
  createdAt: string
  updatedAt: string
}

export interface FinanceBackupFile {
  app: 'Agenda AGENTX'
  module: 'finance'
  schemaVersion: 2
  exportedAt: string
  storageKeys: {
    accounts: string
    movements: string
    titheObligations: string
    outbox: string
  }
  data: {
    accounts: FinanceAccount[]
    movements: FinanceMovementItem[]
    titheObligations: TitheObligationItem[]
    outbox: FinanceOutboxItem[]
  }
}

export interface TitheSummary {
  totalGenerated: number
  totalSettled: number
  pendingBalance: number
  activeObligationsCount: number
  settlementsCount: number
  obligations: TitheObligationItem[]
  settlements: FinanceMovementItem[]
}

export interface FinanceDashboardOverview {
  /** Dinero disponible neto = totalLiquidAssets - tithePending */
  netAvailableMoney: number
  /** Suma de saldos en cuentas de efectivo, bancarias, digitales y ahorros (sin Diezmo ni crédito) */
  totalLiquidAssets: number
  /** Suma del cupo utilizado en tarjetas de crédito */
  totalCreditDebt: number
  /** Suma del cupo disponible en tarjetas de crédito (no se suma como dinero propio) */
  totalCreditAvailable: number
  /** Obligación pendiente de diezmo */
  tithePending: number
}
