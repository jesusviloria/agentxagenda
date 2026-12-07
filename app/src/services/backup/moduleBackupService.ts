import { DEFAULT_CALENDAR_ID } from '../../data/calendars'
import type {
  EntitySyncQueueItem,
  FinanceAccount,
  FinanceMovementItem,
  FinanceOutboxItem,
  HabitLogItem,
  QueuedReminderOperation,
  TaskItem,
  TaskSyncQueueItem,
  TitheObligationItem,
} from '../../types/agenda'
import { getBogotaNow } from '../../utils/dateTime'
import { financeAccountsRepository } from '../repositories/financeAccountsRepository'
import { financeMovementsRepository } from '../repositories/financeMovementsRepository'
import { FINANCE_OUTBOX_STORAGE_KEY, financeSyncQueue } from '../repositories/financeSyncQueue'
import { habitsRepository } from '../repositories/habitsRepository'
import { notesRepository } from '../repositories/notesRepository'
import { projectsRepository } from '../repositories/projectsRepository'
import { titheRepository } from '../repositories/titheRepository'
import { agendaStorage, DEFAULT_NOTIFICATION_PREFS } from '../storage'
import { applyTheme, loadTheme, saveTheme, type ThemeMode } from '../theme'
import {
  BACKUP_APPLICATION,
  BACKUP_MODULES_CATALOG,
  BACKUP_SCHEMA_VERSION,
  getModuleLabel,
  isBackupModuleId,
  isRecord,
  isValidCalendarRecord,
  isValidEntitySyncQueueRecord,
  isValidEventRecord,
  isValidFinanceAccountRecord,
  isValidFinanceMovementRecord,
  isValidFinanceOutboxRecord,
  isValidHabitLogRecord,
  isValidHabitRecord,
  isValidInboxRecord,
  isValidNoteRecord,
  isValidNotificationPrefsRecord,
  isValidPreSyncBackupString,
  isValidProjectRecord,
  isValidReminderRecord,
  isValidTaskRecord,
  isValidTaskSyncQueueRecord,
  isValidTitheObligationRecord,
  type BackupConflictDetail,
  type BackupImportPreview,
  type BackupImportStrategy,
  type BackupLastDates,
  type BackupModuleId,
  type BackupModuleRecordsMap,
  type BackupPreviewResult,
  type BackupSyncStateSummary,
  type FullBackupFile,
  type FullBackupManifestEntry,
  type FullBackupSeededFlags,
  type FullBackupSyncState,
  type ModuleBackupFile,
  type ModuleImportSummary,
} from './backupSchema'

const BACKUP_META_KEY = 'agenda_agentx_backup_meta_v1'
const PRE_IMPORT_BACKUP_KEY = 'agenda_agentx_pre_import_backup_v1'

// Claves existentes exactas (NO modificar nunca)
const EXISTING_KEYS = {
  inbox: 'agenda_agentx_inbox_v1',
  tasks: 'agenda_agentx_tasks_v1',
  calendars: 'agenda_agentx_calendars_v1',
  calendarsSeeded: 'agenda_agentx_calendars_seeded_v1',
  events: 'agenda_agentx_events_v1',
  calendarZoom: 'agenda_agentx_cal_zoom_v1',
  projects: 'agenda_agentx_projects_v1',
  projectsSeeded: 'agenda_agentx_projects_seeded_v1',
  projectTasksSeeded: 'agenda_agentx_project_tasks_seeded_v1',
  habits: 'agenda_agentx_habits_v1',
  habitLogs: 'agenda_agentx_habit_logs_v1',
  notes: 'agenda_agentx_notes_v1',
  financeAccounts: 'agenda_agentx_finance_accounts_v1',
  financeAccountsSeeded: 'agenda_agentx_finance_accounts_seeded_v1',
  financeMovements: 'agenda_agentx_finance_v1',
  titheObligations: 'agenda_agentx_tithe_obligations_v1',
  financeOutbox: FINANCE_OUTBOX_STORAGE_KEY,
  notificationPrefs: 'agenda_agentx_notification_prefs_v1',
  reminderQueue: 'agenda_agentx_reminder_queue_v1',
  taskSyncQueue: 'agenda_agentx_task_sync_queue_v1',
  entitySyncQueue: 'agenda_agentx_entity_sync_queue_v1',
  preSyncBackup: 'agenda_agentx_pre_sync_backup_v1',
  theme: 'agenda_agentx_theme_v1',
} as const

// ============================================================================
// Metadatos de último respaldo por módulo
// ============================================================================

export function loadBackupLastDates(): BackupLastDates {
  try {
    const raw = window.localStorage.getItem(BACKUP_META_KEY)
    if (!raw) return { modules: {} }
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return { modules: {} }
    const modules: Partial<Record<BackupModuleId, string>> = {}
    if (isRecord(parsed.modules)) {
      for (const [k, v] of Object.entries(parsed.modules)) {
        if (isBackupModuleId(k) && typeof v === 'string') {
          modules[k] = v
        }
      }
    }
    return {
      full: typeof parsed.full === 'string' ? parsed.full : undefined,
      modules,
    }
  } catch {
    return { modules: {} }
  }
}

function recordBackupExportTimestamp(scope: BackupModuleId | 'full', iso: string): BackupLastDates {
  const current = loadBackupLastDates()
  const next: BackupLastDates =
    scope === 'full'
      ? {
          full: iso,
          modules: {
            ...current.modules,
            inbox: iso,
            tasks: iso,
            calendar: iso,
            projects: iso,
            habits: iso,
            notes: iso,
            finance: iso,
            notifications_prefs: iso,
            settings: iso,
          },
        }
      : {
          ...current,
          modules: {
            ...current.modules,
            [scope]: iso,
          },
        }
  try {
    window.localStorage.setItem(BACKUP_META_KEY, JSON.stringify(next))
  } catch {
    // Ignorar error de cuota en metadatos auxiliares
  }
  return next
}

// ============================================================================
// Lectura actual de cada módulo (conservando IDs, fechas y borrados lógicos)
// ============================================================================

function readModuleRecords<M extends BackupModuleId>(moduleId: M): BackupModuleRecordsMap[M] {
  switch (moduleId) {
    case 'inbox':
      return { items: agendaStorage.loadInbox() } as BackupModuleRecordsMap[M]
    case 'tasks':
      return { tasks: agendaStorage.loadTasks() } as BackupModuleRecordsMap[M]
    case 'calendar':
      return {
        calendars: agendaStorage.loadCalendars(),
        events: agendaStorage.loadEvents(),
        calendarZoom: agendaStorage.loadCalendarZoom(64),
      } as BackupModuleRecordsMap[M]
    case 'projects': {
      const projects = projectsRepository.listAll()
      const associatedTasks = agendaStorage.loadTasks().filter((t) => Boolean(t.projectId))
      return { projects, associatedTasks } as BackupModuleRecordsMap[M]
    }
    case 'habits':
      return {
        habits: habitsRepository.listAllHabits(),
        logs: habitsRepository.listLogs(),
      } as BackupModuleRecordsMap[M]
    case 'notes':
      return { notes: notesRepository.listAll() } as BackupModuleRecordsMap[M]
    case 'finance':
      return {
        accounts: financeAccountsRepository.listAll(),
        movements: financeMovementsRepository.listAll(),
        titheObligations: titheRepository.listAll(),
        outbox: financeSyncQueue.listAll(),
      } as BackupModuleRecordsMap[M]
    case 'notifications_prefs':
      return {
        notificationPrefs: agendaStorage.loadNotificationPrefs(),
        reminderQueue: agendaStorage.loadReminderQueue(),
      } as BackupModuleRecordsMap[M]
    case 'settings':
      return {
        theme: loadTheme(),
        calendarZoom: agendaStorage.loadCalendarZoom(64),
      } as BackupModuleRecordsMap[M]
  }
}

function countRecordsForModule<M extends BackupModuleId>(
  moduleId: M,
  records: BackupModuleRecordsMap[M],
): number {
  switch (moduleId) {
    case 'inbox':
      return (records as BackupModuleRecordsMap['inbox']).items.length
    case 'tasks':
      return (records as BackupModuleRecordsMap['tasks']).tasks.length
    case 'calendar': {
      const r = records as BackupModuleRecordsMap['calendar']
      return r.calendars.length + r.events.length
    }
    case 'projects': {
      const r = records as BackupModuleRecordsMap['projects']
      return r.projects.length + r.associatedTasks.length
    }
    case 'habits': {
      const r = records as BackupModuleRecordsMap['habits']
      return r.habits.length + r.logs.length
    }
    case 'notes':
      return (records as BackupModuleRecordsMap['notes']).notes.length
    case 'finance': {
      const r = records as BackupModuleRecordsMap['finance']
      return r.accounts.length + r.movements.length + r.titheObligations.length + r.outbox.length
    }
    case 'notifications_prefs': {
      const r = records as BackupModuleRecordsMap['notifications_prefs']
      return 1 + r.reminderQueue.length
    }
    case 'settings':
      return 2
  }
}

