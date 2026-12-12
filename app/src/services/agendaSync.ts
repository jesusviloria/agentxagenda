import { INITIAL_CALENDARS } from '../data/calendars'
import type {
  CalendarCategory,
  CalendarEventItem,
  EntitySyncQueueItem,
  InboxItem,
  SyncEntityType,
  TaskItem,
} from '../types/agenda'
import { buildBackupFile } from './backup'
import type { SessionEnsureResult } from './sessionLifecycle'
import { agendaStorage, SEEDED_EPOCH_ISO } from './storage'
import { ensureValidSupabaseSession, supabase } from './supabase'
import { syncTasksWithSupabase } from './taskSync'

interface SyncableRecord {
  id: string
  createdAt?: string
  updatedAt?: string
  deletedAt?: string | null
}

interface CalendarDbRow {
  id: string
  user_id: string
  name: string
  color: string
  visible: boolean
  is_default: boolean
  deleted_at: string | null
  created_at: string
  updated_at: string
}

interface EventDbRow {
  id: string
  user_id: string
  title: string
  date: string
  start_time: string
  end_time: string
  calendar_id: string | null
  reminder_minutes_before: number | null
  notes: string | null
  deleted_at: string | null
  created_at: string
  updated_at: string
}

interface InboxDbRow {
  id: string
  user_id: string
  content: string
  deleted_at: string | null
  created_at: string
  updated_at: string
}

function toTimestampMs(iso: string | undefined | null): number {
  if (!iso) return 0
  const parsed = Date.parse(iso)
  return Number.isNaN(parsed) ? 0 : parsed
}

function getEffectiveUpdatedAt(item: SyncableRecord, fallbackIso: string): string {
  return item.updatedAt || item.createdAt || fallbackIso
}

/**
 * Reconciliación pull-first genérica para calendarios, eventos e Inbox:
 * - Solo sube registros inexistentes en remoto o estrictamente más recientes localmente.
 * - Respeta deletedAt remoto y evita resucitar registros eliminados desde otro dispositivo.
 */
export function reconcileEntityRecords<T extends SyncableRecord>(
  localItems: T[],
  remoteItems: T[],
  fallbackIso: string = SEEDED_EPOCH_ISO,
): { mergedActive: T[]; itemsToUpload: T[] } {
  const localMap = new Map<string, T>()
  for (const item of localItems) {
    localMap.set(item.id, item)
  }

  const remoteMap = new Map<string, T>()
  for (const item of remoteItems) {
    remoteMap.set(item.id, item)
  }

  const mergedMap = new Map<string, T>()
  const itemsToUpload: T[] = []
  const allIds = new Set<string>([...localMap.keys(), ...remoteMap.keys()])

  for (const id of allIds) {
    const localItem = localMap.get(id)
    const remoteItem = remoteMap.get(id)

    if (localItem && !remoteItem) {
      const normalized = {
        ...localItem,
        updatedAt: getEffectiveUpdatedAt(localItem, fallbackIso),
      }
      mergedMap.set(id, normalized)
      itemsToUpload.push(normalized)
      continue
    }

    if (!localItem && remoteItem) {
      mergedMap.set(id, remoteItem)
      continue
    }

    if (localItem && remoteItem) {
      const localTs = toTimestampMs(getEffectiveUpdatedAt(localItem, fallbackIso))
      const remoteTs = toTimestampMs(getEffectiveUpdatedAt(remoteItem, fallbackIso))

      if (localTs > remoteTs) {
        const normalized = {
          ...localItem,
          updatedAt: getEffectiveUpdatedAt(localItem, fallbackIso),
        }
        mergedMap.set(id, normalized)
        itemsToUpload.push(normalized)
      } else {
        mergedMap.set(id, remoteItem)
      }
    }
  }

  const mergedActive = Array.from(mergedMap.values()).filter((item) => !item.deletedAt)
  return { mergedActive, itemsToUpload }
}

/**
 * Preserva mutaciones locales de una entidad realizadas mientras la sincronización estaba en vuelo.
 */
