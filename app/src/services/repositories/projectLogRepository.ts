import type {
  ProjectDevSessionFormat,
  ProjectDevSessionRecord,
  ProjectDevSessionScope,
  ProjectHistoryEvent,
  ProjectHistoryEventType,
  ProjectLogAttachmentMeta,
  ProjectLogCategory,
  ProjectLogEntry,
  ProjectLogInput,
  ProjectLogPriority,
  ProjectLogStatus,
  TaskInput,
  TaskItem,
  TaskPriority,
} from '../../types/agenda'

export const PROJECT_LOGS_STORAGE_KEY = 'agenda_agentx_project_logs_v1'
export const PROJECT_SESSIONS_STORAGE_KEY = 'agenda_agentx_project_sessions_v1'
export const PROJECT_HISTORY_STORAGE_KEY = 'agenda_agentx_project_history_v1'
const PROJECT_LOGS_SCHEMA_KEY = 'agenda_agentx_project_logs_schema_version'
const CURRENT_SCHEMA_VERSION = '1'

export const PROJECT_LOG_CATEGORIES: ProjectLogCategory[] = [
  'idea',
  'error',
  'improvement',
  'implementation',
  'decision',
  'research',
]

export const PROJECT_LOG_CATEGORY_LABELS: Record<ProjectLogCategory, string> = {
  idea: 'Idea',
  error: 'Error',
  improvement: 'Mejora',
  implementation: 'Implementación',
  decision: 'Decisión',
  research: 'Investigación',
}

export const PROJECT_LOG_CATEGORY_HINTS: Record<ProjectLogCategory, string> = {
  idea: 'Algo que quiero incorporar al proyecto (aún sin aprobar para desarrollo).',
  error: 'Algo que no funciona correctamente o presenta un bug.',
  improvement: 'Una funcionalidad existente que quiero perfeccionar.',
  implementation: 'Una funcionalidad o cambio concreto por desarrollar.',
  decision: 'Una decisión funcional, visual o técnica ya tomada.',
  research: 'Tema técnico o funcional por investigar antes de decidir.',
}

export const PROJECT_LOG_STATUSES: ProjectLogStatus[] = [
  'pending',
  'in_progress',
  'in_review',
  'implemented',
  'discarded',
]

export const PROJECT_LOG_STATUS_LABELS: Record<ProjectLogStatus, string> = {
  pending: 'Pendiente',
  in_progress: 'En proceso',
  in_review: 'En revisión',
  implemented: 'Implementado',
  discarded: 'Descartado',
}

export const PROJECT_LOG_PRIORITIES: ProjectLogPriority[] = [
  'critica',
  'alta',
  'media',
  'baja',
]

export const PROJECT_LOG_PRIORITY_LABELS: Record<ProjectLogPriority, string> = {
  critica: 'Crítica',
  alta: 'Alta',
  media: 'Media',
  baja: 'Baja',
}

export const PRIORITY_WEIGHT: Record<ProjectLogPriority, number> = {
  critica: 4,
  alta: 3,
  media: 2,
  baja: 1,
}

export type ProjectLogRecentWindow = '24h' | '7d' | '30d' | 'since_last_session'

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || value === null || typeof value === 'string'
}

export function isValidProjectLogCategory(value: unknown): value is ProjectLogCategory {
  return (
    value === 'idea' ||
    value === 'error' ||
    value === 'improvement' ||
    value === 'implementation' ||
    value === 'decision' ||
    value === 'research'
  )
}

export function isValidProjectLogStatus(value: unknown): value is ProjectLogStatus {
  return (
    value === 'pending' ||
    value === 'in_progress' ||
    value === 'in_review' ||
    value === 'implemented' ||
    value === 'discarded'
  )
}

export function isValidProjectLogPriority(value: unknown): value is ProjectLogPriority {
  return value === 'baja' || value === 'media' || value === 'alta' || value === 'critica'
}

export function isValidAttachmentMeta(value: unknown): value is ProjectLogAttachmentMeta {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    value.kind === 'image' &&
    typeof value.fileName === 'string' &&
    typeof value.mimeType === 'string' &&
    typeof value.sizeBytes === 'number' &&
    Number.isFinite(value.sizeBytes) &&
    value.sizeBytes >= 0 &&
    typeof value.createdAt === 'string' &&
    isOptionalString(value.caption)
  )
}