export function getLiveModuleRecordCounts(): Record<BackupModuleId, number> {
  const counts = {} as Record<BackupModuleId, number>
  for (const desc of BACKUP_MODULES_CATALOG) {
    const records = readModuleRecords(desc.id)
    counts[desc.id] = countRecordsForModule(desc.id, records)
  }
  return counts
}

// ============================================================================
// Exportación JSON individual y completa
// ============================================================================

export function buildModuleBackup<M extends BackupModuleId>(moduleId: M): ModuleBackupFile<M> {
  const records = readModuleRecords(moduleId)
  const desc = BACKUP_MODULES_CATALOG.find((m) => m.id === moduleId)!
  return {
    application: BACKUP_APPLICATION,
    kind: 'module_backup',
    module: moduleId,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    records,
    metadata: {
      recordCount: countRecordsForModule(moduleId, records),
      storageKeys: [...desc.storageKeys],
      includesDeletedRecords: true,
    },
  }
}

function readSeededFlags(): FullBackupSeededFlags {
  try {
    return {
      calendarsSeeded: window.localStorage.getItem(EXISTING_KEYS.calendarsSeeded) === '1',
      projectsSeeded: window.localStorage.getItem(EXISTING_KEYS.projectsSeeded) === '1',
      projectTasksSeeded: window.localStorage.getItem(EXISTING_KEYS.projectTasksSeeded) === '1',
      financeAccountsSeeded:
        window.localStorage.getItem(EXISTING_KEYS.financeAccountsSeeded) === 'true',
    }
  } catch {
    return {}
  }
}

function readFullSyncState(): FullBackupSyncState {
  return {
    taskSyncQueue: agendaStorage.loadTaskSyncQueue(),
    entitySyncQueue: agendaStorage.loadEntitySyncQueue(),
    preSyncBackup: agendaStorage.loadPreSyncBackup(),
    seededFlags: readSeededFlags(),
  }
}

export function buildFullBackup(): FullBackupFile {
  const exportedAt = new Date().toISOString()
  const modules: BackupModuleRecordsMap = {
    inbox: readModuleRecords('inbox'),
    tasks: readModuleRecords('tasks'),
    calendar: readModuleRecords('calendar'),
    projects: readModuleRecords('projects'),
    habits: readModuleRecords('habits'),
    notes: readModuleRecords('notes'),
    finance: readModuleRecords('finance'),
    notifications_prefs: readModuleRecords('notifications_prefs'),
    settings: readModuleRecords('settings'),
  }
  const syncState = readFullSyncState()

  const manifestModules: FullBackupManifestEntry[] = BACKUP_MODULES_CATALOG.map((desc) => ({
    module: desc.id,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    recordCount: countRecordsForModule(desc.id, modules[desc.id]),
  }))

  const totalRecords = manifestModules.reduce((acc, m) => acc + m.recordCount, 0)
  const pendingSyncOperations =
    syncState.taskSyncQueue.length +
    syncState.entitySyncQueue.length +
    modules.finance.outbox.filter((o) => o.syncStatus !== 'synced').length +
    modules.notifications_prefs.reminderQueue.filter((r) => !r.synced).length

  return {
    application: BACKUP_APPLICATION,
    kind: 'full_backup',
    module: 'full',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt,
    manifest: {
      modules: manifestModules,
      totalRecords,
      pendingSyncOperations,
      hasPreSyncBackup: Boolean(syncState.preSyncBackup),
    },
    modules,
    syncState,
    metadata: {
      excludesAuthSecrets: true,
      includesDeletedRecords: true,
      includesSyncQueues: true,
    },
  }
}

export function downloadBackupFile(
  backup: ModuleBackupFile | FullBackupFile,
): { fileName: string; lastDates: BackupLastDates } {
  const dateKey = getBogotaNow().dateKey
  const slug = backup.kind === 'full_backup' ? 'completo' : backup.module.replace(/_/g, '-')
  const fileName = `agentx-agenda-respaldo-${slug}-${dateKey}.json`
  const json = JSON.stringify(backup, null, 2)
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)

  const lastDates = recordBackupExportTimestamp(
    backup.kind === 'full_backup' ? 'full' : backup.module,
    backup.exportedAt,
  )
  return { fileName, lastDates }
}

// ============================================================================
// Motor determinista de fusión por IDs estables y resolución por updatedAt
// ============================================================================

interface VersionedEntity {
  id: string
  createdAt?: string
  updatedAt?: string
  deletedAt?: string | null
}

function toTs(iso: string | undefined | null): number {
  if (!iso) return 0
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? 0 : ms
}

function effectiveUpdatedAt(item: VersionedEntity): string {
  return item.updatedAt || item.createdAt || '1970-01-01T00:00:00.000Z'
}

function stableJson(value: unknown): string {
  try {
    return JSON.stringify(value)
  } catch {
    return ''
  }
}

interface MergeCollectionResult<T> {
  merged: T[]
  newCount: number
  unchangedCount: number
  duplicateCount: number
  updatedFromImportCount: number
  keptLocalConflictCount: number
  conflicts: BackupConflictDetail[]
}

function mergeVersionedCollection<T extends VersionedEntity>(params: {
  moduleId: BackupModuleId
  local: T[]
  incoming: T[]
  strategy: BackupImportStrategy
  getLabel: (item: T) => string
}): MergeCollectionResult<T> {
  const { moduleId, local, incoming, strategy, getLabel } = params
  const localMap = new Map<string, T>()
  for (const item of local) {
    localMap.set(item.id, item)
  }

  // Deduplicar registros repetidos dentro del propio archivo importado conservando el más reciente
  const incomingDedup = new Map<string, T>()
  let duplicateCount = 0
  for (const item of incoming) {
    const prev = incomingDedup.get(item.id)
    if (!prev) {
      incomingDedup.set(item.id, item)
    } else {
      duplicateCount += 1
      if (toTs(effectiveUpdatedAt(item)) > toTs(effectiveUpdatedAt(prev))) {
        incomingDedup.set(item.id, item)
      }
    }
  }

  let newCount = 0
  let unchangedCount = 0
  let updatedFromImportCount = 0
  let keptLocalConflictCount = 0
  const conflicts: BackupConflictDetail[] = []

  if (strategy === 'replace') {
    for (const [id, inc] of incomingDedup.entries()) {
      const existing = localMap.get(id)
      if (!existing) {
        newCount += 1
      } else if (stableJson(existing) === stableJson(inc)) {
        unchangedCount += 1
      } else {
        updatedFromImportCount += 1
      }
    }
    return {
      merged: Array.from(incomingDedup.values()),
      newCount,
      unchangedCount,
      duplicateCount,
      updatedFromImportCount,
      keptLocalConflictCount,
      conflicts,
    }
  }

  // Estrategia predeterminada: FUSIONAR por ID estable y política updatedAt
  const mergedMap = new Map<string, T>(localMap)
  for (const [id, inc] of incomingDedup.entries()) {
    const existing = mergedMap.get(id)
    if (!existing) {
      mergedMap.set(id, inc)
      newCount += 1
      continue
    }

    if (stableJson(existing) === stableJson(inc)) {
      unchangedCount += 1
      duplicateCount += 1
      continue
    }

    const localUpdated = effectiveUpdatedAt(existing)
    const incomingUpdated = effectiveUpdatedAt(inc)
    const localMs = toTs(localUpdated)
    const incomingMs = toTs(incomingUpdated)

    if (incomingMs > localMs) {
      mergedMap.set(id, inc)
      updatedFromImportCount += 1
      conflicts.push({
        module: moduleId,
        recordId: id,
        label: getLabel(inc),
        localUpdatedAt: localUpdated,
        importedUpdatedAt: incomingUpdated,
        resolution: 'applied_import',
      })
    } else {
      // Local igual o más reciente: nunca sobrescribir silenciosamente datos más recientes
      keptLocalConflictCount += 1
      conflicts.push({
        module: moduleId,
        recordId: id,
        label: getLabel(existing),
        localUpdatedAt: localUpdated,
        importedUpdatedAt: incomingUpdated,
        resolution: 'kept_local',
      })
    }
  }

  return {
    merged: Array.from(mergedMap.values()),
    newCount,
    unchangedCount,
    duplicateCount,
    updatedFromImportCount,
    keptLocalConflictCount,
    conflicts,
  }
}

// ============================================================================
// Validación estricta de módulos individuales y respaldos completos
// ============================================================================

