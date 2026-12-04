import type {
  FinanceMovementItem,
  TitheObligationItem,
  TitheSummary,
} from '../../types/agenda'
import { financeSyncQueue } from './financeSyncQueue'

const TITHE_STORAGE_KEY = 'agenda_agentx_tithe_obligations_v1'
const SCHEMA_VERSION_KEY = 'agenda_agentx_tithe_schema_version'
const CURRENT_SCHEMA_VERSION = '1'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isValidObligation(value: unknown): value is TitheObligationItem {
  if (!isRecord(value)) return false
  const statusValid = value.status === 'active' || value.status === 'reversed'
  return (
    typeof value.id === 'string' &&
    typeof value.sourceMovementId === 'string' &&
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
    (value.deletedAt === undefined || value.deletedAt === null || typeof value.deletedAt === 'string')
  )
}

function readObligationsRaw(): TitheObligationItem[] {
  try {
    const raw = window.localStorage.getItem(TITHE_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seenIds = new Set<string>()
    const seenSources = new Set<string>()
    const result: TitheObligationItem[] = []
    for (const item of parsed) {
      if (
        !isValidObligation(item) ||
        seenIds.has(item.id) ||
        seenSources.has(item.sourceMovementId)
      ) {
        continue
      }
      seenIds.add(item.id)
      seenSources.add(item.sourceMovementId)
      result.push({
        ...item,
        syncStatus: item.syncStatus ?? 'pending',
        lastSyncedAt: item.lastSyncedAt ?? null,
      })
    }
    return result
  } catch {
    return []
  }
}

function writeObligationsRaw(items: TitheObligationItem[]): void {
  try {
    window.localStorage.setItem(SCHEMA_VERSION_KEY, CURRENT_SCHEMA_VERSION)
    window.localStorage.setItem(TITHE_STORAGE_KEY, JSON.stringify(items))
  } catch {
    // Ignorar errores de cuota
  }
}

/**
 * Calcula con precisión entera en COP el 10% de diezmo y el 90% neto disponible,
 * garantizando siempre que titheAmount + netIncomeAmount === grossAmount.
 */
export function calculateTitheBreakdown(grossAmount: number): {
  grossAmount: number
  titheAmount: number
  netIncomeAmount: number
} {
  const cleanGross = Math.max(0, Math.round(Number(grossAmount) || 0))
  const titheAmount = Math.round(cleanGross * 0.1)
  const netIncomeAmount = cleanGross - titheAmount
  return {
    grossAmount: cleanGross,
    titheAmount,
    netIncomeAmount,
  }
}

/**
 * Calcula el estado consolidado de diezmo a partir de obligaciones activas
 * y liquidaciones confirmadas (netas de reversiones).
 */
export function computeTitheSummary(
  obligations: TitheObligationItem[],
  movements: FinanceMovementItem[],
): TitheSummary {
  const activeObligations = obligations
    .filter((o) => !o.deletedAt && o.status === 'active')
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))

  const allSettlements = movements
    .filter((m) => !m.deletedAt && m.type === 'tithe_settlement')
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))

  const activeSettlements = allSettlements.filter((m) => !m.reversedByMovementId)

  let totalGenerated = 0
  for (const obl of activeObligations) {
    totalGenerated += obl.titheAmount
  }

  let totalSettled = 0
  for (const settlement of activeSettlements) {
    totalSettled += settlement.amount
  }

  return {
    totalGenerated,
    totalSettled,
    pendingBalance: Math.max(0, totalGenerated - totalSettled),
    activeObligationsCount: activeObligations.length,
    settlementsCount: activeSettlements.length,
    obligations: obligations
      .filter((o) => !o.deletedAt)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
    settlements: allSettlements,
  }
}

export const titheRepository = {
  listAll(): TitheObligationItem[] {
    return readObligationsRaw()
  },

  listActive(): TitheObligationItem[] {
    return readObligationsRaw()
      .filter((o) => !o.deletedAt)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  },

  getBySourceMovementId(sourceMovementId: string): TitheObligationItem | null {
    return readObligationsRaw().find((o) => o.sourceMovementId === sourceMovementId) ?? null
  },

  /**
   * Crea una obligación de diezmo idempotente asociada al ID del ingreso origen.
   * Si ya existe para ese sourceMovementId, devuelve la existente sin duplicarla.
   */
  createForIncome(params: {
    sourceMovementId: string
    accountId: string | null
    grossIncomeAmount: number
    date: string
    description: string
  }): TitheObligationItem {
    const all = readObligationsRaw()
    const existing = all.find((o) => o.sourceMovementId === params.sourceMovementId)
    if (existing) return existing

    const nowIso = new Date().toISOString()
    const { grossAmount, titheAmount, netIncomeAmount } = calculateTitheBreakdown(
      params.grossIncomeAmount,
    )
    const created: TitheObligationItem = {
      id: `tithe_obl_${params.sourceMovementId}`,
      sourceMovementId: params.sourceMovementId,
      accountId: params.accountId,
      grossIncomeAmount: grossAmount,
      titheAmount,
      netIncomeAmount,
      date: params.date,
      description: params.description.trim(),
      status: 'active',
      syncStatus: 'pending',
      lastSyncedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }
    writeObligationsRaw([created, ...all])
    financeSyncQueue.enqueue({
      entityType: 'tithe_obligation',
      entityId: created.id,
      action: 'upsert',
      payloadUpdatedAt: nowIso,
    })
    return created
  },

  markReversedBySourceMovementId(sourceMovementId: string): TitheObligationItem | null {
    const all = readObligationsRaw()
    const nowIso = new Date().toISOString()
    let updated: TitheObligationItem | null = null
    const next = all.map((o) => {
      if (o.sourceMovementId !== sourceMovementId) return o
      updated = {
        ...o,
        status: 'reversed',
        syncStatus: 'pending',
        updatedAt: nowIso,
      }
      return updated
    })
    if (updated) {
      writeObligationsRaw(next)
      const obl = updated as TitheObligationItem
      financeSyncQueue.enqueue({
        entityType: 'tithe_obligation',
        entityId: obl.id,
        action: 'upsert',
        payloadUpdatedAt: nowIso,
      })
    }
    return updated
  },
}