export function isValidProjectLogEntry(value: unknown): value is ProjectLogEntry {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.projectId === 'string' &&
    value.projectId.trim().length > 0 &&
    typeof value.title === 'string' &&
    typeof value.description === 'string' &&
    isValidProjectLogCategory(value.category) &&
    isValidProjectLogStatus(value.status) &&
    isValidProjectLogPriority(value.priority) &&
    Array.isArray(value.tags) &&
    value.tags.every((t) => typeof t === 'string') &&
    Array.isArray(value.attachments) &&
    value.attachments.every(isValidAttachmentMeta) &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    isOptionalString(value.affectedSection) &&
    isOptionalString(value.notes) &&
    isOptionalString(value.linkedTaskId) &&
    isOptionalString(value.implementedAt) &&
    isOptionalString(value.archivedAt) &&
    isOptionalString(value.lastReviewedAt) &&
    isOptionalString(value.idempotencyKey) &&
    isOptionalString(value.lastSyncedAt) &&
    isOptionalString(value.deletedAt)
  )
}

export function isValidDevSessionRecord(value: unknown): value is ProjectDevSessionRecord {
  if (!isRecord(value)) return false
  const formatValid = value.format === 'chatgpt' || value.format === 'antigravity'
  const scopeValid =
    value.scope === 'full_project' ||
    value.scope === 'category' ||
    value.scope === 'recent' ||
    value.scope === 'next_session'
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.projectId === 'string' &&
    value.projectId.trim().length > 0 &&
    typeof value.title === 'string' &&
    formatValid &&
    scopeValid &&
    Array.isArray(value.includedEntryIds) &&
    value.includedEntryIds.every((id) => typeof id === 'string') &&
    typeof value.markedReviewed === 'boolean' &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    isOptionalString(value.objective) &&
    isOptionalString(value.idempotencyKey) &&
    isOptionalString(value.lastSyncedAt) &&
    isOptionalString(value.deletedAt)
  )
}

export function isValidHistoryEvent(value: unknown): value is ProjectHistoryEvent {
  if (!isRecord(value)) return false
  const validTypes: ProjectHistoryEventType[] = [
    'entry_created',
    'entry_updated',
    'entry_implemented',
    'decision_recorded',
    'session_prepared',
    'entries_reviewed',
    'entry_converted_to_task',
    'entry_archived',
  ]
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.projectId === 'string' &&
    value.projectId.trim().length > 0 &&
    typeof value.type === 'string' &&
    validTypes.includes(value.type as ProjectHistoryEventType) &&
    typeof value.summary === 'string' &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    isOptionalString(value.entryId) &&
    isOptionalString(value.sessionId) &&
    isOptionalString(value.taskId) &&
    isOptionalString(value.deletedAt)
  )
}

export function normalizeTags(tags?: string[]): string[] {
  if (!tags) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of tags) {
    const clean = raw.trim().replace(/^#/, '')
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
  }
  return out
}

function readJsonArray<T>(key: string, validator: (item: unknown) => item is T): T[] {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const out: T[] = []
    for (const item of parsed) {
      if (!validator(item)) continue
      const id = (item as { id: string }).id
      if (seen.has(id)) continue
      seen.add(id)
      out.push(item)
    }
    return out
  } catch {
    return []
  }
}

function writeJsonStrict(key: string, data: unknown): void {
  try {
    window.localStorage.setItem(PROJECT_LOGS_SCHEMA_KEY, CURRENT_SCHEMA_VERSION)
    window.localStorage.setItem(key, JSON.stringify(data))
  } catch (err) {
    const isQuota =
      err instanceof Error &&
      /quota|storage|espacio|full/i.test(`${err.name} ${err.message}`)
    throw new Error(
      isQuota
        ? 'Espacio insuficiente en el almacenamiento local del dispositivo. Libera espacio o exporta un respaldo antes de guardar más registros.'
        : 'No se pudo guardar la información en el almacenamiento local.',
    )
  }
}