function validateModuleRecords(
  moduleId: BackupModuleId,
  rawRecords: unknown,
  errors: string[],
  warnings: string[],
): BackupModuleRecordsMap[BackupModuleId] | null {
  if (!isRecord(rawRecords)) {
    errors.push(`El bloque de registros del módulo "${getModuleLabel(moduleId)}" no es un objeto válido.`)
    return null
  }

  switch (moduleId) {
    case 'inbox': {
      if (!Array.isArray(rawRecords.items)) {
        errors.push('INBOX: falta el arreglo "items".')
        return null
      }
      const invalidIdx = rawRecords.items.findIndex((i) => !isValidInboxRecord(i))
      if (invalidIdx >= 0) {
        errors.push(`INBOX: registro #${invalidIdx + 1} tiene una estructura inválida.`)
        return null
      }
      return { items: rawRecords.items }
    }

    case 'tasks': {
      if (!Array.isArray(rawRecords.tasks)) {
        errors.push('Tareas: falta el arreglo "tasks".')
        return null
      }
      const invalidIdx = rawRecords.tasks.findIndex((t) => !isValidTaskRecord(t))
      if (invalidIdx >= 0) {
        errors.push(`Tareas: registro #${invalidIdx + 1} tiene una estructura inválida.`)
        return null
      }
      return { tasks: rawRecords.tasks }
    }

    case 'calendar': {
      if (!Array.isArray(rawRecords.calendars) || !Array.isArray(rawRecords.events)) {
        errors.push('Calendario: faltan los arreglos "calendars" o "events".')
        return null
      }
      const badCal = rawRecords.calendars.findIndex((c) => !isValidCalendarRecord(c))
      if (badCal >= 0) {
        errors.push(`Calendario: calendario #${badCal + 1} inválido.`)
        return null
      }
      const badEvt = rawRecords.events.findIndex((e) => !isValidEventRecord(e))
      if (badEvt >= 0) {
        errors.push(`Calendario: evento #${badEvt + 1} inválido.`)
        return null
      }
      const calIds = new Set(rawRecords.calendars.map((c) => c.id))
      for (const evt of rawRecords.events) {
        if (evt.calendarId && !calIds.has(evt.calendarId) && evt.calendarId !== DEFAULT_CALENDAR_ID) {
          warnings.push(
            `Evento "${evt.title}" referencia el calendario "${evt.calendarId}" (se conservará su ID).`,
          )
        }
      }
      const zoom =
        typeof rawRecords.calendarZoom === 'number' && Number.isFinite(rawRecords.calendarZoom)
          ? rawRecords.calendarZoom
          : undefined
      return {
        calendars: rawRecords.calendars,
        events: rawRecords.events,
        calendarZoom: zoom,
      }
    }

    case 'projects': {
      if (!Array.isArray(rawRecords.projects)) {
        errors.push('Proyectos: falta el arreglo "projects".')
        return null
      }
      const badProj = rawRecords.projects.findIndex((p) => !isValidProjectRecord(p))
      if (badProj >= 0) {
        errors.push(`Proyectos: proyecto #${badProj + 1} inválido.`)
        return null
      }
      const associatedTasksRaw = rawRecords.associatedTasks ?? []
      if (!Array.isArray(associatedTasksRaw)) {
        errors.push('Proyectos: "associatedTasks" debe ser un arreglo.')
        return null
      }
      const badTask = associatedTasksRaw.findIndex((t) => !isValidTaskRecord(t))
      if (badTask >= 0) {
        errors.push(`Proyectos: tarea asociada #${badTask + 1} inválida.`)
        return null
      }
      const projIds = new Set(rawRecords.projects.map((p) => p.id))
      for (const proj of rawRecords.projects) {
        if (proj.parentProjectId === proj.id) {
          errors.push(`Proyectos: "${proj.name}" no puede ser subproyecto de sí mismo.`)
          return null
        }
        if (proj.parentProjectId && !projIds.has(proj.parentProjectId)) {
          warnings.push(
            `Subproyecto "${proj.name}" referencia un proyecto padre (${proj.parentProjectId}) fuera de este archivo.`,
          )
        }
      }
      return {
        projects: rawRecords.projects,
        associatedTasks: associatedTasksRaw,
      }
    }

    case 'habits': {
      if (!Array.isArray(rawRecords.habits) || !Array.isArray(rawRecords.logs)) {
        errors.push('Hábitos: faltan los arreglos "habits" o "logs".')
        return null
      }
      const badHabit = rawRecords.habits.findIndex((h) => !isValidHabitRecord(h))
      if (badHabit >= 0) {
        errors.push(`Hábitos: hábito #${badHabit + 1} inválido.`)
        return null
      }
      const badLog = rawRecords.logs.findIndex((l) => !isValidHabitLogRecord(l))
      if (badLog >= 0) {
        errors.push(`Hábitos: registro diario #${badLog + 1} inválido.`)
        return null
      }
      const habitIds = new Set([
        ...rawRecords.habits.map((h) => h.id),
        ...habitsRepository.listAllHabits().map((h) => h.id),
      ])
      const orphanLogs = rawRecords.logs.filter((l) => !habitIds.has(l.habitId))
      if (orphanLogs.length > 0) {
        errors.push(
          `Hábitos: existen ${orphanLogs.length} registros diarios sin hábito correspondiente.`,
        )
        return null
      }
      return {
        habits: rawRecords.habits,
        logs: rawRecords.logs,
      }
    }

    case 'notes': {
      if (!Array.isArray(rawRecords.notes)) {
        errors.push('Notas: falta el arreglo "notes".')
        return null
      }
      const badNote = rawRecords.notes.findIndex((n) => !isValidNoteRecord(n))
      if (badNote >= 0) {
        errors.push(`Notas: nota #${badNote + 1} inválida.`)
        return null
      }
      return { notes: rawRecords.notes }
    }

    case 'finance': {
      if (
        !Array.isArray(rawRecords.accounts) ||
        !Array.isArray(rawRecords.movements) ||
        !Array.isArray(rawRecords.titheObligations)
      ) {
        errors.push('Finanzas: faltan arreglos obligatorios (accounts, movements o titheObligations).')
        return null
      }
      const outboxRaw = rawRecords.outbox ?? []
      if (!Array.isArray(outboxRaw)) {
        errors.push('Finanzas: "outbox" debe ser un arreglo.')
        return null
      }
      const badAcc = rawRecords.accounts.findIndex((a) => !isValidFinanceAccountRecord(a))
      if (badAcc >= 0) {
        errors.push(`Finanzas: cuenta #${badAcc + 1} inválida.`)
        return null
      }
      const badMov = rawRecords.movements.findIndex((m) => !isValidFinanceMovementRecord(m))
      if (badMov >= 0) {
        errors.push(`Finanzas: movimiento #${badMov + 1} inválido.`)
        return null
      }
      const badTithe = rawRecords.titheObligations.findIndex((o) => !isValidTitheObligationRecord(o))
      if (badTithe >= 0) {
        errors.push(`Finanzas: obligación de diezmo #${badTithe + 1} inválida.`)
        return null
      }
      const badOut = outboxRaw.findIndex((o) => !isValidFinanceOutboxRecord(o))
      if (badOut >= 0) {
        errors.push(`Finanzas: elemento de cola outbox #${badOut + 1} inválido.`)
        return null
      }
      // Validar integridad relacional de cuentas y obligaciones de diezmo
      const accIds = new Set([
        ...rawRecords.accounts.map((a) => a.id),
        ...financeAccountsRepository.listAll().map((a) => a.id),
      ])
      const movIds = new Set([
        ...rawRecords.movements.map((m) => m.id),
        ...financeMovementsRepository.listAll().map((m) => m.id),
      ])
      for (const m of rawRecords.movements) {
        if (m.sourceAccountId && !accIds.has(m.sourceAccountId)) {
          errors.push(
            `Finanzas: el movimiento "${m.description}" referencia una cuenta origen inexistente (${m.sourceAccountId}).`,
          )
          return null
        }
        if (m.destinationAccountId && !accIds.has(m.destinationAccountId)) {
          errors.push(
            `Finanzas: el movimiento "${m.description}" referencia una cuenta destino inexistente (${m.destinationAccountId}).`,
          )
          return null
        }
        if (m.cardAccountId && !accIds.has(m.cardAccountId)) {
          errors.push(
            `Finanzas: el movimiento "${m.description}" referencia una tarjeta inexistente (${m.cardAccountId}).`,
          )
          return null
        }
      }
      for (const obl of rawRecords.titheObligations) {
        if (!movIds.has(obl.sourceMovementId)) {
          errors.push(
            `Finanzas: la obligación de diezmo "${obl.description}" no tiene su movimiento de ingreso origen (${obl.sourceMovementId}).`,
          )
          return null
        }
      }
      return {
        accounts: rawRecords.accounts,
        movements: rawRecords.movements,
        titheObligations: rawRecords.titheObligations,
        outbox: outboxRaw,
      }
    }

    case 'notifications_prefs': {
      if (!isValidNotificationPrefsRecord(rawRecords.notificationPrefs)) {
        errors.push('Notificaciones: preferencias inválidas.')
        return null
      }
      const queueRaw = rawRecords.reminderQueue ?? []
      if (!Array.isArray(queueRaw)) {
        errors.push('Notificaciones: "reminderQueue" debe ser un arreglo.')
        return null
      }
      const badRem = queueRaw.findIndex((r) => !isValidReminderRecord(r))
      if (badRem >= 0) {
        errors.push(`Notificaciones: recordatorio en cola #${badRem + 1} inválido.`)
        return null
      }
      return {
        notificationPrefs: rawRecords.notificationPrefs,
        reminderQueue: queueRaw,
      }
    }

    case 'settings': {
      const themeVal = rawRecords.theme
      const zoomVal = rawRecords.calendarZoom
      if (
        (themeVal !== 'light' && themeVal !== 'dark') ||
        typeof zoomVal !== 'number' ||
        !Number.isFinite(zoomVal) ||
        zoomVal < 32 ||
        zoomVal > 140
      ) {
        errors.push('Configuraciones: tema o zoom del calendario inválidos.')
        return null
      }
      return {
        theme: themeVal,
        calendarZoom: Math.round(zoomVal),
      }
    }
  }
}