export function applyInFlightEntityChanges<T extends SyncableRecord>(
  syncedActive: T[],
  liveLocal: T[],
  remainingQueue: EntitySyncQueueItem[],
  entity: SyncEntityType,
): T[] {
  const relevant = remainingQueue.filter((item) => item.entity === entity)
  if (relevant.length === 0) return syncedActive

  const mergedMap = new Map<string, T>()
  for (const item of syncedActive) {
    mergedMap.set(item.id, item)
  }

  const liveMap = new Map<string, T>()
  for (const item of liveLocal) {
    liveMap.set(item.id, item)
  }

  for (const queued of relevant) {
    const liveItem = liveMap.get(queued.id)
    if (!liveItem) continue
    const syncedItem = mergedMap.get(queued.id)
    const liveTs = toTimestampMs(getEffectiveUpdatedAt(liveItem, SEEDED_EPOCH_ISO))
    const syncedTs = syncedItem
      ? toTimestampMs(getEffectiveUpdatedAt(syncedItem, SEEDED_EPOCH_ISO))
      : -1

    if (!syncedItem || liveTs >= syncedTs) {
      mergedMap.set(queued.id, liveItem)
    }
  }

  return Array.from(mergedMap.values())
}

export function enqueueEntitySyncMutations(
  mutations: Array<{
    entity: SyncEntityType
    id: string
    action: 'upsert' | 'delete'
    updatedAt: string
  }>,
): EntitySyncQueueItem[] {
  if (mutations.length === 0) return agendaStorage.loadEntitySyncQueue()

  const map = new Map<string, EntitySyncQueueItem>()
  for (const item of agendaStorage.loadEntitySyncQueue()) {
    map.set(`${item.entity}::${item.id}`, item)
  }

  for (const m of mutations) {
    map.set(`${m.entity}::${m.id}`, {
      entity: m.entity,
      id: m.id,
      action: m.action,
      updatedAt: m.updatedAt,
    })
  }

  const next = Array.from(map.values())
  agendaStorage.saveEntitySyncQueue(next)
  return next
}

function calendarToDbRow(cal: CalendarCategory, userId: string): CalendarDbRow {
  const updatedAt = cal.updatedAt || cal.createdAt || SEEDED_EPOCH_ISO
  return {
    id: cal.id,
    user_id: userId,
    name: cal.name,
    color: cal.color,
    visible: Boolean(cal.visible),
    is_default: Boolean(cal.isDefault),
    deleted_at: cal.deletedAt ?? null,
    created_at: cal.createdAt || updatedAt,
    updated_at: updatedAt,
  }
}

function dbRowToCalendar(row: CalendarDbRow): CalendarCategory {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    visible: Boolean(row.visible),
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  }
}

function eventToDbRow(evt: CalendarEventItem, userId: string): EventDbRow {
  const updatedAt = evt.updatedAt || evt.createdAt || new Date().toISOString()
  return {
    id: evt.id,
    user_id: userId,
    title: evt.title,
    date: evt.date,
    start_time: evt.startTime,
    end_time: evt.endTime,
    calendar_id: evt.calendarId ?? null,
    reminder_minutes_before: evt.reminderMinutesBefore ?? null,
    notes: evt.notes?.trim() ? evt.notes.trim() : null,
    deleted_at: evt.deletedAt ?? null,
    created_at: evt.createdAt,
    updated_at: updatedAt,
  }
}

function dbRowToEvent(row: EventDbRow): CalendarEventItem {
  return {
    id: row.id,
    title: row.title,
    date: row.date,
    startTime: row.start_time,
    endTime: row.end_time,
    calendarId: row.calendar_id ?? undefined,
    reminderMinutesBefore: row.reminder_minutes_before ?? null,
    notes: row.notes ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  }
}

function inboxToDbRow(item: InboxItem, userId: string): InboxDbRow {
  const updatedAt = item.updatedAt || item.createdAt || new Date().toISOString()
  return {
    id: item.id,
    user_id: userId,
    content: item.content,
    deleted_at: item.deletedAt ?? null,
    created_at: item.createdAt,
    updated_at: updatedAt,
  }
}

function dbRowToInbox(row: InboxDbRow): InboxItem {
  return {
    id: row.id,
    content: row.content,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  }
}

export interface LocalAgendaSnapshot {
  tasks: TaskItem[]
  calendars: CalendarCategory[]
  events: CalendarEventItem[]
  inbox: InboxItem[]
}

export interface FullAgendaSyncResult {
  ok: boolean
  tasks: TaskItem[]
  calendars: CalendarCategory[]
  events: CalendarEventItem[]
  inbox: InboxItem[]
  remainingPendingCount: number
  createdPreSyncBackup: boolean
  errorMessage?: string
}

/**
 * Crea una copia de seguridad automática local ANTES de la primera sincronización en la nube
 * para un usuario si existen datos locales previos (nunca incluye tokens ni secretos).
 */