function appendHistoryEvent(params: {
  projectId: string
  type: ProjectHistoryEventType
  summary: string
  entryId?: string | null
  sessionId?: string | null
  taskId?: string | null
  nowIso?: string
}): ProjectHistoryEvent {
  const nowIso = params.nowIso ?? new Date().toISOString()
  const all = readJsonArray(PROJECT_HISTORY_STORAGE_KEY, isValidHistoryEvent)
  const event: ProjectHistoryEvent = {
    id: createId('plh'),
    projectId: params.projectId,
    type: params.type,
    summary: params.summary,
    entryId: params.entryId ?? null,
    sessionId: params.sessionId ?? null,
    taskId: params.taskId ?? null,
    createdAt: nowIso,
    updatedAt: nowIso,
    deletedAt: null,
  }
  // Conservar hasta 600 eventos históricos totales para mantener localStorage ágil
  const next = [event, ...all].slice(0, 600)
  try {
    window.localStorage.setItem(PROJECT_HISTORY_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // El historial auxiliar nunca debe impedir guardar un registro principal ya persistido
  }
  return event
}

export interface ProjectLogFilterOptions {
  projectId?: string
  category?: ProjectLogCategory | 'all'
  status?: ProjectLogStatus | 'all'
  priority?: ProjectLogPriority | 'all'
  search?: string
  includeArchived?: boolean
  recentWindow?: ProjectLogRecentWindow
  lastSessionAt?: string | null
  nowMs?: number
}

export function filterProjectLogEntries(
  entries: ProjectLogEntry[],
  options: ProjectLogFilterOptions = {},
): ProjectLogEntry[] {
  const {
    projectId,
    category = 'all',
    status = 'all',
    priority = 'all',
    search = '',
    includeArchived = false,
    recentWindow,
    lastSessionAt = null,
    nowMs = Date.now(),
  } = options

  const query = search.trim().toLowerCase()

  let minTimestampMs: number | null = null
  if (recentWindow === '24h') {
    minTimestampMs = nowMs - 24 * 60 * 60 * 1000
  } else if (recentWindow === '7d') {
    minTimestampMs = nowMs - 7 * 24 * 60 * 60 * 1000
  } else if (recentWindow === '30d') {
    minTimestampMs = nowMs - 30 * 24 * 60 * 60 * 1000
  } else if (recentWindow === 'since_last_session' && lastSessionAt) {
    const parsed = Date.parse(lastSessionAt)
    if (Number.isFinite(parsed)) minTimestampMs = parsed
  }

  return entries
    .filter((entry) => {
      if (entry.deletedAt) return false
      if (projectId && entry.projectId !== projectId) return false
      if (!includeArchived && entry.archivedAt) return false
      if (category !== 'all' && entry.category !== category) return false
      if (status !== 'all' && entry.status !== status) return false
      if (priority !== 'all' && entry.priority !== priority) return false

      const entryTs = Math.max(Date.parse(entry.updatedAt) || 0, Date.parse(entry.createdAt) || 0)

      if (recentWindow === 'since_last_session') {
        if (entry.lastReviewedAt) {
          const reviewedTs = Date.parse(entry.lastReviewedAt)
          if (Number.isFinite(reviewedTs) && reviewedTs >= entryTs) {
            return false
          }
        }
        if (minTimestampMs !== null && entryTs <= minTimestampMs) {
          return false
        }
      } else if (minTimestampMs !== null) {
        if (entryTs < minTimestampMs) return false
      }

      if (query) {
        const haystack = [
          entry.title,
          entry.description,
          entry.affectedSection ?? '',
          entry.notes ?? '',
          entry.tags.join(' '),
          PROJECT_LOG_CATEGORY_LABELS[entry.category],
          PROJECT_LOG_STATUS_LABELS[entry.status],
        ]
          .join(' ')
          .toLowerCase()
        if (!haystack.includes(query)) return false
      }

      return true
    })
    .sort((a, b) => {
      const pDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority]
      if (pDiff !== 0) return pDiff
      return b.updatedAt.localeCompare(a.updatedAt)
    })
}