// ============================================================================
// Vista previa y cálculo de resumen por módulo (sin escribir nada aún)
// ============================================================================

function computeModuleSummary<M extends BackupModuleId>(
  moduleId: M,
  incomingRecords: BackupModuleRecordsMap[M],
  strategy: BackupImportStrategy,
): ModuleImportSummary {
  const localRecords = readModuleRecords(moduleId)
  const label = getModuleLabel(moduleId)

  let incomingCount = 0
  let newCount = 0
  let unchangedCount = 0
  let duplicateCount = 0
  let updatedFromImportCount = 0
  let keptLocalConflictCount = 0
  const conflicts: BackupConflictDetail[] = []

  const accumulate = <T extends VersionedEntity>(
    local: T[],
    incoming: T[],
    getItemLabel: (item: T) => string,
  ) => {
    incomingCount += incoming.length
    const res = mergeVersionedCollection({
      moduleId,
      local,
      incoming,
      strategy,
      getLabel: getItemLabel,
    })
    newCount += res.newCount
    unchangedCount += res.unchangedCount
    duplicateCount += res.duplicateCount
    updatedFromImportCount += res.updatedFromImportCount
    keptLocalConflictCount += res.keptLocalConflictCount
    conflicts.push(...res.conflicts)
  }

  switch (moduleId) {
    case 'inbox':
      accumulate(
        (localRecords as BackupModuleRecordsMap['inbox']).items,
        (incomingRecords as BackupModuleRecordsMap['inbox']).items,
        (i) => i.content.slice(0, 60),
      )
      break
    case 'tasks':
      accumulate(
        (localRecords as BackupModuleRecordsMap['tasks']).tasks,
        (incomingRecords as BackupModuleRecordsMap['tasks']).tasks,
        (t) => t.title,
      )
      break
    case 'calendar': {
      const loc = localRecords as BackupModuleRecordsMap['calendar']
      const inc = incomingRecords as BackupModuleRecordsMap['calendar']
      accumulate(loc.calendars, inc.calendars, (c) => `Calendario: ${c.name}`)
      accumulate(loc.events, inc.events, (e) => `Evento: ${e.title}`)
      break
    }
    case 'projects': {
      const loc = localRecords as BackupModuleRecordsMap['projects']
      const inc = incomingRecords as BackupModuleRecordsMap['projects']
      accumulate(loc.projects, inc.projects, (p) => `Proyecto: ${p.name}`)
      accumulate(
        agendaStorage.loadTasks(),
        inc.associatedTasks,
        (t) => `Tarea de proyecto: ${t.title}`,
      )
      break
    }
    case 'habits': {
      const loc = localRecords as BackupModuleRecordsMap['habits']
      const inc = incomingRecords as BackupModuleRecordsMap['habits']
      accumulate(loc.habits, inc.habits, (h) => `Hábito: ${h.name}`)
      const logRes = mergeHabitLogs(loc.logs, inc.logs, strategy)
      incomingCount += inc.logs.length
      newCount += logRes.newCount
      unchangedCount += logRes.unchangedCount
      duplicateCount += logRes.duplicateCount
      break
    }
    case 'notes':
      accumulate(
        (localRecords as BackupModuleRecordsMap['notes']).notes,
        (incomingRecords as BackupModuleRecordsMap['notes']).notes,
        (n) => n.title || 'Nota sin título',
      )
      break
    case 'finance': {
      const loc = localRecords as BackupModuleRecordsMap['finance']
      const inc = incomingRecords as BackupModuleRecordsMap['finance']
      accumulate(loc.accounts, inc.accounts, (a) => `Cuenta: ${a.name}`)
      accumulate(loc.movements, inc.movements, (m) => `Movimiento: ${m.description}`)
      accumulate(loc.titheObligations, inc.titheObligations, (o) => `Diezmo: ${o.description}`)
      const outRes = mergeOutbox(loc.outbox, inc.outbox, strategy)
      incomingCount += inc.outbox.length
      newCount += outRes.newCount
      unchangedCount += outRes.unchangedCount
      duplicateCount += outRes.duplicateCount
      break
    }
    case 'notifications_prefs': {
      const loc = localRecords as BackupModuleRecordsMap['notifications_prefs']
      const inc = incomingRecords as BackupModuleRecordsMap['notifications_prefs']
      incomingCount += 1 + inc.reminderQueue.length
      if (
        loc.notificationPrefs.defaultEventLeadMinutes ===
          inc.notificationPrefs.defaultEventLeadMinutes &&
        loc.notificationPrefs.defaultTaskLeadMinutes ===
          inc.notificationPrefs.defaultTaskLeadMinutes
      ) {
        unchangedCount += 1
      } else {
        updatedFromImportCount += 1
      }
      const remRes = mergeReminders(loc.reminderQueue, inc.reminderQueue, strategy)
      newCount += remRes.newCount
      unchangedCount += remRes.unchangedCount
      duplicateCount += remRes.duplicateCount
      updatedFromImportCount += remRes.updatedFromImportCount
      keptLocalConflictCount += remRes.keptLocalConflictCount
      break
    }
    case 'settings': {
      const loc = localRecords as BackupModuleRecordsMap['settings']
      const inc = incomingRecords as BackupModuleRecordsMap['settings']
      incomingCount += 2
      if (loc.theme === inc.theme) unchangedCount += 1
      else updatedFromImportCount += 1
      if (loc.calendarZoom === inc.calendarZoom) unchangedCount += 1
      else updatedFromImportCount += 1
      break
    }
  }

  return {
    module: moduleId,
    label,
    incomingCount,
    newCount,
    unchangedCount,
    duplicateCount,
    updatedFromImportCount,
    keptLocalConflictCount,
    conflicts,
  }
}

function mergeHabitLogs(
  local: HabitLogItem[],
  incoming: HabitLogItem[],
  strategy: BackupImportStrategy,
): { merged: HabitLogItem[]; newCount: number; unchangedCount: number; duplicateCount: number } {
  if (strategy === 'replace') {
    const seenDays = new Set<string>()
    const deduped: HabitLogItem[] = []
    let duplicateCount = 0
    for (const log of incoming) {
      const dayKey = `${log.habitId}::${log.date}`
      if (seenDays.has(dayKey)) {
        duplicateCount += 1
        continue
      }
      seenDays.add(dayKey)
      deduped.push(log)
    }
    return {
      merged: deduped,
      newCount: deduped.length,
      unchangedCount: 0,
      duplicateCount,
    }
  }

  const byDay = new Map<string, HabitLogItem>()
  const byId = new Set<string>()
  for (const log of local) {
    byDay.set(`${log.habitId}::${log.date}`, log)
    byId.add(log.id)
  }

  let newCount = 0
  let unchangedCount = 0
  let duplicateCount = 0
  const merged = [...local]

  for (const log of incoming) {
    const dayKey = `${log.habitId}::${log.date}`
    if (byId.has(log.id) || byDay.has(dayKey)) {
      unchangedCount += 1
      duplicateCount += 1
      continue
    }
    byDay.set(dayKey, log)
    byId.add(log.id)
    merged.push(log)
    newCount += 1
  }

  return { merged, newCount, unchangedCount, duplicateCount }
}

