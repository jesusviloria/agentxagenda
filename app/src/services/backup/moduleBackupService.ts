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
import {
  ACTIVE_IMPORT_RECOVERY_ID,
  projectEvidenceStore,
  type ImportRecoveryPhase,
  type ImportRecoverySnapshot,
} from '../repositories/projectEvidenceStore'
import {
  isValidDevSessionRecord,
  isValidHistoryEvent,
  isValidProjectLogEntry,
  PROJECT_HISTORY_STORAGE_KEY,
  PROJECT_LOGS_STORAGE_KEY,
  PROJECT_SESSIONS_STORAGE_KEY,
  projectLogRepository,
} from '../repositories/projectLogRepository'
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
  validateEvidenceBackupBlob,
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
/** Marcador ligero (sin base64) que señala una importación en curso para detección tras cierre inesperado */
export const IMPORT_RECOVERY_MARKER_KEY = 'agenda_agentx_import_recovery_marker_v1'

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
  projectLogs: PROJECT_LOGS_STORAGE_KEY,
  projectSessions: PROJECT_SESSIONS_STORAGE_KEY,
  projectHistory: PROJECT_HISTORY_STORAGE_KEY,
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
      const projectLogs = projectLogRepository.listAllEntries()
      const devSessions = projectLogRepository.listAllSessions()
      const projectHistory = projectLogRepository.listAllHistory()
      return {
        projects,
        associatedTasks,
        projectLogs,
        devSessions,
        projectHistory,
      } as BackupModuleRecordsMap[M]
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
      return (
        r.projects.length +
        r.associatedTasks.length +
        (r.projectLogs?.length ?? 0) +
        (r.devSessions?.length ?? 0) +
        (r.evidenceImages?.length ?? 0)
      )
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
  strategy: BackupImportStrategy = 'merge',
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

      // Campos opcionales de Bitácora Inteligente (100% retrocompatible con respaldos anteriores sin Bitácora)
      let projectLogs: BackupModuleRecordsMap['projects']['projectLogs']
      if (rawRecords.projectLogs !== undefined) {
        if (!Array.isArray(rawRecords.projectLogs)) {
          errors.push('Proyectos: "projectLogs" debe ser un arreglo.')
          return null
        }
        const badLog = rawRecords.projectLogs.findIndex((l) => !isValidProjectLogEntry(l))
        if (badLog >= 0) {
          errors.push(`Proyectos (Bitácora): registro #${badLog + 1} inválido.`)
          return null
        }
        projectLogs = rawRecords.projectLogs
      }

      let devSessions: BackupModuleRecordsMap['projects']['devSessions']
      if (rawRecords.devSessions !== undefined) {
        if (!Array.isArray(rawRecords.devSessions)) {
          errors.push('Proyectos: "devSessions" debe ser un arreglo.')
          return null
        }
        const badSess = rawRecords.devSessions.findIndex((s) => !isValidDevSessionRecord(s))
        if (badSess >= 0) {
          errors.push(`Proyectos (Sesiones): registro #${badSess + 1} inválido.`)
          return null
        }
        devSessions = rawRecords.devSessions
      }

      let projectHistory: BackupModuleRecordsMap['projects']['projectHistory']
      if (rawRecords.projectHistory !== undefined) {
        if (!Array.isArray(rawRecords.projectHistory)) {
          errors.push('Proyectos: "projectHistory" debe ser un arreglo.')
          return null
        }
        const badHist = rawRecords.projectHistory.findIndex((h) => !isValidHistoryEvent(h))
        if (badHist >= 0) {
          errors.push(`Proyectos (Historial): evento #${badHist + 1} inválido.`)
          return null
        }
        projectHistory = rawRecords.projectHistory
      }

      let evidenceImages: BackupModuleRecordsMap['projects']['evidenceImages']
      if (rawRecords.evidenceImages !== undefined) {
        if (!Array.isArray(rawRecords.evidenceImages)) {
          errors.push('Proyectos: "evidenceImages" debe ser un arreglo.')
          return null
        }

        const validEntryIds = new Set<string>([
          ...(projectLogs ?? []).map((l) => l.id),
          ...(strategy === 'merge' ? projectLogRepository.listAllEntries().map((l) => l.id) : []),
        ])

        for (let i = 0; i < rawRecords.evidenceImages.length; i += 1) {
          const img = rawRecords.evidenceImages[i]
          const check = validateEvidenceBackupBlob(img)
          if (!check.ok) {
            errors.push(`Proyectos (Evidencias): imagen #${i + 1} inválida — ${check.reason}`)
            return null
          }
          const typedImg = img as NonNullable<BackupModuleRecordsMap['projects']['evidenceImages']>[number]
          if (!validEntryIds.has(typedImg.entryId)) {
            errors.push(
              `Proyectos (Evidencias): la imagen "${typedImg.fileName}" (${typedImg.id}) referencia un registro de Bitácora inexistente (${typedImg.entryId}).`,
            )
            return null
          }
        }
        evidenceImages = rawRecords.evidenceImages
      }

      return {
        projects: rawRecords.projects,
        associatedTasks: associatedTasksRaw,
        ...(projectLogs !== undefined ? { projectLogs } : {}),
        ...(devSessions !== undefined ? { devSessions } : {}),
        ...(projectHistory !== undefined ? { projectHistory } : {}),
        ...(evidenceImages !== undefined ? { evidenceImages } : {}),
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
      // Validar integridad relacional de cuentas, movimientos y obligaciones de diezmo.
      // En estrategia 'replace' validar EXCLUSIVAMENTE contra los registros entrantes que quedarán;
      // en estrategia 'merge' incluir los registros locales que efectivamente permanecerán.
      const accIds = new Set<string>(rawRecords.accounts.map((a) => a.id))
      const movIds = new Set<string>(rawRecords.movements.map((m) => m.id))
      const titheIds = new Set<string>(rawRecords.titheObligations.map((o) => o.id))
      if (strategy === 'merge') {
        for (const a of financeAccountsRepository.listAll()) accIds.add(a.id)
        for (const m of financeMovementsRepository.listAll()) movIds.add(m.id)
        for (const o of titheRepository.listAll()) titheIds.add(o.id)
      }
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
        if (m.titheObligationId && !titheIds.has(m.titheObligationId)) {
          errors.push(
            `Finanzas: el movimiento "${m.description}" referencia una obligación de diezmo inexistente (${m.titheObligationId}).`,
          )
          return null
        }
        if (m.titheAllocations !== undefined) {
          if (m.type !== 'tithe_settlement') {
            if (m.titheAllocations.length > 0) {
              errors.push(
                `Finanzas: el movimiento "${m.description}" no es una liquidación de diezmo y no puede contener titheAllocations.`,
              )
              return null
            }
          } else {
            if (m.titheAllocations.length === 0) {
              errors.push(
                `Finanzas: la liquidación de diezmo "${m.description}" contiene un arreglo titheAllocations vacío.`,
              )
              return null
            }
            const seenAllocOblIds = new Set<string>()
            let allocSum = 0
            for (const alloc of m.titheAllocations) {
              const cleanOblId = alloc.obligationId.trim()
              if (!titheIds.has(cleanOblId)) {
                errors.push(
                  `Finanzas: la liquidación "${m.description}" asigna diezmo a una obligación inexistente (${cleanOblId}).`,
                )
                return null
              }
              if (seenAllocOblIds.has(cleanOblId)) {
                errors.push(
                  `Finanzas: la liquidación "${m.description}" tiene asignaciones duplicadas para la obligación (${cleanOblId}).`,
                )
                return null
              }
              const cleanAmt = Math.round(alloc.amount)
              if (!Number.isFinite(alloc.amount) || cleanAmt <= 0 || cleanAmt !== alloc.amount) {
                errors.push(
                  `Finanzas: la liquidación "${m.description}" contiene una asignación con importe inválido (${String(alloc.amount)}).`,
                )
                return null
              }
              if (
                m.titheObligationId &&
                (alloc.mode !== 'directed' || cleanOblId !== m.titheObligationId)
              ) {
                errors.push(
                  `Finanzas: la liquidación dirigida "${m.description}" tiene asignaciones inconsistentes con su obligación destino (${m.titheObligationId}).`,
                )
                return null
              }
              seenAllocOblIds.add(cleanOblId)
              allocSum += cleanAmt
            }
            if (allocSum !== Math.round(m.amount)) {
              errors.push(
                `Finanzas: la suma de asignaciones de diezmo (${allocSum}) en "${m.description}" no coincide con el importe del movimiento (${Math.round(m.amount)}).`,
              )
              return null
            }
          }
        }
      }
      for (const obl of rawRecords.titheObligations) {
        const isOpening = obl.origin === 'opening_balance'
        if (isOpening) {
          if (obl.sourceMovementId !== null) {
            errors.push(
              `Finanzas: la obligación inicial de diezmo "${obl.description}" no debe vincularse a un movimiento de ingreso.`,
            )
            return null
          }
        } else if (!obl.sourceMovementId || !movIds.has(obl.sourceMovementId)) {
          errors.push(
            `Finanzas: la obligación de diezmo "${obl.description}" no tiene su movimiento de ingreso origen (${String(obl.sourceMovementId)}).`,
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
  existingEvidenceIds?: Set<string>,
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
      if (inc.projectLogs) {
        accumulate(loc.projectLogs ?? [], inc.projectLogs, (l) => `Bitácora: ${l.title}`)
      }
      if (inc.devSessions) {
        accumulate(loc.devSessions ?? [], inc.devSessions, (s) => `Sesión IA: ${s.title}`)
      }
      if (inc.projectHistory) {
        accumulate(loc.projectHistory ?? [], inc.projectHistory, (h) => `Historial: ${h.summary}`)
      }
      if (inc.evidenceImages && inc.evidenceImages.length > 0) {
        incomingCount += inc.evidenceImages.length
        // Deduplicar por ID estable contra IndexedDB (si se suministró) o contra adjuntos locales en Bitácora
        const knownEvidenceIds =
          existingEvidenceIds ??
          new Set((loc.projectLogs ?? []).flatMap((l) => l.attachments.map((a) => a.id)))
        const seenIncoming = new Set<string>()
        for (const img of inc.evidenceImages) {
          if (seenIncoming.has(img.id)) {
            duplicateCount += 1
            unchangedCount += 1
            continue
          }
          seenIncoming.add(img.id)
          if (knownEvidenceIds.has(img.id)) {
            duplicateCount += 1
            unchangedCount += 1
          } else {
            newCount += 1
          }
        }
      }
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

export interface ParseBackupPreviewOptions {
  existingEvidenceIds?: Set<string>
}

export function parseAndPreviewBackup(
  rawJson: string,
  expectedTarget: BackupModuleId | 'full',
  strategy: BackupImportStrategy = 'merge',
  options?: ParseBackupPreviewOptions,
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
    const validated = validateModuleRecords('finance', parsed.data, errors, warnings, strategy)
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
    const validated = validateModuleRecords(parsed.module, parsed.records, errors, warnings, strategy)
    if (!validated || errors.length > 0) {
      return {
        ok: false,
        error: errors[0] ?? 'Error de validación en los registros del módulo.',
        details: errors,
      }
    }
    ;(normalizedModules as Record<string, unknown>)[parsed.module] = validated
    const summary = computeModuleSummary(
      parsed.module,
      validated,
      strategy,
      options?.existingEvidenceIds,
    )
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
      const val = validateModuleRecords(modId, parsed.modules[modId], errors, warnings, strategy)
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
      computeModuleSummary(modId, normalizedModules[modId]!, strategy, options?.existingEvidenceIds),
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
  /** true cuando una operación interrumpida o un rollback fallido requiere recuperación antes de continuar */
  recoveryRequired?: boolean
  /** true cuando la importación quedó confirmada (committed) pero la limpieza del respaldo temporal quedó pendiente para el próximo arranque */
  cleanupPending?: boolean
  error?: string
}

export interface ApplyBackupOptions {
  /** Inyección opcional para pruebas de fallo / rollback sin tocar el entorno real */
  storageWriter?: (key: string, value: string) => void
  /** Inyección opcional para pruebas de fallo durante rollback de localStorage */
  rollbackStorageWriter?: (key: string, value: string | null) => void
  /** Inyección opcional para pruebas de fallo al eliminar el marcador de recuperación */
  markerRemover?: (key: string) => void
  /** Gancho opcional para inspección o simulación de cierre inesperado por fase en pruebas */
  onRecoveryPhase?: (phase: ImportRecoveryPhase) => Promise<void> | void
  /** Gancho opcional para pruebas de cierre o fallo justo antes de cada paso de limpieza tras committed */
  onBeforeCleanupStep?: (step: 'delete_snapshot' | 'delete_marker') => Promise<void> | void
}

export interface ImportRecoveryMarker {
  operationId: string
  startedAt: string
  updatedAt: string
  phase: ImportRecoveryPhase
  kind: 'module_backup' | 'full_backup'
  targetModule: string
  strategy: 'merge' | 'replace'
}

export interface PendingImportRecoveryStatus {
  pending: boolean
  snapshot: ImportRecoverySnapshot | null
  markerPresent: boolean
  marker: ImportRecoveryMarker | null
  /** Mensaje de error si falló la lectura de IndexedDB (nunca se interpreta como snapshot === null) */
  idbReadError: string | null
  /** true cuando la operación alcanzó phase === 'committed' y solo resta completar limpieza */
  committedCleanupPending: boolean
  /** true cuando existe marcador no confirmado, IDB es legible y falta el snapshot */
  missingSnapshotForUncommittedMarker: boolean
}

export interface RecoverPendingImportResult {
  ok: boolean
  recovered: boolean
  /** true cuando solo se completó la limpieza pendiente de una operación ya confirmada (committed) */
  committedCleanupCompleted?: boolean
  recoveryRequired: boolean
  restoredLocalKeys: number
  restoredEvidenceCount: number
  error?: string
}

interface PreparedBackupWrites {
  pendingWrites: Array<{ key: string; value: string }>
  appliedTheme?: ThemeMode
}

function preparePendingWrites(preview: BackupImportPreview): PreparedBackupWrites {
  const { strategy, normalizedModules } = preview
  const pendingWrites: Array<{ key: string; value: string }> = []
  let appliedTheme: ThemeMode | undefined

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

    // Bitácora, sesiones IA e historial (solo se escriben cuando vienen en el respaldo, manteniendo retrocompatibilidad)
    if (normalizedModules.projects.projectLogs !== undefined) {
      const logRes = mergeVersionedCollection({
        moduleId: 'projects',
        local: projectLogRepository.listAllEntries(),
        incoming: normalizedModules.projects.projectLogs,
        strategy,
        getLabel: (l) => l.title,
      })
      pendingWrites.push({
        key: EXISTING_KEYS.projectLogs,
        value: JSON.stringify(logRes.merged),
      })
    }

    if (normalizedModules.projects.devSessions !== undefined) {
      const sessRes = mergeVersionedCollection({
        moduleId: 'projects',
        local: projectLogRepository.listAllSessions(),
        incoming: normalizedModules.projects.devSessions,
        strategy,
        getLabel: (s) => s.title,
      })
      pendingWrites.push({
        key: EXISTING_KEYS.projectSessions,
        value: JSON.stringify(sessRes.merged),
      })
    }

    if (normalizedModules.projects.projectHistory !== undefined) {
      const histRes = mergeVersionedCollection({
        moduleId: 'projects',
        local: projectLogRepository.listAllHistory(),
        incoming: normalizedModules.projects.projectHistory,
        strategy,
        getLabel: (h) => h.summary,
      })
      pendingWrites.push({
        key: EXISTING_KEYS.projectHistory,
        value: JSON.stringify(histRes.merged),
      })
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
    // Unicidad estricta: por sourceMovementId en obligaciones de ingresos,
    // y por idempotencyKey (además de id) en obligaciones iniciales anteriores a AGENTX
    const seenTitheSource = new Set<string>()
    const seenTitheIdem = new Set<string>()
    const cleanTithe = titheRes.merged.filter((o) => {
      if (o.sourceMovementId !== null) {
        if (seenTitheSource.has(o.sourceMovementId)) return false
        seenTitheSource.add(o.sourceMovementId)
      }
      if (o.idempotencyKey && !o.deletedAt) {
        if (seenTitheIdem.has(o.idempotencyKey)) return false
        seenTitheIdem.add(o.idempotencyKey)
      }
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

  return { pendingWrites, appliedTheme }
}

export function applyBackupImport(
  preview: BackupImportPreview,
  options: ApplyBackupOptions = {},
): ApplyBackupImportResult {
  const writer =
    options.storageWriter ?? ((key: string, value: string) => window.localStorage.setItem(key, value))
  const targetModules = preview.moduleSummaries.map((s) => s.module)

  // 1. Preparar todas las escrituras en memoria ANTES de tocar localStorage
  let pendingWrites: Array<{ key: string; value: string }> = []
  let appliedTheme: ThemeMode | undefined

  try {
    const prepared = preparePendingWrites(preview)
    pendingWrites = prepared.pendingWrites
    appliedTheme = prepared.appliedTheme
  } catch (prepErr) {
    return {
      ok: false,
      preImportBackupSaved: false,
      appliedModules: [],
      rolledBack: false,
      recoveryRequired: false,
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
      recoveryRequired: false,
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

  // 4. Escritura transaccional con rollback automático verificado si falla cualquier clave
  const writtenKeys: string[] = []
  try {
    for (const op of pendingWrites) {
      writer(op.key, op.value)
      writtenKeys.push(op.key)
    }
  } catch (writeErr) {
    let rollbackFailed = false
    for (const key of writtenKeys) {
      const prev = rollbackSnapshot.get(key) ?? null
      try {
        if (options.rollbackStorageWriter) {
          options.rollbackStorageWriter(key, prev)
        } else if (prev === null) {
          window.localStorage.removeItem(key)
        } else {
          window.localStorage.setItem(key, prev)
        }
        const verified = window.localStorage.getItem(key)
        if (verified !== prev) {
          rollbackFailed = true
        }
      } catch {
        rollbackFailed = true
      }
    }

    if (rollbackFailed) {
      return {
        ok: false,
        preImportBackupSaved,
        appliedModules: [],
        rolledBack: false,
        recoveryRequired: true,
        error:
          writeErr instanceof Error
            ? `Error al escribir en el dispositivo (${writeErr.message}) y no se pudo confirmar la reversión completa de localStorage. Se requiere recuperación.`
            : 'Error al escribir en el dispositivo y no se pudo confirmar la reversión completa. Se requiere recuperación.',
      }
    }

    return {
      ok: false,
      preImportBackupSaved,
      appliedModules: [],
      rolledBack: true,
      recoveryRequired: false,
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
    recoveryRequired: false,
  }
}

export function loadLastPreImportSafetyBackupRaw(): string | null {
  try {
    return window.localStorage.getItem(PRE_IMPORT_BACKUP_KEY)
  } catch {
    return null
  }
}

/**
 * Construye el respaldo individual de un módulo incluyendo las imágenes de evidencia
 * almacenadas en IndexedDB cuando el módulo es `projects`.
 */
export async function buildModuleBackupWithEvidence<M extends BackupModuleId>(
  moduleId: M,
): Promise<ModuleBackupFile<M>> {
  const backup = buildModuleBackup(moduleId)
  if (moduleId === 'projects') {
    const projectsRecords = backup.records as BackupModuleRecordsMap['projects']
    const referencedIds = new Set(
      (projectsRecords.projectLogs ?? []).flatMap((e) => e.attachments.map((a) => a.id)),
    )
    const evidenceImages =
      referencedIds.size > 0
        ? await projectEvidenceStore.exportEvidenceBlobs(referencedIds)
        : []
    if (evidenceImages.length > 0) {
      projectsRecords.evidenceImages = evidenceImages
      backup.metadata.recordCount = countRecordsForModule('projects', projectsRecords)
    }
  }
  return backup
}

/**
 * Construye el respaldo completo de AGENTX incluyendo todas las colas de sincronización
 * y las imágenes de evidencia de Bitácora almacenadas en IndexedDB.
 */
export async function buildFullBackupWithEvidence(): Promise<FullBackupFile> {
  const backup = buildFullBackup()
  const referencedIds = new Set(
    (backup.modules.projects.projectLogs ?? []).flatMap((e) => e.attachments.map((a) => a.id)),
  )
  const evidenceImages =
    referencedIds.size > 0
      ? await projectEvidenceStore.exportEvidenceBlobs(referencedIds)
      : []

  if (evidenceImages.length > 0) {
    backup.modules.projects.evidenceImages = evidenceImages
    const projectsEntry = backup.manifest.modules.find((m) => m.module === 'projects')
    if (projectsEntry) {
      projectsEntry.recordCount = countRecordsForModule('projects', backup.modules.projects)
      backup.manifest.totalRecords = backup.manifest.modules.reduce((acc, m) => acc + m.recordCount, 0)
    }
  }
  return backup
}

function createRecoveryOperationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `imp_${crypto.randomUUID()}`
  }
  return `imp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function buildRecoveryMarker(snapshot: ImportRecoverySnapshot): ImportRecoveryMarker {
  return {
    operationId: snapshot.operationId,
    startedAt: snapshot.startedAt,
    updatedAt: snapshot.updatedAt,
    phase: snapshot.phase,
    kind: snapshot.kind,
    targetModule: snapshot.targetModule,
    strategy: snapshot.strategy,
  }
}

function writeRecoveryMarkerVerified(snapshot: ImportRecoverySnapshot): void {
  const serialized = JSON.stringify(buildRecoveryMarker(snapshot))
  window.localStorage.setItem(IMPORT_RECOVERY_MARKER_KEY, serialized)
  const verified = window.localStorage.getItem(IMPORT_RECOVERY_MARKER_KEY)
  if (verified !== serialized) {
    throw new Error(
      `No se pudo verificar la escritura del marcador de recuperación en localStorage (fase: ${snapshot.phase}).`,
    )
  }
}

function removeRecoveryMarkerVerified(options?: ApplyBackupOptions): void {
  if (options?.markerRemover) {
    options.markerRemover(IMPORT_RECOVERY_MARKER_KEY)
  } else {
    window.localStorage.removeItem(IMPORT_RECOVERY_MARKER_KEY)
  }
  const remaining = window.localStorage.getItem(IMPORT_RECOVERY_MARKER_KEY)
  if (remaining !== null) {
    throw new Error('No se pudo confirmar la eliminación del marcador de recuperación en localStorage.')
  }
}

function removeRecoveryMarkerBestEffort(): void {
  try {
    window.localStorage.removeItem(IMPORT_RECOVERY_MARKER_KEY)
  } catch {
    // Mejor esfuerzo
  }
}

function readRecoveryMarker(): {
  present: boolean
  marker: ImportRecoveryMarker | null
  raw: string | null
} {
  try {
    const raw = window.localStorage.getItem(IMPORT_RECOVERY_MARKER_KEY)
    if (raw === null) return { present: false, marker: null, raw: null }
    try {
      const parsed: unknown = JSON.parse(raw)
      if (
        isRecord(parsed) &&
        typeof parsed.operationId === 'string' &&
        typeof parsed.phase === 'string'
      ) {
        return {
          present: true,
          marker: parsed as unknown as ImportRecoveryMarker,
          raw,
        }
      }
    } catch {
      // Marcador corrupto pero presente: se trata como no confirmado
    }
    return { present: true, marker: null, raw }
  } catch {
    return { present: false, marker: null, raw: null }
  }
}

/** Comprobación síncrona rápida del marcador ligero de recuperación en localStorage */
export function hasRecoveryMarkerSync(): boolean {
  return readRecoveryMarker().present
}

/** Comprueba si existe un respaldo previo de emergencia en localStorage */
export function hasEmergencyPreImportBackup(): boolean {
  const raw = loadLastPreImportSafetyBackupRaw()
  return typeof raw === 'string' && raw.trim().length > 0
}

/** Descarga el respaldo previo de emergencia almacenado en localStorage (si existe) */
export function exportEmergencyPreImportBackup(): {
  ok: boolean
  fileName?: string
  error?: string
} {
  const raw = loadLastPreImportSafetyBackupRaw()
  if (!raw || raw.trim().length === 0) {
    return { ok: false, error: 'No hay un respaldo previo de emergencia disponible en este dispositivo.' }
  }
  const dateKey = getBogotaNow().dateKey
  const fileName = `agentx-respaldo-emergencia-${dateKey}.json`
  try {
    const blob = new Blob([raw], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    return { ok: true, fileName }
  } catch {
    return { ok: false, error: 'No se pudo descargar el respaldo de emergencia.' }
  }
}

/**
 * Vista previa asíncrona que consulta los IDs reales en IndexedDB para deduplicar
 * exactamente las imágenes de evidencia ya presentes antes de importar.
 */
export async function parseAndPreviewBackupWithEvidence(
  rawJson: string,
  expectedTarget: BackupModuleId | 'full',
  strategy: BackupImportStrategy = 'merge',
): Promise<BackupPreviewResult> {
  let existingEvidenceIds: Set<string> | undefined
  try {
    const blobs = await projectEvidenceStore.exportEvidenceBlobs()
    existingEvidenceIds = new Set(blobs.map((b) => b.id))
  } catch {
    existingEvidenceIds = undefined
  }
  return parseAndPreviewBackup(rawJson, expectedTarget, strategy, { existingEvidenceIds })
}

/**
 * Comprueba el estado real del protocolo WAL en localStorage e IndexedDB.
 * REGLA ESTRICTA: jamás interpreta un error de lectura de IndexedDB como snapshot === null.
 */
export async function checkPendingImportRecovery(): Promise<PendingImportRecoveryStatus> {
  const { present: markerPresent, marker } = readRecoveryMarker()
  let snapshot: ImportRecoverySnapshot | null = null
  let idbReadError: string | null = null

  try {
    snapshot = await projectEvidenceStore.getRecoverySnapshot(ACTIVE_IMPORT_RECOVERY_ID)
  } catch (err) {
    snapshot = null
    idbReadError =
      err instanceof Error
        ? err.message
        : 'Error desconocido al consultar la instantánea temporal en IndexedDB.'
  }

  const committedCleanupPending =
    idbReadError === null &&
    (snapshot?.phase === 'committed' || marker?.phase === 'committed')

  const missingSnapshotForUncommittedMarker =
    idbReadError === null &&
    markerPresent &&
    snapshot === null &&
    marker?.phase !== 'committed'

  return {
    pending: Boolean(idbReadError !== null || snapshot !== null || markerPresent),
    snapshot,
    markerPresent,
    marker,
    idbReadError,
    committedCleanupPending,
    missingSnapshotForUncommittedMarker,
  }
}

async function recoverFromImportSnapshot(
  snapshot: ImportRecoverySnapshot,
  options: ApplyBackupOptions = {},
): Promise<RecoverPendingImportResult> {
  // Regla inviolable: jamás revertir una operación que ya alcanzó phase === 'committed'
  if (snapshot.phase === 'committed') {
    return finishCommittedCleanup(snapshot, options)
  }

  const localKeys = Object.keys(snapshot.localStorageSnapshot)
  let restoredLocalKeys = 0

  try {
    // 1. Restaurar exactamente todas las claves de localStorage afectadas y verificar cada una
    for (const key of localKeys) {
      const prevValue = snapshot.localStorageSnapshot[key] ?? null
      if (options.rollbackStorageWriter) {
        options.rollbackStorageWriter(key, prevValue)
      } else if (prevValue === null) {
        window.localStorage.removeItem(key)
      } else {
        window.localStorage.setItem(key, prevValue)
      }
      const verified = window.localStorage.getItem(key)
      if (verified !== prevValue) {
        throw new Error(`No se pudo verificar la restauración de la clave "${key}" en localStorage.`)
      }
      restoredLocalKeys += 1
    }

    // 2. Restaurar exactamente todas las evidencias previas en IndexedDB y verificar cada una
    const restoredEvidenceCount = await projectEvidenceStore.restoreEvidenceSnapshot(
      snapshot.previousEvidenceBlobs,
    )

    // 3. Sincronizar tema DOM si formaba parte de la instantánea (mejor esfuerzo)
    if (EXISTING_KEYS.theme in snapshot.localStorageSnapshot) {
      const prevTheme = snapshot.localStorageSnapshot[EXISTING_KEYS.theme]
      if (prevTheme === 'light' || prevTheme === 'dark') {
        try {
          saveTheme(prevTheme)
          applyTheme(prevTheme)
        } catch {
          // Entorno sin DOM completo
        }
      }
    }

    // 4. Ambos almacenes están verificados restaurados: marcar 'committed' antes de limpiar
    // para que un cierre durante la limpieza final nunca deje un marcador sin confirmar
    const resolvedSnapshot: ImportRecoverySnapshot = {
      ...snapshot,
      phase: 'committed',
      updatedAt: new Date().toISOString(),
      lastError: null,
    }
    await projectEvidenceStore.saveRecoverySnapshot(resolvedSnapshot)
    writeRecoveryMarkerVerified(resolvedSnapshot)

    // 5. Eliminar primero el snapshot de IndexedDB (verificado) y solo después el marcador
    const cleanup = await finishCommittedCleanup(resolvedSnapshot, options)
    if (!cleanup.ok) {
      return {
        ok: false,
        recovered: false,
        committedCleanupCompleted: false,
        recoveryRequired: true,
        restoredLocalKeys,
        restoredEvidenceCount,
        error: cleanup.error,
      }
    }

    return {
      ok: true,
      recovered: true,
      committedCleanupCompleted: false,
      recoveryRequired: false,
      restoredLocalKeys,
      restoredEvidenceCount,
    }
  } catch (err) {
    const errMsg =
      err instanceof Error ? err.message : 'Error desconocido durante la recuperación de estado.'
    try {
      const failedSnapshot: ImportRecoverySnapshot = {
        ...snapshot,
        phase: 'recovery_failed',
        updatedAt: new Date().toISOString(),
        lastError: errMsg,
      }
      await projectEvidenceStore.saveRecoverySnapshot(failedSnapshot)
      writeRecoveryMarkerVerified(failedSnapshot)
    } catch {
      // Preservar la instantánea previa intacta
    }
    return {
      ok: false,
      recovered: false,
      committedCleanupCompleted: false,
      recoveryRequired: true,
      restoredLocalKeys,
      restoredEvidenceCount: 0,
      error: errMsg,
    }
  }
}

/**
 * Completa ÚNICAMENTE la limpieza pendiente de una operación ya confirmada (phase === 'committed'),
 * sin revertir jamás los datos importados.
 */
async function finishCommittedCleanup(
  snapshot: ImportRecoverySnapshot | null,
  options: ApplyBackupOptions = {},
): Promise<RecoverPendingImportResult> {
  try {
    if (snapshot !== null) {
      await projectEvidenceStore.deleteRecoverySnapshot(ACTIVE_IMPORT_RECOVERY_ID)
    }
    removeRecoveryMarkerVerified(options)
    return {
      ok: true,
      recovered: false,
      committedCleanupCompleted: true,
      recoveryRequired: false,
      restoredLocalKeys: 0,
      restoredEvidenceCount: 0,
    }
  } catch (err) {
    const errMsg =
      err instanceof Error
        ? err.message
        : 'No se pudo completar la limpieza del respaldo temporal confirmado.'
    return {
      ok: false,
      recovered: false,
      committedCleanupCompleted: false,
      recoveryRequired: true,
      restoredLocalKeys: 0,
      restoredEvidenceCount: 0,
      error: `La importación ya estaba confirmada, pero falló la limpieza final del respaldo temporal (${errMsg}). Reintenta para limpiar los marcadores.`,
    }
  }
}

let recoveryInFlightPromise: Promise<RecoverPendingImportResult> | null = null

async function executeRecoverPendingImport(
  options: ApplyBackupOptions = {},
): Promise<RecoverPendingImportResult> {
  const status = await checkPendingImportRecovery()
  if (!status.pending) {
    return {
      ok: true,
      recovered: false,
      committedCleanupCompleted: false,
      recoveryRequired: false,
      restoredLocalKeys: 0,
      restoredEvidenceCount: 0,
    }
  }

  // Regla 1: Nunca interpretar un error de lectura de IndexedDB como snapshot === null
  if (status.idbReadError !== null) {
    return {
      ok: false,
      recovered: false,
      committedCleanupCompleted: false,
      recoveryRequired: true,
      restoredLocalKeys: 0,
      restoredEvidenceCount: 0,
      error: `No se pudo leer el estado del protocolo de recuperación en IndexedDB (${status.idbReadError}). Se conservaron los marcadores y respaldos intactos para reintentar.`,
    }
  }

  // Regla 2: Si el snapshot o el marcador indican committed, JAMÁS ejecutar rollback; solo limpiar
  if (status.committedCleanupPending) {
    return finishCommittedCleanup(status.snapshot, options)
  }

  // Regla 3: Marcador presente no confirmado + IDB legible + sin snapshot -> NO declarar éxito ni borrar marcador
  if (status.missingSnapshotForUncommittedMarker) {
    return {
      ok: false,
      recovered: false,
      committedCleanupCompleted: false,
      recoveryRequired: true,
      restoredLocalKeys: 0,
      restoredEvidenceCount: 0,
      error:
        'Se detectó un marcador de importación no confirmada sin instantánea temporal disponible en IndexedDB. No se eliminó el marcador ni se declaró éxito. Exporta el respaldo de emergencia disponible antes de continuar.',
    }
  }

  // Regla 4: Existe instantánea no confirmada -> restaurar estado anterior íntegro
  if (status.snapshot) {
    return recoverFromImportSnapshot(status.snapshot, options)
  }

  return {
    ok: false,
    recovered: false,
    committedCleanupCompleted: false,
    recoveryRequired: true,
    restoredLocalKeys: 0,
    restoredEvidenceCount: 0,
    error: 'Estado de recuperación no concluyente. Se requiere intervención segura.',
  }
}

/**
 * Ejecuta la recuperación persistente con guardia single-flight:
 * llamadas simultáneas comparten exactamente la misma promesa y nunca ejecutan
 * dos recuperaciones concurrentes.
 */
export function recoverPendingImport(
  options: ApplyBackupOptions = {},
): Promise<RecoverPendingImportResult> {
  if (recoveryInFlightPromise) {
    return recoveryInFlightPromise
  }
  const run = executeRecoverPendingImport(options).finally(() => {
    if (recoveryInFlightPromise === run) {
      recoveryInFlightPromise = null
    }
  })
  recoveryInFlightPromise = run
  return run
}

/**
 * Aplica la importación con protocolo WAL de confirmación explícita (`committed`)
 * entre localStorage e IndexedDB v2:
 * 1) Bloquea nuevas importaciones si existe una operación/recuperación pendiente.
 * 2) Captura y persiste en IndexedDB (`import_recovery`) el estado previo de
 *    localStorage y todas las evidencias de IndexedDB ANTES de modificar datos.
 * 3) Aplica localStorage con respaldo previo obligatorio y rollback transaccional.
 * 4) Importa imágenes nuevas sin borrar previamente las existentes y verifica todas.
 * 5) Solo tras verificar todo, escribe y verifica `phase: 'committed'` en IndexedDB
 *    y después en el marcador de localStorage (punto definitivo de confirmación).
 * 6) Solo tras confirmar ambos estados `committed`, elimina primero el snapshot de
 *    IndexedDB (verificado) y únicamente después el marcador de localStorage.
 *    Si falla la limpieza tras `committed`, la importación sigue siendo exitosa (`ok: true`)
 *    y el próximo arranque completa únicamente la limpieza sin revertir jamás los datos.
 */
export async function applyBackupImportWithEvidence(
  preview: BackupImportPreview,
  options: ApplyBackupOptions = {},
): Promise<ApplyBackupImportResult & { evidenceImportedCount: number }> {
  // 0. Impedir una nueva importación si existe una recuperación o limpieza pendiente
  const pendingStatus = await checkPendingImportRecovery()
  if (pendingStatus.pending) {
    return {
      ok: false,
      preImportBackupSaved: false,
      appliedModules: [],
      rolledBack: false,
      recoveryRequired: true,
      evidenceImportedCount: 0,
      error:
        'Se detectó una importación anterior interrumpida o pendiente de limpieza/recuperación. Completa primero la recuperación antes de iniciar otra importación.',
    }
  }

  // 1. Preparar escrituras en memoria y capturar instantánea exacta de localStorage afectado
  const localStorageSnapshot: Record<string, string | null> = {}
  try {
    const prepared = preparePendingWrites(preview)
    for (const op of prepared.pendingWrites) {
      if (!(op.key in localStorageSnapshot)) {
        localStorageSnapshot[op.key] = window.localStorage.getItem(op.key)
      }
    }
  } catch (prepErr) {
    return {
      ok: false,
      preImportBackupSaved: false,
      appliedModules: [],
      rolledBack: false,
      recoveryRequired: false,
      evidenceImportedCount: 0,
      error:
        prepErr instanceof Error
          ? prepErr.message
          : 'Error al preparar la importación. No se modificó ningún dato.',
    }
  }

  // 2. Capturar instantánea estricta de todas las evidencias en IndexedDB y guardarla
  // de forma persistente en IndexedDB (`import_recovery`) ANTES de modificar ningún dato.
  const nowIso = new Date().toISOString()
  let recoverySnapshot: ImportRecoverySnapshot
  try {
    const previousEvidenceBlobs = await projectEvidenceStore.getAllEvidenceBlobsStrict()
    recoverySnapshot = {
      id: ACTIVE_IMPORT_RECOVERY_ID,
      operationId: createRecoveryOperationId(),
      startedAt: nowIso,
      updatedAt: nowIso,
      phase: 'preparing',
      kind: preview.kind,
      targetModule: String(preview.targetModule),
      strategy: preview.strategy,
      localStorageSnapshot,
      previousEvidenceBlobs,
      lastError: null,
    }
    await projectEvidenceStore.saveRecoverySnapshot(recoverySnapshot)
    writeRecoveryMarkerVerified(recoverySnapshot)
  } catch (snapErr) {
    removeRecoveryMarkerBestEffort()
    try {
      await projectEvidenceStore.deleteRecoverySnapshot(ACTIVE_IMPORT_RECOVERY_ID)
    } catch {
      // Mejor esfuerzo
    }
    const detail =
      snapErr instanceof Error ? snapErr.message : 'No se pudo acceder a IndexedDB.'
    return {
      ok: false,
      preImportBackupSaved: false,
      appliedModules: [],
      rolledBack: false,
      recoveryRequired: false,
      evidenceImportedCount: 0,
      error: `No se pudo guardar la instantánea temporal de recuperación en IndexedDB (${detail}). Por seguridad, la importación se canceló y no se modificó ningún dato.`,
    }
  }

  const updatePhase = async (phase: ImportRecoveryPhase) => {
    recoverySnapshot = {
      ...recoverySnapshot,
      phase,
      updatedAt: new Date().toISOString(),
    }
    await projectEvidenceStore.saveRecoverySnapshot(recoverySnapshot)
    writeRecoveryMarkerVerified(recoverySnapshot)
    if (options.onRecoveryPhase) {
      await options.onRecoveryPhase(phase)
    }
  }

  // 3. Aplicar localStorage con protección transaccional existente
  try {
    await updatePhase('applying_local')
  } catch (phaseErr) {
    if (phaseErr instanceof Error && phaseErr.name === 'SimulatedProcessCrashError') {
      throw phaseErr
    }
    try {
      await projectEvidenceStore.deleteRecoverySnapshot(ACTIVE_IMPORT_RECOVERY_ID)
    } catch {
      // Mejor esfuerzo
    }
    removeRecoveryMarkerBestEffort()
    return {
      ok: false,
      preImportBackupSaved: false,
      appliedModules: [],
      rolledBack: false,
      recoveryRequired: false,
      evidenceImportedCount: 0,
      error:
        'No se pudo actualizar el estado de recuperación previo a la importación. No se modificó ningún dato.',
    }
  }

  const baseResult = applyBackupImport(preview, options)
  if (!baseResult.ok) {
    if (baseResult.recoveryRequired) {
      // El rollback de localStorage falló: conservar snapshot persistente para recuperación
      try {
        recoverySnapshot = {
          ...recoverySnapshot,
          phase: 'recovery_failed',
          updatedAt: new Date().toISOString(),
          lastError: baseResult.error ?? 'Error en rollback de localStorage',
        }
        await projectEvidenceStore.saveRecoverySnapshot(recoverySnapshot)
        writeRecoveryMarkerVerified(recoverySnapshot)
      } catch {
        // Mantener snapshot previo
      }
      return {
        ...baseResult,
        ok: false,
        rolledBack: false,
        recoveryRequired: true,
        evidenceImportedCount: 0,
      }
    }

    // localStorage fue revertido íntegramente o ni siquiera fue tocado; IndexedDB sigue intacto
    try {
      await projectEvidenceStore.deleteRecoverySnapshot(ACTIVE_IMPORT_RECOVERY_ID)
      removeRecoveryMarkerVerified(options)
    } catch {
      removeRecoveryMarkerBestEffort()
    }
    return {
      ...baseResult,
      recoveryRequired: false,
      evidenceImportedCount: 0,
    }
  }

  // 4. Restaurar y verificar evidencias en IndexedDB, y escribir estado `committed` en ambos almacenes
  let evidenceImportedCount = 0
  const incomingImages = preview.normalizedModules.projects?.evidenceImages ?? []
  const shouldSyncEvidenceStore =
    Boolean(preview.normalizedModules.projects) &&
    (incomingImages.length > 0 ||
      (preview.strategy === 'replace' &&
        preview.normalizedModules.projects?.projectLogs !== undefined))

  try {
    if (shouldSyncEvidenceStore) {
      await updatePhase('applying_images')
      const res = await projectEvidenceStore.importEvidenceBlobs(
        incomingImages,
        preview.strategy,
        {
          previousBlobs: recoverySnapshot.previousEvidenceBlobs,
          onBeforePruneObsolete: async () => {
            await updatePhase('pruning_images')
          },
        },
      )
      evidenceImportedCount = res.imported
    }

    // 5. Punto definitivo de confirmación WAL:
    //    5a) Escribir y verificar phase: 'committed' en IndexedDB
    //    5b) Escribir y verificar phase: 'committed' en el marcador de localStorage
    const committedSnapshot: ImportRecoverySnapshot = {
      ...recoverySnapshot,
      phase: 'committed',
      updatedAt: new Date().toISOString(),
      lastError: null,
    }
    await projectEvidenceStore.saveRecoverySnapshot(committedSnapshot)
    writeRecoveryMarkerVerified(committedSnapshot)
    recoverySnapshot = committedSnapshot
  } catch (idbErr) {
    // En pruebas de cierre inesperado simulado, interrumpir inmediatamente sin ejecutar catch
    if (idbErr instanceof Error && idbErr.name === 'SimulatedProcessCrashError') {
      throw idbErr
    }

    const idbErrMsg =
      idbErr instanceof Error
        ? idbErr.message
        : 'Error al restaurar o confirmar las evidencias en IndexedDB.'

    try {
      recoverySnapshot = {
        ...recoverySnapshot,
        phase: 'rolling_back',
        updatedAt: new Date().toISOString(),
        lastError: idbErrMsg,
      }
      await projectEvidenceStore.saveRecoverySnapshot(recoverySnapshot)
      writeRecoveryMarkerVerified(recoverySnapshot)
    } catch {
      // Seguir adelante con el rollback usando la instantánea ya persistida
    }

    const rb = await recoverFromImportSnapshot(recoverySnapshot, options)
    if (rb.ok) {
      return {
        ok: false,
        preImportBackupSaved: baseResult.preImportBackupSaved,
        appliedModules: [],
        rolledBack: true,
        recoveryRequired: false,
        evidenceImportedCount: 0,
        error: `La importación falló al restaurar evidencias y se revirtió completamente al estado anterior: ${idbErrMsg}`,
      }
    }

    return {
      ok: false,
      preImportBackupSaved: baseResult.preImportBackupSaved,
      appliedModules: [],
      rolledBack: false,
      recoveryRequired: true,
      evidenceImportedCount: 0,
      error: `La importación falló (${idbErrMsg}) y la reversión automática no pudo completarse (${rb.error ?? 'error de almacenamiento'}). El respaldo temporal se conservó para recuperación.`,
    }
  }

  // A partir de aquí la operación está CONFIRMADA (`committed`) en ambos almacenes.
  // Jamás se revierte; cualquier fallo en limpieza queda pendiente para el siguiente arranque.
  if (options.onRecoveryPhase) {
    await options.onRecoveryPhase('committed')
  }

  // 6. Limpieza ordenada tras confirmar `committed`:
  //    6a) Eliminar y verificar eliminación del snapshot en IndexedDB
  //    6b) ÚNICAMENTE tras confirmar eliminación del snapshot, eliminar el marcador de localStorage
  let cleanupPending = false
  try {
    if (options.onBeforeCleanupStep) {
      await options.onBeforeCleanupStep('delete_snapshot')
    }
    await projectEvidenceStore.deleteRecoverySnapshot(ACTIVE_IMPORT_RECOVERY_ID)

    if (options.onBeforeCleanupStep) {
      await options.onBeforeCleanupStep('delete_marker')
    }
    removeRecoveryMarkerVerified(options)
  } catch (cleanupErr) {
    if (cleanupErr instanceof Error && cleanupErr.name === 'SimulatedProcessCrashError') {
      throw cleanupErr
    }
    // La importación ya quedó confirmada (committed); no borrar el marcador si falló IDB
    // y completar únicamente la limpieza pendiente en el siguiente arranque.
    cleanupPending = true
  }

  return {
    ...baseResult,
    ok: true,
    rolledBack: false,
    recoveryRequired: false,
    cleanupPending,
    evidenceImportedCount,
  }
}