export const projectLogRepository = {
  listAllEntries(): ProjectLogEntry[] {
    return readJsonArray(PROJECT_LOGS_STORAGE_KEY, isValidProjectLogEntry)
  },

  listActiveEntries(projectId?: string): ProjectLogEntry[] {
    return this.listAllEntries()
      .filter((e) => !e.deletedAt && (!projectId || e.projectId === projectId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  },

  getEntryById(id: string): ProjectLogEntry | null {
    return this.listAllEntries().find((e) => e.id === id && !e.deletedAt) ?? null
  },

  createEntry(input: ProjectLogInput): ProjectLogEntry {
    const cleanTitle = input.title.trim()
    if (!cleanTitle) {
      throw new Error('Escribe un título para el registro de Bitácora.')
    }
    if (!input.projectId.trim()) {
      throw new Error('Cada registro de Bitácora debe pertenecer a un proyecto.')
    }

    const all = this.listAllEntries()
    if (input.idempotencyKey) {
      const existing = all.find(
        (e) => !e.deletedAt && e.idempotencyKey === input.idempotencyKey,
      )
      if (existing) return existing
    }

    const nowIso = new Date().toISOString()
    const status: ProjectLogStatus = input.status ?? 'pending'
    const id = createId('plog')
    const entry: ProjectLogEntry = {
      id,
      projectId: input.projectId,
      title: cleanTitle,
      description: (input.description ?? '').trim(),
      category: input.category,
      status,
      priority: input.priority ?? 'media',
      affectedSection: input.affectedSection?.trim() || undefined,
      tags: normalizeTags(input.tags),
      notes: input.notes?.trim() || undefined,
      attachments: (input.attachments ?? []).filter(isValidAttachmentMeta),
      linkedTaskId: input.linkedTaskId ?? null,
      implementedAt:
        input.implementedAt ?? (status === 'implemented' ? nowIso : null),
      archivedAt: input.archivedAt ?? null,
      lastReviewedAt: input.lastReviewedAt ?? null,
      idempotencyKey: input.idempotencyKey ?? `plog_idemp:${id}`,
      syncStatus: 'pending',
      lastSyncedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }

    writeJsonStrict(PROJECT_LOGS_STORAGE_KEY, [entry, ...all])

    appendHistoryEvent({
      projectId: entry.projectId,
      type: entry.category === 'decision' ? 'decision_recorded' : 'entry_created',
      summary: `${PROJECT_LOG_CATEGORY_LABELS[entry.category]}: ${entry.title}`,
      entryId: entry.id,
      nowIso,
    })

    return entry
  },

  updateEntry(
    id: string,
    patch: Partial<Omit<ProjectLogInput, 'projectId'>>,
  ): ProjectLogEntry | null {
    const all = this.listAllEntries()
    const current = all.find((e) => e.id === id && !e.deletedAt)
    if (!current) return null

    const nowIso = new Date().toISOString()
    const nextStatus = patch.status ?? current.status
    const becameImplemented =
      current.status !== 'implemented' && nextStatus === 'implemented'
    const nextImplementedAt =
      patch.implementedAt !== undefined
        ? patch.implementedAt
        : becameImplemented
          ? nowIso
          : nextStatus !== 'implemented'
            ? null
            : current.implementedAt ?? null

    const nextTitle = patch.title !== undefined ? patch.title.trim() : current.title
    if (!nextTitle) {
      throw new Error('El título del registro no puede quedar vacío.')
    }

    const updated: ProjectLogEntry = {
      ...current,
      title: nextTitle,
      description:
        patch.description !== undefined ? patch.description.trim() : current.description,
      category: patch.category ?? current.category,
      status: nextStatus,
      priority: patch.priority ?? current.priority,
      affectedSection:
        patch.affectedSection !== undefined
          ? patch.affectedSection.trim() || undefined
          : current.affectedSection,
      tags: patch.tags !== undefined ? normalizeTags(patch.tags) : current.tags,
      notes:
        patch.notes !== undefined ? patch.notes.trim() || undefined : current.notes,
      attachments:
        patch.attachments !== undefined
          ? patch.attachments.filter(isValidAttachmentMeta)
          : current.attachments,
      linkedTaskId:
        patch.linkedTaskId !== undefined ? patch.linkedTaskId : current.linkedTaskId,
      implementedAt: nextImplementedAt,
      archivedAt:
        patch.archivedAt !== undefined ? patch.archivedAt : current.archivedAt,
      lastReviewedAt:
        patch.lastReviewedAt !== undefined
          ? patch.lastReviewedAt
          : current.lastReviewedAt,
      syncStatus: 'pending',
      updatedAt: nowIso,
    }

    const nextList = all.map((e) => (e.id === id ? updated : e))
    writeJsonStrict(PROJECT_LOGS_STORAGE_KEY, nextList)

    if (becameImplemented) {
      appendHistoryEvent({
        projectId: updated.projectId,
        type: 'entry_implemented',
        summary: `Implementado: ${updated.title}`,
        entryId: updated.id,
        nowIso,
      })
    } else if (patch.archivedAt !== undefined && patch.archivedAt !== current.archivedAt) {
      appendHistoryEvent({
        projectId: updated.projectId,
        type: 'entry_archived',
        summary: patch.archivedAt
          ? `Archivado: ${updated.title}`
          : `Desarchivado: ${updated.title}`,
        entryId: updated.id,
        nowIso,
      })
    } else {
      appendHistoryEvent({
        projectId: updated.projectId,
        type: 'entry_updated',
        summary: `Actualizado (${PROJECT_LOG_CATEGORY_LABELS[updated.category]}): ${updated.title}`,
        entryId: updated.id,
        nowIso,
      })
    }

    return updated
  },

  addAttachment(entryId: string, attachment: ProjectLogAttachmentMeta): ProjectLogEntry | null {
    const current = this.getEntryById(entryId)
    if (!current) return null
    if (current.attachments.some((a) => a.id === attachment.id)) return current
    return this.updateEntry(entryId, {
      attachments: [...current.attachments, attachment],
    })
  },

  removeAttachment(entryId: string, attachmentId: string): ProjectLogEntry | null {
    const current = this.getEntryById(entryId)
    if (!current) return null
    return this.updateEntry(entryId, {
      attachments: current.attachments.filter((a) => a.id !== attachmentId),
    })
  },

  /**
   * Vincula una tarea real creada con "Convertir en tarea" al registro de Bitácora.
   * No modifica el estado del registro ni lo marca como implementado.
   */
  linkTask(entryId: string, taskId: string, taskTitle: string): ProjectLogEntry | null {
    const all = this.listAllEntries()
    const current = all.find((e) => e.id === entryId && !e.deletedAt)
    if (!current) return null
    const nowIso = new Date().toISOString()
    const updated: ProjectLogEntry = {
      ...current,
      linkedTaskId: taskId,
      syncStatus: 'pending',
      updatedAt: nowIso,
    }
    writeJsonStrict(
      PROJECT_LOGS_STORAGE_KEY,
      all.map((e) => (e.id === entryId ? updated : e)),
    )
    appendHistoryEvent({
      projectId: updated.projectId,
      type: 'entry_converted_to_task',
      summary: `Convertido en tarea: ${taskTitle}`,
      entryId: updated.id,
      taskId,
      nowIso,
    })
    return updated
  },

  /**
   * Marca un conjunto de registros como revisados en una sesión de desarrollo.
   * IMPORTANTE: NO cambia el estado de ningún registro a "Implementado" y NO sobrescribe updatedAt.
   */
  markEntriesReviewed(
    projectId: string,
    entryIds: string[],
    sessionId?: string | null,
    reviewedAtIso?: string,
  ): ProjectLogEntry[] {
    if (entryIds.length === 0) return this.listActiveEntries(projectId)
    const idSet = new Set(entryIds)
    const nowIso = reviewedAtIso ?? new Date().toISOString()
    const all = this.listAllEntries()
    let touched = 0
    const nextList = all.map((entry) => {
      if (entry.deletedAt || entry.projectId !== projectId || !idSet.has(entry.id)) {
        return entry
      }
      touched += 1
      return {
        ...entry,
        lastReviewedAt: nowIso,
        // Estado e historial de edición intactos: revisar !== implementar ni editar contenido
        syncStatus: 'pending' as const,
      }
    })

    if (touched > 0) {
      writeJsonStrict(PROJECT_LOGS_STORAGE_KEY, nextList)
      appendHistoryEvent({
        projectId,
        type: 'entries_reviewed',
        summary: `Marcados ${touched} ${touched === 1 ? 'registro' : 'registros'} como revisados`,
        sessionId: sessionId ?? null,
        nowIso,
      })
    }

    return nextList.filter((e) => !e.deletedAt && e.projectId === projectId)
  },

  softDeleteEntry(id: string): ProjectLogEntry[] {
    const nowIso = new Date().toISOString()
    const all = this.listAllEntries()
    const nextList = all.map((entry) =>
      entry.id === id
        ? { ...entry, deletedAt: nowIso, syncStatus: 'pending' as const, updatedAt: nowIso }
        : entry,
    )
    writeJsonStrict(PROJECT_LOGS_STORAGE_KEY, nextList)
    return nextList.filter((e) => !e.deletedAt)
  },

  // ==========================================================================
  // Sesiones de desarrollo preparadas
  // ==========================================================================

  listAllSessions(): ProjectDevSessionRecord[] {
    return readJsonArray(PROJECT_SESSIONS_STORAGE_KEY, isValidDevSessionRecord)
  },

  listActiveSessions(projectId?: string): ProjectDevSessionRecord[] {
    return this.listAllSessions()
      .filter((s) => !s.deletedAt && (!projectId || s.projectId === projectId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  },

  recordDevSession(params: {
    projectId: string
    title: string
    format: ProjectDevSessionFormat
    scope: ProjectDevSessionScope
    objective?: string
    includedEntryIds: string[]
    markAsReviewed?: boolean
    idempotencyKey?: string
  }): ProjectDevSessionRecord {
    const all = this.listAllSessions()
    if (params.idempotencyKey) {
      const existing = all.find(
        (s) => !s.deletedAt && s.idempotencyKey === params.idempotencyKey,
      )
      if (existing) return existing
    }

    const nowIso = new Date().toISOString()
    const id = createId('psess')
    const uniqueEntryIds = Array.from(new Set(params.includedEntryIds))
    const session: ProjectDevSessionRecord = {
      id,
      projectId: params.projectId,
      title: params.title.trim() || 'Sesión de desarrollo',
      format: params.format,
      scope: params.scope,
      objective: params.objective?.trim() || undefined,
      includedEntryIds: uniqueEntryIds,
      markedReviewed: Boolean(params.markAsReviewed),
      idempotencyKey: params.idempotencyKey ?? `psess_idemp:${id}`,
      syncStatus: 'pending',
      lastSyncedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }

    writeJsonStrict(PROJECT_SESSIONS_STORAGE_KEY, [session, ...all])

    appendHistoryEvent({
      projectId: session.projectId,
      type: 'session_prepared',
      summary: `Sesión preparada (${session.format === 'chatgpt' ? 'ChatGPT' : 'Antigravity'}): ${session.title} · ${uniqueEntryIds.length} reg.`,
      sessionId: session.id,
      nowIso,
    })

    if (params.markAsReviewed && uniqueEntryIds.length > 0) {
      this.markEntriesReviewed(session.projectId, uniqueEntryIds, session.id, nowIso)
    }

    return session
  },

  // ==========================================================================
  // Conversión idempotente de registro de Bitácora a tarea operativa
  // ==========================================================================

  findExistingActiveLinkedTask(
    tasks: TaskItem[],
    entry: Pick<ProjectLogEntry, 'id' | 'linkedTaskId'>,
  ): TaskItem | null {
    const active = tasks.filter((t) => !t.deletedAt)
    if (entry.linkedTaskId) {
      const byLinkedId = active.find((t) => t.id === entry.linkedTaskId)
      if (byLinkedId) return byLinkedId
    }
    const byBackRef = active.find((t) => t.projectLogEntryId === entry.id)
    return byBackRef ?? null
  },

  convertEntryToTaskIdempotent(params: {
    entry: ProjectLogEntry
    existingTasks: TaskItem[]
    createTask: (input: TaskInput) => TaskItem
    linkTask: (entryId: string, taskId: string, taskTitle: string) => ProjectLogEntry | null
  }): { task: TaskItem; created: boolean } {
    // Releer la entrada fresca para detectar vínculos ya guardados en clics rápidos previos
    const latestEntry = this.getEntryById(params.entry.id) ?? params.entry
    const existing = this.findExistingActiveLinkedTask(params.existingTasks, latestEntry)
    if (existing) {
      if (latestEntry.linkedTaskId !== existing.id) {
        params.linkTask(latestEntry.id, existing.id, existing.title)
      }
      return { task: existing, created: false }
    }

    const mappedPriority: TaskPriority =
      latestEntry.priority === 'critica' || latestEntry.priority === 'alta'
        ? 'alta'
        : latestEntry.priority === 'baja'
          ? 'baja'
          : 'media'

    const created = params.createTask({
      title: latestEntry.title,
      description: latestEntry.description || undefined,
      priority: mappedPriority,
      projectId: latestEntry.projectId,
      projectLogEntryId: latestEntry.id,
    })
    params.linkTask(latestEntry.id, created.id, created.title)
    return { task: created, created: true }
  },

  // ==========================================================================
  // Historial de desarrollo
  // ==========================================================================

  listAllHistory(): ProjectHistoryEvent[] {
    return readJsonArray(PROJECT_HISTORY_STORAGE_KEY, isValidHistoryEvent)
  },

  listProjectHistory(projectId: string): ProjectHistoryEvent[] {
    return this.listAllHistory()
      .filter((h) => !h.deletedAt && h.projectId === projectId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  },

  getLastReviewDate(projectId: string): string | null {
    const sessions = this.listActiveSessions(projectId)
    const entries = this.listActiveEntries(projectId)
    let latest: string | null = sessions[0]?.createdAt ?? null
    for (const e of entries) {
      if (e.lastReviewedAt && (!latest || e.lastReviewedAt > latest)) {
        latest = e.lastReviewedAt
      }
    }
    return latest
  },
}