function mergeOutbox(
  local: FinanceOutboxItem[],
  incoming: FinanceOutboxItem[],
  strategy: BackupImportStrategy,
): { merged: FinanceOutboxItem[]; newCount: number; unchangedCount: number; duplicateCount: number } {
  // Deduplicar primero dentro del archivo importado conservando la operación más reciente por idempotencyKey
  const incomingDedup = new Map<string, FinanceOutboxItem>()
  let duplicateCount = 0
  for (const item of incoming) {
    const prev = incomingDedup.get(item.idempotencyKey)
    if (!prev) {
      incomingDedup.set(item.idempotencyKey, item)
    } else {
      duplicateCount += 1
      if (toTs(item.updatedAt) > toTs(prev.updatedAt)) {
        incomingDedup.set(item.idempotencyKey, item)
      }
    }
  }

  const map = new Map<string, FinanceOutboxItem>()
  if (strategy === 'merge') {
    for (const item of local) map.set(item.idempotencyKey, item)
  }
  let newCount = 0
  let unchangedCount = 0
  for (const item of incomingDedup.values()) {
    const prev = map.get(item.idempotencyKey)
    if (!prev) {
      map.set(item.idempotencyKey, item)
      newCount += 1
    } else if (stableJson(prev) === stableJson(item)) {
      unchangedCount += 1
      duplicateCount += 1
    } else if (toTs(item.updatedAt) > toTs(prev.updatedAt)) {
      map.set(item.idempotencyKey, item)
    } else {
      unchangedCount += 1
      duplicateCount += 1
    }
  }
  return { merged: Array.from(map.values()), newCount, unchangedCount, duplicateCount }
}

function mergeKeyedSyncQueue<T extends { updatedAt: string }>(
  local: T[],
  incoming: T[],
  strategy: BackupImportStrategy,
  getKey: (item: T) => string,
): {
  merged: T[]
  newCount: number
  unchangedCount: number
  duplicateCount: number
  updatedFromImportCount: number
  keptLocalConflictCount: number
} {
  const localMap = new Map<string, T>()
  for (const item of local) {
    localMap.set(getKey(item), item)
  }

  const incomingDedup = new Map<string, T>()
  let duplicateCount = 0
  for (const item of incoming) {
    const k = getKey(item)
    const prev = incomingDedup.get(k)
    if (!prev) {
      incomingDedup.set(k, item)
    } else {
      duplicateCount += 1
      if (toTs(item.updatedAt) > toTs(prev.updatedAt)) {
        incomingDedup.set(k, item)
      }
    }
  }

  let newCount = 0
  let unchangedCount = 0
  let updatedFromImportCount = 0
  let keptLocalConflictCount = 0

  if (strategy === 'replace') {
    for (const [k, item] of incomingDedup.entries()) {
      const prev = localMap.get(k)
      if (!prev) {
        newCount += 1
      } else if (stableJson(prev) === stableJson(item)) {
        unchangedCount += 1
      } else {
        updatedFromImportCount += 1
      }
    }
    return {
      merged: Array.from(incomingDedup.values()),
      newCount,
      unchangedCount,
      duplicateCount,
      updatedFromImportCount,
      keptLocalConflictCount,
    }
  }

  const mergedMap = new Map<string, T>(localMap)
  for (const [k, item] of incomingDedup.entries()) {
    const prev = mergedMap.get(k)
    if (!prev) {
      mergedMap.set(k, item)
      newCount += 1
      continue
    }
    if (stableJson(prev) === stableJson(item)) {
      unchangedCount += 1
      duplicateCount += 1
      continue
    }
    if (toTs(item.updatedAt) > toTs(prev.updatedAt)) {
      mergedMap.set(k, item)
      updatedFromImportCount += 1
    } else {
      keptLocalConflictCount += 1
    }
  }

  return {
    merged: Array.from(mergedMap.values()),
    newCount,
    unchangedCount,
    duplicateCount,
    updatedFromImportCount,
    keptLocalConflictCount,
  }
}

function mergeTaskSyncQueue(
  local: TaskSyncQueueItem[],
  incoming: TaskSyncQueueItem[],
  strategy: BackupImportStrategy,
) {
  return mergeKeyedSyncQueue(local, incoming, strategy, (item) => item.taskId)
}

function mergeEntitySyncQueue(
  local: EntitySyncQueueItem[],
  incoming: EntitySyncQueueItem[],
  strategy: BackupImportStrategy,
) {
  return mergeKeyedSyncQueue(local, incoming, strategy, (item) => `${item.entity}::${item.id}`)
}

function validateFullSyncState(
  rawSyncState: unknown,
  errors: string[],
): FullBackupSyncState | undefined {
  if (rawSyncState === undefined) return undefined
  if (!isRecord(rawSyncState)) {
    errors.push('Colas de sincronización: el bloque "syncState" debe ser un objeto válido.')
    return undefined
  }

  const rawTaskQueue = rawSyncState.taskSyncQueue ?? []
  const rawEntityQueue = rawSyncState.entitySyncQueue ?? []
  if (!Array.isArray(rawTaskQueue)) {
    errors.push('Colas de sincronización: "taskSyncQueue" debe ser un arreglo.')
    return undefined
  }
  if (!Array.isArray(rawEntityQueue)) {
    errors.push('Colas de sincronización: "entitySyncQueue" debe ser un arreglo.')
    return undefined
  }

  const badTaskIdx = rawTaskQueue.findIndex((item) => !isValidTaskSyncQueueRecord(item))
  if (badTaskIdx >= 0) {
    errors.push(`Cola de sincronización de tareas: operación #${badTaskIdx + 1} tiene una estructura inválida.`)
    return undefined
  }

  const badEntityIdx = rawEntityQueue.findIndex((item) => !isValidEntitySyncQueueRecord(item))
  if (badEntityIdx >= 0) {
    errors.push(`Cola de sincronización de agenda: operación #${badEntityIdx + 1} tiene una estructura inválida.`)
    return undefined
  }

  let preSyncBackup: string | null = null
  if (rawSyncState.preSyncBackup !== undefined && rawSyncState.preSyncBackup !== null) {
    if (!isValidPreSyncBackupString(rawSyncState.preSyncBackup)) {
      errors.push('Respaldo previo de sincronización ("preSyncBackup"): debe ser un JSON válido o null.')
      return undefined
    }
    preSyncBackup = rawSyncState.preSyncBackup
  }

  let seededFlags: FullBackupSeededFlags | undefined
  if (rawSyncState.seededFlags !== undefined) {
    if (!isRecord(rawSyncState.seededFlags)) {
      errors.push('Estado de inicialización ("seededFlags"): debe ser un objeto válido.')
      return undefined
    }
    const keys: Array<keyof FullBackupSeededFlags> = [
      'calendarsSeeded',
      'projectsSeeded',
      'projectTasksSeeded',
      'financeAccountsSeeded',
    ]
    const parsedFlags: FullBackupSeededFlags = {}
    for (const k of keys) {
      const val = rawSyncState.seededFlags[k]
      if (val !== undefined && typeof val !== 'boolean') {
        errors.push(`Estado de inicialización: "${k}" debe ser booleano.`)
        return undefined
      }
      if (typeof val === 'boolean') {
        parsedFlags[k] = val
      }
    }
    seededFlags = parsedFlags
  }

  return {
    taskSyncQueue: rawTaskQueue,
    entitySyncQueue: rawEntityQueue,
    preSyncBackup,
    seededFlags,
  }
}

function computeSyncStateSummary(
  incoming: FullBackupSyncState,
  strategy: BackupImportStrategy,
): BackupSyncStateSummary {
  const taskRes = mergeTaskSyncQueue(agendaStorage.loadTaskSyncQueue(), incoming.taskSyncQueue, strategy)
  const entityRes = mergeEntitySyncQueue(
    agendaStorage.loadEntitySyncQueue(),
    incoming.entitySyncQueue,
    strategy,
  )
  const localPreSync = agendaStorage.loadPreSyncBackup()
  const hasPreSyncBackup = Boolean(incoming.preSyncBackup)
  const willRestorePreSyncBackup =
    hasPreSyncBackup && (strategy === 'replace' || localPreSync === null)

  return {
    taskQueueIncoming: incoming.taskSyncQueue.length,
    entityQueueIncoming: incoming.entitySyncQueue.length,
    incomingOperations: incoming.taskSyncQueue.length + incoming.entitySyncQueue.length,
    newOperations: taskRes.newCount + entityRes.newCount,
    unchangedOperations: taskRes.unchangedCount + entityRes.unchangedCount,
    duplicateOperations: taskRes.duplicateCount + entityRes.duplicateCount,
    updatedOperations: taskRes.updatedFromImportCount + entityRes.updatedFromImportCount,
    keptLocalOperations: taskRes.keptLocalConflictCount + entityRes.keptLocalConflictCount,
    hasPreSyncBackup,
    willRestorePreSyncBackup,
  }
}