function ensurePreMigrationLocalBackup(
  userId: string,
  snapshot: LocalAgendaSnapshot,
): boolean {
  if (agendaStorage.hasUserCompletedInitialSync(userId)) return false

  const hasExistingLocalData =
    snapshot.tasks.some((t) => !t.deletedAt) ||
    snapshot.events.some((e) => !e.deletedAt) ||
    snapshot.inbox.some((i) => !i.deletedAt)

  if (!hasExistingLocalData) return false

  const backup = buildBackupFile()
  agendaStorage.savePreSyncBackup(JSON.stringify(backup))
  return true
}

/**
 * Sincroniza de forma segura y pull-first todas las colecciones multidispositivo
 * (calendarios, tareas + recurrencias, eventos e Inbox) con Supabase.
 */
export async function syncAllAgendaEntitiesWithSupabase(
  snapshot: LocalAgendaSnapshot,
  userId: string,
  getLiveSnapshot: () => LocalAgendaSnapshot = () => snapshot,
  options?: { ensureSession?: () => Promise<SessionEnsureResult> },
): Promise<FullAgendaSyncResult> {
  if (!supabase) {
    const live = getLiveSnapshot()
    return {
      ok: false,
      ...live,
      remainingPendingCount:
        agendaStorage.loadTaskSyncQueue().length + agendaStorage.loadEntitySyncQueue().length,
      createdPreSyncBackup: false,
      errorMessage: 'Supabase no está configurado.',
    }
  }

  // Coordinar con la renovación single-flight de sesión antes de lanzar peticiones protegidas.
  // Si ya hay una renovación en curso (al volver del segundo plano), reutiliza ese proceso.
  const ensureSessionFn =
    options?.ensureSession ?? (() => ensureValidSupabaseSession('agenda_sync'))
  const sessionCheck = await ensureSessionFn()
  if (!sessionCheck.accessToken) {
    const live = getLiveSnapshot()
    const isRevokedOrMissing =
      sessionCheck.status === 'revoked' || sessionCheck.status === 'no_session'
    return {
      ok: false,
      ...live,
      remainingPendingCount:
        agendaStorage.loadTaskSyncQueue().length + agendaStorage.loadEntitySyncQueue().length,
      createdPreSyncBackup: false,
      errorMessage: isRevokedOrMissing
        ? (sessionCheck.message ?? 'Tu sesión expiró. Inicia sesión nuevamente para sincronizar.')
        : (sessionCheck.message ??
          'Esperando reconexión para renovar la sesión. Tus cambios siguen guardados en local.'),
    }
  }

  const createdPreSyncBackup = ensurePreMigrationLocalBackup(userId, snapshot)
  const snapshotEntityQueue = agendaStorage.loadEntitySyncQueue()

  try {
    // 1. Tareas + recurrencias + excepciones (pull-first + in-flight preservation)
    const taskResult = await syncTasksWithSupabase(
      snapshot.tasks,
      userId,
      () => getLiveSnapshot().tasks,
    )
    if (!taskResult.ok) {
      const live = getLiveSnapshot()
      return {
        ok: false,
        ...live,
        remainingPendingCount:
          taskResult.remainingQueueCount + agendaStorage.loadEntitySyncQueue().length,
        createdPreSyncBackup,
        errorMessage: taskResult.errorMessage,
      }
    }

    // 2. Pull remoto de calendarios, eventos e Inbox en paralelo (protegido por RLS)
    const [calRes, evtRes, inboxRes] = await Promise.all([
      supabase.from('agenda_calendars').select('*').eq('user_id', userId),
      supabase.from('agenda_events').select('*').eq('user_id', userId),
      supabase.from('agenda_inbox_items').select('*').eq('user_id', userId),
    ])

    const firstFetchError = calRes.error || evtRes.error || inboxRes.error
    if (firstFetchError) {
      const live = getLiveSnapshot()
      return {
        ok: false,
        ...live,
        tasks: taskResult.mergedTasks,
        remainingPendingCount:
          taskResult.remainingQueueCount + agendaStorage.loadEntitySyncQueue().length,
        createdPreSyncBackup,
        errorMessage: firstFetchError.message,
      }
    }

    const remoteCalendars = ((calRes.data ?? []) as CalendarDbRow[]).map(dbRowToCalendar)
    const remoteEvents = ((evtRes.data ?? []) as EventDbRow[]).map(dbRowToEvent)
    const remoteInbox = ((inboxRes.data ?? []) as InboxDbRow[]).map(dbRowToInbox)

    // 3. Reconciliar calendarios, eventos e Inbox (pull-first por updatedAt)
    const calRec = reconcileEntityRecords(snapshot.calendars, remoteCalendars, SEEDED_EPOCH_ISO)
    const evtRec = reconcileEntityRecords(
      snapshot.events,
      remoteEvents,
      new Date().toISOString(),
    )
    const inboxRec = reconcileEntityRecords(
      snapshot.inbox,
      remoteInbox,
      new Date().toISOString(),
    )

    // 4. Push selectivo únicamente de elementos nuevos o estrictamente más recientes localmente
    const pushOps: Array<PromiseLike<{ error: { message: string } | null }>> = []

    if (calRec.itemsToUpload.length > 0) {
      pushOps.push(
        supabase
          .from('agenda_calendars')
          .upsert(
            calRec.itemsToUpload.map((c) => calendarToDbRow(c, userId)),
            { onConflict: 'user_id,id' },
          ),
      )
    }

    if (evtRec.itemsToUpload.length > 0) {
      pushOps.push(
        supabase
          .from('agenda_events')
          .upsert(
            evtRec.itemsToUpload.map((e) => eventToDbRow(e, userId)),
            { onConflict: 'user_id,id' },
          ),
      )
    }

    if (inboxRec.itemsToUpload.length > 0) {
      pushOps.push(
        supabase
          .from('agenda_inbox_items')
          .upsert(
            inboxRec.itemsToUpload.map((i) => inboxToDbRow(i, userId)),
            { onConflict: 'user_id,id' },
          ),
      )
    }

    if (pushOps.length > 0) {
      const pushResults = await Promise.all(pushOps)
      const pushError = pushResults.find((r) => r.error)?.error
      if (pushError) {
        const live = getLiveSnapshot()
        return {
          ok: false,
          ...live,
          tasks: taskResult.mergedTasks,
          remainingPendingCount:
            taskResult.remainingQueueCount + agendaStorage.loadEntitySyncQueue().length,
          createdPreSyncBackup,
          errorMessage: pushError.message,
        }
      }
    }

    // 5. Limpiar de la cola solo las mutaciones ya cubiertas por esta instantánea
    const syncedSnapshotMap = new Map<string, string>()
    for (const item of snapshotEntityQueue) {
      syncedSnapshotMap.set(`${item.entity}::${item.id}`, item.updatedAt)
    }
    const latestEntityQueue = agendaStorage.loadEntitySyncQueue()
    const remainingEntityQueue = latestEntityQueue.filter((item) => {
      const syncedAt = syncedSnapshotMap.get(`${item.entity}::${item.id}`)
      if (!syncedAt) return true
      return toTimestampMs(item.updatedAt) > toTimestampMs(syncedAt)
    })
    agendaStorage.saveEntitySyncQueue(remainingEntityQueue)

    // 6. Preservar ediciones en vuelo ocurridas durante la llamada de red
    const live = getLiveSnapshot()
    let finalCalendars = applyInFlightEntityChanges(
      calRec.mergedActive,
      live.calendars,
      remainingEntityQueue,
      'calendar',
    )
    if (finalCalendars.filter((c) => !c.deletedAt).length === 0) {
      finalCalendars = [
        { ...INITIAL_CALENDARS[0], createdAt: SEEDED_EPOCH_ISO, updatedAt: SEEDED_EPOCH_ISO },
      ]
    }
    const finalEvents = applyInFlightEntityChanges(
      evtRec.mergedActive,
      live.events,
      remainingEntityQueue,
      'event',
    )
    const finalInbox = applyInFlightEntityChanges(
      inboxRec.mergedActive,
      live.inbox,
      remainingEntityQueue,
      'inbox',
    )

    agendaStorage.saveCalendars(finalCalendars)
    agendaStorage.saveEvents(finalEvents)
    agendaStorage.saveInbox(finalInbox)
    agendaStorage.markUserCompletedInitialSync(userId)

    return {
      ok: true,
      tasks: taskResult.mergedTasks,
      calendars: finalCalendars,
      events: finalEvents,
      inbox: finalInbox,
      remainingPendingCount: taskResult.remainingQueueCount + remainingEntityQueue.length,
      createdPreSyncBackup,
    }
  } catch (err) {
    const live = getLiveSnapshot()
    return {
      ok: false,
      ...live,
      remainingPendingCount:
        agendaStorage.loadTaskSyncQueue().length + agendaStorage.loadEntitySyncQueue().length,
      createdPreSyncBackup,
      errorMessage: err instanceof Error ? err.message : 'Error de red al sincronizar agenda.',
    }
  }
}
