import type {
  FinanceAccount,
  FinanceBackupFile,
  FinanceMovementItem,
  FinanceOutboxItem,
  FinanceSyncEntityType,
  TitheObligationItem,
} from '../../types/agenda'

export const FINANCE_OUTBOX_STORAGE_KEY = 'agenda_agentx_finance_outbox_v1'
const OUTBOX_SCHEMA_VERSION_KEY = 'agenda_agentx_finance_outbox_schema_version'
const CURRENT_OUTBOX_SCHEMA_VERSION = '1'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidOutboxItem(value: unknown): value is FinanceOutboxItem {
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
    entityValid &&
    typeof value.entityId === 'string' &&
    actionValid &&
    typeof value.payloadUpdatedAt === 'string' &&
    statusValid &&
    typeof value.attempts === 'number' &&
    Number.isFinite(value.attempts) &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string'
  )
}

function readOutboxRaw(): FinanceOutboxItem[] {
  try {
    const raw = window.localStorage.getItem(FINANCE_OUTBOX_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    return parsed.filter((item): item is FinanceOutboxItem => {
      if (!isValidOutboxItem(item) || seen.has(item.idempotencyKey)) return false
      seen.add(item.idempotencyKey)
      return true
    })
  } catch {
    return []
  }
}

function writeOutboxRaw(items: FinanceOutboxItem[]): void {
  try {
    window.localStorage.setItem(OUTBOX_SCHEMA_VERSION_KEY, CURRENT_OUTBOX_SCHEMA_VERSION)
    window.localStorage.setItem(FINANCE_OUTBOX_STORAGE_KEY, JSON.stringify(items))
  } catch {
    // Ignorar errores de cuota
  }
}

/**
 * Crea una clave idempotente determinista para evitar que un reintento cree un duplicado.
 */
export function buildFinanceIdempotencyKey(
  entityType: FinanceSyncEntityType,
  entityId: string,
  action: 'upsert' | 'delete' = 'upsert',
): string {
  return `fin_sync:${entityType}:${entityId}:${action}`
}

/**
 * Regla de resolución de conflictos preparada para la futura sincronización con Supabase:
 * nunca permite que una respuesta remota antigua sobrescriba cambios locales más recientes.
 */
export function shouldApplyRemoteFinanceRecord<
  T extends { updatedAt: string; syncStatus?: string },
>(local: T | null | undefined, remote: { updatedAt: string }): boolean {
  if (!local) return true
  const localTs = Date.parse(local.updatedAt)
  const remoteTs = Date.parse(remote.updatedAt)
  if (!Number.isFinite(remoteTs)) return false
  if (!Number.isFinite(localTs)) return true
  if (local.syncStatus === 'pending' && localTs >= remoteTs) {
    return false
  }
  return remoteTs > localTs
}

export const financeSyncQueue = {
  listAll(): FinanceOutboxItem[] {
    return readOutboxRaw()
  },

  listPending(): FinanceOutboxItem[] {
    return readOutboxRaw().filter((i) => i.syncStatus !== 'synced')
  },

  /**
   * Encola una operación financiera con deduplicación estricta por `idempotencyKey`.
   * Si ya existe una entrada para la misma entidad/operación, conserva el timestamp más reciente.
   */
  enqueue(params: {
    entityType: FinanceSyncEntityType
    entityId: string
    action: 'upsert' | 'delete'
    payloadUpdatedAt: string
    idempotencyKey?: string
  }): FinanceOutboxItem {
    const nowIso = new Date().toISOString()
    const key =
      params.idempotencyKey ||
      buildFinanceIdempotencyKey(params.entityType, params.entityId, params.action)
    const all = readOutboxRaw()
    const existingIndex = all.findIndex((i) => i.idempotencyKey === key)

    if (existingIndex >= 0) {
      const existing = all[existingIndex]
      const existingTs = Date.parse(existing.payloadUpdatedAt)
      const incomingTs = Date.parse(params.payloadUpdatedAt)
      const newerPayloadUpdatedAt =
        Number.isFinite(incomingTs) && (!Number.isFinite(existingTs) || incomingTs >= existingTs)
          ? params.payloadUpdatedAt
          : existing.payloadUpdatedAt

      const updated: FinanceOutboxItem = {
        ...existing,
        payloadUpdatedAt: newerPayloadUpdatedAt,
        syncStatus: 'pending',
        lastError: null,
        updatedAt: nowIso,
      }
      const next = [...all]
      next[existingIndex] = updated
      writeOutboxRaw(next)
      return updated
    }

    const created: FinanceOutboxItem = {
      idempotencyKey: key,
      entityType: params.entityType,
      entityId: params.entityId,
      action: params.action,
      payloadUpdatedAt: params.payloadUpdatedAt,
      syncStatus: 'pending',
      attempts: 0,
      lastError: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    }
    writeOutboxRaw([created, ...all])
    return created
  },
}

/**
 * Construye el respaldo financiero completo en JSON conservando cuentas, movimientos
 * (incluidos borrados lógicos y reversiones), obligaciones de diezmo y outbox de sincronización.
 */
export function buildFinanceBackupPayload(params: {
  accounts: FinanceAccount[]
  movements: FinanceMovementItem[]
  titheObligations: TitheObligationItem[]
  outbox?: FinanceOutboxItem[]
}): FinanceBackupFile {
  return {
    app: 'Agenda AGENTX',
    module: 'finance',
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    storageKeys: {
      accounts: 'agenda_agentx_finance_accounts_v1',
      movements: 'agenda_agentx_finance_v1',
      titheObligations: 'agenda_agentx_tithe_obligations_v1',
      outbox: FINANCE_OUTBOX_STORAGE_KEY,
    },
    data: {
      accounts: params.accounts,
      movements: params.movements,
      titheObligations: params.titheObligations,
      outbox: params.outbox ?? financeSyncQueue.listAll(),
    },
  }
}

export function validateFinanceBackupJson(rawText: string):
  | {
      ok: true
      backup: FinanceBackupFile
      summary: {
        accountsCount: number
        movementsCount: number
        titheObligationsCount: number
        pendingOutboxCount: number
      }
    }
  | { ok: false; error: string } {
  try {
    const parsed: unknown = JSON.parse(rawText)
    if (!isRecord(parsed)) {
      return { ok: false, error: 'El archivo no contiene un objeto JSON válido.' }
    }
    if (parsed.app !== 'Agenda AGENTX' || parsed.module !== 'finance') {
      return { ok: false, error: 'El archivo no corresponde a un respaldo de Finanzas AGENTX.' }
    }
    if (!isRecord(parsed.data)) {
      return { ok: false, error: 'Falta la sección de datos del respaldo financiero.' }
    }
    const { accounts, movements, titheObligations, outbox } = parsed.data
    if (!Array.isArray(accounts) || !Array.isArray(movements) || !Array.isArray(titheObligations)) {
      return { ok: false, error: 'Estructura incompleta en cuentas, movimientos o diezmos.' }
    }
    const safeOutbox = Array.isArray(outbox) ? (outbox as FinanceOutboxItem[]) : []
    const backup = parsed as unknown as FinanceBackupFile
    return {
      ok: true,
      backup,
      summary: {
        accountsCount: accounts.length,
        movementsCount: movements.length,
        titheObligationsCount: titheObligations.length,
        pendingOutboxCount: safeOutbox.filter((i) => i.syncStatus !== 'synced').length,
      },
    }
  } catch {
    return { ok: false, error: 'No se pudo leer el JSON del respaldo financiero.' }
  }
}

export function downloadFinanceBackupJson(backup: FinanceBackupFile, dateKey: string): string {
  const filename = `agentx-finanzas-respaldo-${dateKey}.json`
  const json = JSON.stringify(backup, null, 2)
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
  return filename
}