function mergeReminders(
  local: QueuedReminderOperation[],
  incoming: QueuedReminderOperation[],
  strategy: BackupImportStrategy,
): {
  merged: QueuedReminderOperation[]
  newCount: number
  unchangedCount: number
  duplicateCount: number
  updatedFromImportCount: number
  keptLocalConflictCount: number
} {
  const map = new Map<string, QueuedReminderOperation>()
  if (strategy === 'merge') {
    for (const r of local) map.set(r.idempotencyKey, r)
  }
  let newCount = 0
  let unchangedCount = 0
  let duplicateCount = 0
  let updatedFromImportCount = 0
  let keptLocalConflictCount = 0

  for (const item of incoming) {
    const prev = map.get(item.idempotencyKey)
    if (!prev) {
      map.set(item.idempotencyKey, item)
      newCount += 1
      continue
    }
    if (stableJson(prev) === stableJson(item)) {
      unchangedCount += 1
      duplicateCount += 1
      continue
    }
    if (toTs(item.updatedAt) > toTs(prev.updatedAt)) {
      map.set(item.idempotencyKey, item)
      updatedFromImportCount += 1
    } else {
      keptLocalConflictCount += 1
    }
  }

  return {
    merged: Array.from(map.values()),
    newCount,
    unchangedCount,
    duplicateCount,
    updatedFromImportCount,
    keptLocalConflictCount,
  }
}

export function parseAndPreviewBackup(
  rawJson: string,
  expectedTarget: BackupModuleId | 'full',
  strategy: BackupImportStrategy = 'merge',
): BackupPreviewResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    return { ok: false, error: 'El archivo seleccionado no contiene un JSON válido.' }
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Formato inválido: la raíz del archivo debe ser un objeto JSON.' }
  }

  // Verificar compatibilidad de versión y aplicación
  const appName = parsed.application ?? parsed.app
  if (appName !== BACKUP_APPLICATION && appName !== 'Agenda AGENTX') {
    return {
      ok: false,
      error: 'Este archivo no corresponde a una copia de seguridad de AGENTX Agenda.',
    }
  }

  const schemaVersion = parsed.schemaVersion
  if (schemaVersion !== 2 && schemaVersion !== 1) {
    return {
      ok: false,
      error: `Versión de respaldo no compatible (schemaVersion: ${String(schemaVersion)}). Se requiere versión 1 o 2.`,
    }
  }

  const exportedAt =
    typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString()
  const errors: string[] = []
  const warnings: string[] = []
  const normalizedModules: Partial<BackupModuleRecordsMap> = {}

  // Compatibilidad con respaldo legado de Finanzas v2 (exportado desde FinancePage)
  if (parsed.app === 'Agenda AGENTX' && parsed.module === 'finance' && isRecord(parsed.data)) {
    if (expectedTarget !== 'finance' && expectedTarget !== 'full') {
      return {
        ok: false,
        error: `Este archivo es del módulo Finanzas y no coincide con "${getModuleLabel(expectedTarget)}".`,
      }
    }
    const validated = validateModuleRecords('finance', parsed.data, errors, warnings)
    if (!validated || errors.length > 0) {
      return { ok: false, error: errors[0] ?? 'Respaldo financiero inválido.', details: errors }
    }
    normalizedModules.finance = validated as BackupModuleRecordsMap['finance']
    const summary = computeModuleSummary('finance', normalizedModules.finance, strategy)
    return {
      ok: true,
      preview: buildPreviewObject({
        kind: 'module_backup',
        targetModule: 'finance',
        sourceSchemaVersion: Number(schemaVersion),
        exportedAt,
        strategy,
        moduleSummaries: [summary],
        warnings,
        normalizedModules,
      }),
    }
  }

  // Compatibilidad con respaldo completo legado schemaVersion: 1 (backup.ts anterior)
  if (schemaVersion === 1 && parsed.app === 'Agenda AGENTX' && isRecord(parsed.data)) {
    if (expectedTarget !== 'full') {
      return {
        ok: false,
        error: 'Este archivo es un respaldo completo versión 1. Impórtalo desde "Importar respaldo completo".',
      }
    }
    const d = parsed.data
    const mapV1: Array<[BackupModuleId, unknown]> = [
      ['inbox', { items: d.inbox }],
      ['tasks', { tasks: d.tasks }],
      ['calendar', { calendars: d.calendars, events: d.events }],
      [
        'notifications_prefs',
        {
          notificationPrefs: d.notificationPrefs ?? DEFAULT_NOTIFICATION_PREFS,
          reminderQueue: d.reminderQueue ?? [],
        },
      ],
      [
        'settings',
        {
          theme: d.theme === 'dark' ? 'dark' : 'light',
          calendarZoom: agendaStorage.loadCalendarZoom(64),
        },
      ],
    ]
    for (const [modId, raw] of mapV1) {
      const val = validateModuleRecords(modId, raw, errors, warnings)
      if (val) {
        ;(normalizedModules as Record<string, unknown>)[modId] = val
      }
    }
    if (errors.length > 0) {
      return {
        ok: false,
        error: 'El respaldo versión 1 contiene errores de validación.',
        details: errors,
      }
    }
    warnings.push('Respaldo clásico (versión 1): solo incluye Inbox, Tareas, Calendario, Notificaciones y Tema.')
    const summaries = (Object.keys(normalizedModules) as BackupModuleId[]).map((m) =>
      computeModuleSummary(m, normalizedModules[m]!, strategy),
    )
    return {
      ok: true,
      preview: buildPreviewObject({
        kind: 'full_backup',
        targetModule: 'full',
        sourceSchemaVersion: 1,
        exportedAt,
        strategy,
        moduleSummaries: summaries,
        warnings,
        normalizedModules,
      }),
    }
  }

  // Formato v2 estándar: module_backup
  if (parsed.kind === 'module_backup') {
    if (!isBackupModuleId(parsed.module)) {
      return { ok: false, error: `Módulo no reconocido en el archivo: "${String(parsed.module)}".` }
    }
    if (expectedTarget !== 'full' && expectedTarget !== parsed.module) {
      return {
        ok: false,
        error: `El archivo pertenece al módulo "${getModuleLabel(parsed.module)}", no a "${getModuleLabel(expectedTarget)}".`,
      }
    }
    const validated = validateModuleRecords(parsed.module, parsed.records, errors, warnings)
    if (!validated || errors.length > 0) {
      return {
        ok: false,
        error: errors[0] ?? 'Error de validación en los registros del módulo.',
        details: errors,
      }
    }
    ;(normalizedModules as Record<string, unknown>)[parsed.module] = validated
    const summary = computeModuleSummary(parsed.module, validated, strategy)
    return {
      ok: true,
      preview: buildPreviewObject({
        kind: 'module_backup',
        targetModule: parsed.module,
        sourceSchemaVersion: 2,
        exportedAt,
        strategy,
        moduleSummaries: [summary],
        warnings,
        normalizedModules,
      }),
    }
  }

  // Formato v2 estándar: full_backup con manifiesto
  if (parsed.kind === 'full_backup') {
    if (expectedTarget !== 'full') {
      return {
        ok: false,
        error: 'Este archivo es un respaldo completo. Usa el botón "Importar respaldo completo".',
      }
    }
    if (!isRecord(parsed.manifest) || !Array.isArray(parsed.manifest.modules) || !isRecord(parsed.modules)) {
      return { ok: false, error: 'El respaldo completo no contiene un manifiesto o sección de módulos válidos.' }
    }

    const declaredModules: BackupModuleId[] = []
    for (const entry of parsed.manifest.modules) {
      if (!isRecord(entry) || !isBackupModuleId(entry.module)) {
        errors.push(`Manifiesto contiene un módulo no compatible: "${String((entry as Record<string, unknown>)?.module)}".`)
        continue
      }
      if (entry.schemaVersion !== BACKUP_SCHEMA_VERSION) {
        errors.push(
          `El módulo "${getModuleLabel(entry.module)}" declara una versión no compatible (${String(entry.schemaVersion)}).`,
        )
        continue
      }
      declaredModules.push(entry.module)
    }

    if (declaredModules.length === 0) {
      errors.push('El manifiesto no declara ningún módulo válido para importar.')
    }

    for (const modId of declaredModules) {
      const val = validateModuleRecords(modId, parsed.modules[modId], errors, warnings)
      if (val) {
        ;(normalizedModules as Record<string, unknown>)[modId] = val
      }
    }

    // Validación cruzada entre Proyectos y Tareas en respaldo completo
    if (normalizedModules.projects && normalizedModules.tasks) {
      const projIds = new Set([
        ...normalizedModules.projects.projects.map((p) => p.id),
        ...(strategy === 'merge' ? projectsRepository.listAll().map((p) => p.id) : []),
      ])
      for (const t of normalizedModules.tasks.tasks) {
        if (t.projectId && !projIds.has(t.projectId)) {
          warnings.push(
            `La tarea "${t.title}" apunta al proyecto "${t.projectId}" que no está listado en el respaldo.`,
          )
        }
      }
    }

    // Validar colas de sincronización y respaldo previo de sincronización (opcional para retrocompatibilidad v2)
    const normalizedSyncState = validateFullSyncState(parsed.syncState, errors)

    if (errors.length > 0) {
      return {
        ok: false,
        error: `Validación fallida (${errors.length} ${errors.length === 1 ? 'error' : 'errores'}). No se aplicó ningún cambio.`,
        details: errors,
      }
    }

    const summaries = declaredModules.map((modId) =>
      computeModuleSummary(modId, normalizedModules[modId]!, strategy),
    )
    const syncStateSummary = normalizedSyncState
      ? computeSyncStateSummary(normalizedSyncState, strategy)
      : undefined

    return {
      ok: true,
      preview: buildPreviewObject({
        kind: 'full_backup',
        targetModule: 'full',
        sourceSchemaVersion: 2,
        exportedAt,
        strategy,
        moduleSummaries: summaries,
        warnings,
        normalizedModules,
        normalizedSyncState,
        syncStateSummary,
      }),
    }
  }

  return {
    ok: false,
    error: 'Tipo de respaldo no reconocido. Exporta un archivo JSON válido desde AGENTX Agenda.',
  }
}

function buildPreviewObject(params: {
  kind: 'module_backup' | 'full_backup'
  targetModule: BackupModuleId | 'full'
  sourceSchemaVersion: number
  exportedAt: string
  strategy: BackupImportStrategy
  moduleSummaries: ModuleImportSummary[]
  warnings: string[]
  normalizedModules: Partial<BackupModuleRecordsMap>
  normalizedSyncState?: FullBackupSyncState
  syncStateSummary?: BackupSyncStateSummary
}): BackupImportPreview {
  const totals = {
    incoming: 0,
    newRecords: 0,
    unchanged: 0,
    duplicates: 0,
    updatedFromImport: 0,
    keptLocalConflicts: 0,
    totalConflicts: 0,
  }

  for (const s of params.moduleSummaries) {
    totals.incoming += s.incomingCount
    totals.newRecords += s.newCount
    totals.unchanged += s.unchangedCount
    totals.duplicates += s.duplicateCount
    totals.updatedFromImport += s.updatedFromImportCount
    totals.keptLocalConflicts += s.keptLocalConflictCount
    totals.totalConflicts += s.conflicts.length
  }

  return {
    ...params,
    totals,
  }
}

// ============================================================================
// Aplicación transaccional con respaldo automático previo y rollback ante fallos
// ============================================================================

export interface ApplyBackupImportResult {
  ok: boolean
  preImportBackupSaved: boolean
  appliedModules: BackupModuleId[]
  appliedTheme?: ThemeMode
  rolledBack: boolean
  error?: string
}

export interface ApplyBackupOptions {
  /** Inyección opcional para pruebas de fallo / rollback sin tocar el entorno real */
  storageWriter?: (key: string, value: string) => void
}

export function applyBackupImport(
  preview: BackupImportPreview,
  options: ApplyBackupOptions = {},
): ApplyBackupImportResult {
  const writer =
    options.storageWriter ?? ((key: string, value: string) => window.localStorage.setItem(key, value))
  const { strategy, normalizedModules } = preview
  const targetModules = preview.moduleSummaries.map((s) => s.module)

  // 1. Preparar todas las escrituras en memoria ANTES de tocar localStorage
  const pendingWrites: Array<{ key: string; value: string }> = []
  let appliedTheme: ThemeMode | undefined

  try {
    // Tareas base (puede combinarse si el respaldo trae tanto tasks como projects)
    let workingTasks: TaskItem[] | null = null
    const ensureWorkingTasks = (): TaskItem[] => {
      if (workingTasks === null) workingTasks = agendaStorage.loadTasks()
      return workingTasks
    }

    if (normalizedModules.inbox) {
      const local = agendaStorage.loadInbox()
      const res = mergeVersionedCollection({
        moduleId: 'inbox',
        local,
        incoming: normalizedModules.inbox.items,
        strategy,
        getLabel: (i) => i.content,
      })
      pendingWrites.push({ key: EXISTING_KEYS.inbox, value: JSON.stringify(res.merged) })
    }

    if (normalizedModules.tasks) {
      const res = mergeVersionedCollection({
        moduleId: 'tasks',
        local: ensureWorkingTasks(),
        incoming: normalizedModules.tasks.tasks,
        strategy,
        getLabel: (t) => t.title,
      })
      workingTasks = res.merged
    }

    if (normalizedModules.projects) {
      const localProjects = projectsRepository.listAll()
      const projRes = mergeVersionedCollection({
        moduleId: 'projects',
        local: localProjects,
        incoming: normalizedModules.projects.projects,
        strategy,
        getLabel: (p) => p.name,
      })
      pendingWrites.push({ key: EXISTING_KEYS.projects, value: JSON.stringify(projRes.merged) })
      pendingWrites.push({ key: EXISTING_KEYS.projectsSeeded, value: '1' })
      pendingWrites.push({ key: EXISTING_KEYS.projectTasksSeeded, value: '1' })

      if (normalizedModules.projects.associatedTasks.length > 0 || !normalizedModules.tasks) {
        const currentTasks = ensureWorkingTasks()
        if (strategy === 'replace' && !normalizedModules.tasks) {
          // Al reemplazar solo el módulo Proyectos, conservar tareas personales sin proyecto
          const nonProjectTasks = currentTasks.filter((t) => !t.projectId)
          workingTasks = [...normalizedModules.projects.associatedTasks, ...nonProjectTasks]
        } else {
          const taskMerge = mergeVersionedCollection({
            moduleId: 'projects',
            local: currentTasks,
            incoming: normalizedModules.projects.associatedTasks,
            strategy: 'merge',
            getLabel: (t) => t.title,
          })
          workingTasks = taskMerge.merged
        }
      }
    }

    if (workingTasks !== null) {
      pendingWrites.push({ key: EXISTING_KEYS.tasks, value: JSON.stringify(workingTasks) })
    }

    if (normalizedModules.calendar) {
      const calRes = mergeVersionedCollection({
        moduleId: 'calendar',
        local: agendaStorage.loadCalendars(),
        incoming: normalizedModules.calendar.calendars,
        strategy,
        getLabel: (c) => c.name,
      })
      const evtRes = mergeVersionedCollection({
        moduleId: 'calendar',
        local: agendaStorage.loadEvents(),
        incoming: normalizedModules.calendar.events,
        strategy,
        getLabel: (e) => e.title,
      })
      pendingWrites.push({ key: EXISTING_KEYS.calendars, value: JSON.stringify(calRes.merged) })
      pendingWrites.push({ key: EXISTING_KEYS.calendarsSeeded, value: '1' })
      pendingWrites.push({ key: EXISTING_KEYS.events, value: JSON.stringify(evtRes.merged) })
      if (normalizedModules.calendar.calendarZoom !== undefined) {
        pendingWrites.push({
          key: EXISTING_KEYS.calendarZoom,
          value: String(Math.round(normalizedModules.calendar.calendarZoom)),
        })
      }
    }

    if (normalizedModules.habits) {
      const habRes = mergeVersionedCollection({
        moduleId: 'habits',
        local: habitsRepository.listAllHabits(),
        incoming: normalizedModules.habits.habits,
        strategy,
        getLabel: (h) => h.name,
      })
      const logRes = mergeHabitLogs(
        habitsRepository.listLogs(),
        normalizedModules.habits.logs,
        strategy,
      )
      pendingWrites.push({ key: EXISTING_KEYS.habits, value: JSON.stringify(habRes.merged) })
      pendingWrites.push({ key: EXISTING_KEYS.habitLogs, value: JSON.stringify(logRes.merged) })
    }

    if (normalizedModules.notes) {
      const noteRes = mergeVersionedCollection({
        moduleId: 'notes',
        local: notesRepository.listAll(),
        incoming: normalizedModules.notes.notes,
        strategy,
        getLabel: (n) => n.title,
      })
      pendingWrites.push({ key: EXISTING_KEYS.notes, value: JSON.stringify(noteRes.merged) })
    }

    if (normalizedModules.finance) {
      const accRes = mergeVersionedCollection<FinanceAccount>({
        moduleId: 'finance',
        local: financeAccountsRepository.listAll(),
        incoming: normalizedModules.finance.accounts,
        strategy,
        getLabel: (a) => a.name,
      })
      const movRes = mergeVersionedCollection<FinanceMovementItem>({
        moduleId: 'finance',
        local: financeMovementsRepository.listAll(),
        incoming: normalizedModules.finance.movements,
        strategy,
        getLabel: (m) => m.description,
      })
      // Deduplicación adicional por idempotencyKey en movimientos financieros
      const seenIdem = new Set<string>()
      const cleanMovements = movRes.merged.filter((m) => {
        if (!m.idempotencyKey || m.deletedAt) return true
        if (seenIdem.has(m.idempotencyKey)) return false
        seenIdem.add(m.idempotencyKey)
        return true
      })

      const titheRes = mergeVersionedCollection<TitheObligationItem>({
        moduleId: 'finance',
        local: titheRepository.listAll(),
        incoming: normalizedModules.finance.titheObligations,
        strategy,
        getLabel: (o) => o.description,
      })
      // Unicidad estricta por sourceMovementId en obligaciones de diezmo
      const seenTitheSource = new Set<string>()
      const cleanTithe = titheRes.merged.filter((o) => {
        if (seenTitheSource.has(o.sourceMovementId)) return false
        seenTitheSource.add(o.sourceMovementId)
        return true
      })

      const outRes = mergeOutbox(
        financeSyncQueue.listAll(),
        normalizedModules.finance.outbox,
        strategy,
      )

      pendingWrites.push({
        key: EXISTING_KEYS.financeAccounts,
        value: JSON.stringify(accRes.merged),
      })
      pendingWrites.push({ key: EXISTING_KEYS.financeAccountsSeeded, value: 'true' })
      pendingWrites.push({
        key: EXISTING_KEYS.financeMovements,
        value: JSON.stringify(cleanMovements),
      })
      pendingWrites.push({
        key: EXISTING_KEYS.titheObligations,
        value: JSON.stringify(cleanTithe),
      })
      pendingWrites.push({
        key: EXISTING_KEYS.financeOutbox,
        value: JSON.stringify(outRes.merged),
      })
    }

    if (normalizedModules.notifications_prefs) {
      const currentPrefs = agendaStorage.loadNotificationPrefs()
      const incomingPrefs = normalizedModules.notifications_prefs.notificationPrefs
      const mergedPrefs =
        strategy === 'replace'
          ? incomingPrefs
          : {
              ...incomingPrefs,
              // Preservar el estado push local del dispositivo en fusión
              enabled: currentPrefs.enabled,
            }
      const remRes = mergeReminders(
        agendaStorage.loadReminderQueue(),
        normalizedModules.notifications_prefs.reminderQueue,
        strategy,
      )
      pendingWrites.push({
        key: EXISTING_KEYS.notificationPrefs,
        value: JSON.stringify(mergedPrefs),
      })
      pendingWrites.push({
        key: EXISTING_KEYS.reminderQueue,
        value: JSON.stringify(remRes.merged),
      })
    }

    if (normalizedModules.settings) {
      appliedTheme = normalizedModules.settings.theme
      pendingWrites.push({ key: EXISTING_KEYS.theme, value: normalizedModules.settings.theme })
      pendingWrites.push({
        key: EXISTING_KEYS.calendarZoom,
        value: String(Math.round(normalizedModules.settings.calendarZoom)),
      })
    }

    // Colas de sincronización y estado local de recuperación (respaldo completo)
    if (preview.normalizedSyncState) {
      const syncState = preview.normalizedSyncState
      const taskQueueRes = mergeTaskSyncQueue(
        agendaStorage.loadTaskSyncQueue(),
        syncState.taskSyncQueue,
        strategy,
      )
      const entityQueueRes = mergeEntitySyncQueue(
        agendaStorage.loadEntitySyncQueue(),
        syncState.entitySyncQueue,
        strategy,
      )

      pendingWrites.push({
        key: EXISTING_KEYS.taskSyncQueue,
        value: JSON.stringify(taskQueueRes.merged),
      })
      pendingWrites.push({
        key: EXISTING_KEYS.entitySyncQueue,
        value: JSON.stringify(entityQueueRes.merged),
      })

      if (syncState.preSyncBackup) {
        const currentPreSync = agendaStorage.loadPreSyncBackup()
        if (strategy === 'replace' || currentPreSync === null) {
          pendingWrites.push({
            key: EXISTING_KEYS.preSyncBackup,
            value: syncState.preSyncBackup,
          })
        }
      }

      if (syncState.seededFlags) {
        if (syncState.seededFlags.calendarsSeeded) {
          pendingWrites.push({ key: EXISTING_KEYS.calendarsSeeded, value: '1' })
        }
        if (syncState.seededFlags.projectsSeeded) {
          pendingWrites.push({ key: EXISTING_KEYS.projectsSeeded, value: '1' })
        }
        if (syncState.seededFlags.projectTasksSeeded) {
          pendingWrites.push({ key: EXISTING_KEYS.projectTasksSeeded, value: '1' })
        }
        if (syncState.seededFlags.financeAccountsSeeded) {
          pendingWrites.push({ key: EXISTING_KEYS.financeAccountsSeeded, value: 'true' })
        }
      }
    }
  } catch (prepErr) {
    return {
      ok: false,
      preImportBackupSaved: false,
      appliedModules: [],
      rolledBack: false,
      error:
        prepErr instanceof Error
          ? prepErr.message
          : 'Error al preparar la importación. No se modificó ningún dato.',
    }
  }

  // 2. Respaldo automático previo OBLIGATORIO del estado actual (antes de modificar cualquier clave)
  // Aplica tanto a fusión como a reemplazo. Si falla, se cancela toda la importación sin tocar datos.
  let preImportBackupSaved = false
  try {
    const autoBackup =
      preview.kind === 'full_backup'
        ? buildFullBackup()
        : buildModuleBackup(preview.targetModule as BackupModuleId)
    const serializedAutoBackup = JSON.stringify(autoBackup)
    writer(PRE_IMPORT_BACKUP_KEY, serializedAutoBackup)
    if (!options.storageWriter) {
      const verified = window.localStorage.getItem(PRE_IMPORT_BACKUP_KEY)
      if (verified !== serializedAutoBackup) {
        throw new Error('No se pudo verificar el respaldo automático previo en el dispositivo.')
      }
    }
    preImportBackupSaved = true
  } catch (backupErr) {
    const isQuota =
      backupErr instanceof Error &&
      /quota|storage|espacio|full/i.test(`${backupErr.name} ${backupErr.message}`)
    return {
      ok: false,
      preImportBackupSaved: false,
      appliedModules: [],
      rolledBack: false,
      error: isQuota
        ? 'No se pudo guardar el respaldo automático de seguridad previo por falta de espacio en el dispositivo (cuota excedida). La importación se canceló y no se modificó ningún dato. Libera espacio o exporta un respaldo manual antes de intentar de nuevo.'
        : 'No se pudo guardar el respaldo automático de seguridad previo en el dispositivo. Por seguridad, la importación se canceló y no se modificó ningún dato.',
    }
  }

  // 3. Capturar instantánea exacta clave por clave para rollback transaccional
  const rollbackSnapshot = new Map<string, string | null>()
  for (const op of pendingWrites) {
    if (!rollbackSnapshot.has(op.key)) {
      rollbackSnapshot.set(op.key, window.localStorage.getItem(op.key))
    }
  }

  // 4. Escritura transaccional con rollback automático si falla cualquier clave
  const writtenKeys: string[] = []
  try {
    for (const op of pendingWrites) {
      writer(op.key, op.value)
      writtenKeys.push(op.key)
    }
  } catch (writeErr) {
    // Restaurar exactamente todas las claves tocadas al estado previo
    for (const key of writtenKeys) {
      const prev = rollbackSnapshot.get(key)
      try {
        if (prev === null || prev === undefined) {
          window.localStorage.removeItem(key)
        } else {
          window.localStorage.setItem(key, prev)
        }
      } catch {
        // Mejor esfuerzo durante rollback
      }
    }

    return {
      ok: false,
      preImportBackupSaved,
      appliedModules: [],
      rolledBack: true,
      error:
        writeErr instanceof Error
          ? `Importación cancelada y revertida por seguridad: ${writeErr.message}`
          : 'Ocurrió un error al escribir en el dispositivo. Se restauró el estado anterior íntegro.',
    }
  }

  // 5. Sincronizar tema visual en el DOM tras confirmar escritura exitosa
  if (appliedTheme) {
    try {
      saveTheme(appliedTheme)
      applyTheme(appliedTheme)
    } catch {
      // No revertir almacenamiento si el entorno no tiene DOM completo
    }
  }

  return {
    ok: true,
    preImportBackupSaved,
    appliedModules: targetModules,
    appliedTheme,
    rolledBack: false,
  }
}

export function loadLastPreImportSafetyBackupRaw(): string | null {
  try {
    return window.localStorage.getItem(PRE_IMPORT_BACKUP_KEY)
  } catch {
    return null
  }
}
