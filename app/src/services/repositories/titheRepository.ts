import type {
  FinanceMovementItem,
  TitheObligationAllocation,
  TitheObligationItem,
  TitheObligationOrigin,
  TitheObligationProgress,
  TitheSettlementAllocation,
  TitheSummary,
} from '../../types/agenda'
import { financeSyncQueue } from './financeSyncQueue'

const TITHE_STORAGE_KEY = 'agenda_agentx_tithe_obligations_v1'
const SCHEMA_VERSION_KEY = 'agenda_agentx_tithe_schema_version'
const CURRENT_SCHEMA_VERSION = '1'

function createOpeningObligationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tithe_open_${crypto.randomUUID()}`
  }
  return `tithe_open_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function resolveTitheObligationOrigin(
  obl: Pick<TitheObligationItem, 'origin' | 'sourceMovementId'>,
): TitheObligationOrigin {
  if (obl.origin === 'opening_balance' || obl.sourceMovementId === null) {
    return 'opening_balance'
  }
  return 'income'
}

export interface CreateOpeningTitheInput {
  amount: number
  date: string
  description: string
  periodLabel?: string
  notes?: string
  idempotencyKey?: string
}

export interface UpdateOpeningTithePatch {
  amount?: number
  date?: string
  description?: string
  periodLabel?: string
  notes?: string
}

function isValidObligation(value: unknown): value is TitheObligationItem {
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
    (value.periodLabel === undefined || typeof value.periodLabel === 'string') &&
    (value.notes === undefined || typeof value.notes === 'string') &&
    (value.idempotencyKey === undefined ||
      value.idempotencyKey === null ||
      typeof value.idempotencyKey === 'string') &&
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
    const seenIdem = new Set<string>()
    const result: TitheObligationItem[] = []
    for (const item of parsed) {
      if (!isValidObligation(item) || seenIds.has(item.id)) {
        continue
      }
      if (item.sourceMovementId !== null && seenSources.has(item.sourceMovementId)) {
        continue
      }
      if (item.idempotencyKey && !item.deletedAt && seenIdem.has(item.idempotencyKey)) {
        continue
      }
      seenIds.add(item.id)
      if (item.sourceMovementId !== null) {
        seenSources.add(item.sourceMovementId)
      }
      if (item.idempotencyKey && !item.deletedAt) {
        seenIdem.add(item.idempotencyKey)
      }
      const origin = resolveTitheObligationOrigin(item)
      result.push({
        ...item,
        origin,
        sourceMovementId: origin === 'opening_balance' ? null : item.sourceMovementId,
        idempotencyKey: item.idempotencyKey ?? null,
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

export function isValidTitheAllocations(value: unknown): value is TitheSettlementAllocation[] {
  if (!Array.isArray(value)) return false
  for (const item of value) {
    if (!isRecord(item)) return false
    if (typeof item.obligationId !== 'string' || item.obligationId.trim().length === 0) {
      return false
    }
    if (
      typeof item.amount !== 'number' ||
      !Number.isFinite(item.amount) ||
      Math.round(item.amount) <= 0
    ) {
      return false
    }
    if (item.mode !== 'directed' && item.mode !== 'fifo') {
      return false
    }
  }
  return true
}

export function normalizeTitheAllocations(
  raw: TitheSettlementAllocation[] | undefined,
): TitheSettlementAllocation[] | undefined {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) return undefined
  return raw.map((item) => ({
    obligationId: item.obligationId.trim(),
    amount: Math.round(item.amount),
    mode: item.mode,
  }))
}

function compareActiveObligationsFifo(a: TitheObligationItem, b: TitheObligationItem): number {
  const origA = resolveTitheObligationOrigin(a) === 'opening_balance' ? 0 : 1
  const origB = resolveTitheObligationOrigin(b) === 'opening_balance' ? 0 : 1
  if (origA !== origB) return origA - origB
  return (
    a.date.localeCompare(b.date) ||
    a.createdAt.localeCompare(b.createdAt) ||
    a.id.localeCompare(b.id)
  )
}

function compareSettlementsChronological(a: FinanceMovementItem, b: FinanceMovementItem): number {
  return (
    a.date.localeCompare(b.date) ||
    a.createdAt.localeCompare(b.createdAt) ||
    a.id.localeCompare(b.id)
  )
}

export interface PlannedTitheSettlement {
  allocations: TitheSettlementAllocation[]
  targetObligationId: string | null
  targetObligationDesc: string | null
}

/**
 * Calcula y valida la distribución exacta e inmutable de un abono de diezmo
 * ANTES de persistir el movimiento `tithe_settlement`.
 * Garantiza:
 * - Suma exacta de asignaciones === monto del abono.
 * - Solo obligaciones existentes, activas y con saldo pendiente suficiente.
 * - Ninguna asignación excede el monto solicitado ni duplica obligaciones.
 */
export function planTitheSettlementAllocations(
  obligations: TitheObligationItem[],
  movements: FinanceMovementItem[],
  rawAmount: number,
  titheObligationId?: string | null,
): PlannedTitheSettlement {
  const amount = Math.round(Number(rawAmount))
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('El importe del abono debe ser mayor que cero.')
  }

  const summary = computeTitheSummary(obligations, movements)
  if (summary.pendingBalance <= 0) {
    throw new Error('No tienes obligaciones pendientes de diezmo por liquidar.')
  }
  if (amount > summary.pendingBalance) {
    throw new Error(
      `No puedes liquidar más de lo pendiente ($${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(summary.pendingBalance)}).`,
    )
  }

  const activeProgressById = new Map<string, TitheObligationProgress>()
  for (const progress of summary.obligationProgress) {
    if (!progress.obligation.deletedAt && progress.obligation.status === 'active') {
      activeProgressById.set(progress.obligation.id, progress)
    }
  }

  let allocations: TitheSettlementAllocation[] = []
  let targetObligationId: string | null = null
  let targetObligationDesc: string | null = null

  if (titheObligationId) {
    const cleanTargetId = titheObligationId.trim()
    const targetProgress = activeProgressById.get(cleanTargetId)
    if (!targetProgress) {
      throw new Error('La obligación de diezmo seleccionada no está disponible o fue revertida.')
    }
    if (targetProgress.pendingAmount <= 0) {
      throw new Error('La obligación seleccionada ya se encuentra completamente pagada.')
    }
    if (amount > targetProgress.pendingAmount) {
      throw new Error(
        `El abono ($${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(amount)}) supera el saldo pendiente de "${targetProgress.obligation.description}" ($${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(targetProgress.pendingAmount)}).`,
      )
    }
    targetObligationId = targetProgress.obligation.id
    targetObligationDesc = targetProgress.obligation.description
    allocations = [
      {
        obligationId: targetProgress.obligation.id,
        amount,
        mode: 'directed',
      },
    ]
  } else {
    const activeObligationsFifo = obligations
      .filter((o) => !o.deletedAt && o.status === 'active')
      .sort(compareActiveObligationsFifo)

    let remaining = amount
    for (const obl of activeObligationsFifo) {
      if (remaining <= 0) break
      const progress = activeProgressById.get(obl.id)
      if (!progress || progress.pendingAmount <= 0) continue
      const applied = Math.min(remaining, progress.pendingAmount)
      if (applied > 0) {
        allocations.push({
          obligationId: obl.id,
          amount: applied,
          mode: 'fifo',
        })
        remaining -= applied
      }
    }

    if (remaining !== 0) {
      throw new Error(
        'No hay saldo pendiente suficiente en las obligaciones activas para cubrir el importe solicitado.',
      )
    }
  }

  // Validaciones finales de invariante antes de persistir
  if (allocations.length === 0) {
    throw new Error('No se pudieron calcular asignaciones válidas para este abono.')
  }
  const seenOblIds = new Set<string>()
  let totalAllocated = 0
  for (const alloc of allocations) {
    if (alloc.amount <= 0 || !Number.isFinite(alloc.amount)) {
      throw new Error('Se detectó una asignación inválida con importe no positivo.')
    }
    if (seenOblIds.has(alloc.obligationId)) {
      throw new Error('Se detectó una asignación duplicada para la misma obligación.')
    }
    const progress = activeProgressById.get(alloc.obligationId)
    if (!progress || progress.pendingAmount < alloc.amount) {
      throw new Error('La asignación excede el saldo pendiente de la obligación destino.')
    }
    seenOblIds.add(alloc.obligationId)
    totalAllocated += alloc.amount
  }

  if (totalAllocated !== amount) {
    throw new Error(
      `Inconsistencia interna: la suma de asignaciones (${totalAllocated}) no coincide con el abono (${amount}).`,
    )
  }

  return {
    allocations,
    targetObligationId,
    targetObligationDesc,
  }
}

export type TitheRegularizationAmbiguityReason =
  | 'deterministic_fifo_reconstructed'
  | 'missing_or_reversed_directed_target'
  | 'insufficient_directed_target_remaining'
  | 'insufficient_active_obligations_for_fifo'

export interface TitheRegularizationAmbiguity {
  settlementId: string
  settlementDate: string
  settlementAmount: number
  reason: TitheRegularizationAmbiguityReason
  blocking: boolean
  message: string
  reconstructedAllocations?: TitheSettlementAllocation[]
  candidateObligationCount?: number
  matchedObligationAfterSettlementDate?: boolean
}

export interface HistoricalTitheRegularizationPlan {
  inspectedLegacyIds: string[]
  alreadyFrozenIds: string[]
  regularizedBySettlementId: Map<string, TitheSettlementAllocation[]>
  skippedAmbiguousIds: string[]
  ambiguities: TitheRegularizationAmbiguity[]
}

/**
 * Planifica de manera pura y determinista la regularización histórica de abonos
 * `tithe_settlement` activos que aún no tienen `titheAllocations`.
 * - Respeta intactas las asignaciones ya congeladas.
 * - Ignora movimientos eliminados o revertidos (nunca los reactiva).
 * - Nunca asigna a obligaciones inexistentes o revertidas.
 * - Documenta explícitamente cualquier ambigüedad en lugar de ocultarla.
 */
export function planHistoricalTitheRegularization(
  obligations: TitheObligationItem[],
  movements: FinanceMovementItem[],
): HistoricalTitheRegularizationPlan {
  const activeObligationsFifo = obligations
    .filter((o) => !o.deletedAt && o.status === 'active')
    .sort(compareActiveObligationsFifo)

  const activeOblById = new Map<string, TitheObligationItem>()
  const remainingByOblId = new Map<string, number>()
  for (const obl of activeObligationsFifo) {
    activeOblById.set(obl.id, obl)
    remainingByOblId.set(obl.id, obl.titheAmount)
  }

  const activeSettlementsAsc = movements
    .filter((m) => !m.deletedAt && m.type === 'tithe_settlement' && !m.reversedByMovementId)
    .slice()
    .sort(compareSettlementsChronological)

  const alreadyFrozenIds: string[] = []
  const legacyDirected: FinanceMovementItem[] = []
  const legacyFifo: FinanceMovementItem[] = []

  // Paso 1: Descontar primero las asignaciones YA congeladas (nunca modificarlas)
  for (const s of activeSettlementsAsc) {
    if (Array.isArray(s.titheAllocations) && s.titheAllocations.length > 0) {
      alreadyFrozenIds.push(s.id)
      let appliedForSettlement = 0
      for (const alloc of s.titheAllocations) {
        if (alloc.amount <= 0 || appliedForSettlement >= s.amount) continue
        const oblRemaining = remainingByOblId.get(alloc.obligationId)
        if (oblRemaining === undefined || oblRemaining <= 0) continue
        const applied = Math.min(
          Math.round(alloc.amount),
          oblRemaining,
          s.amount - appliedForSettlement,
        )
        if (applied > 0) {
          remainingByOblId.set(alloc.obligationId, oblRemaining - applied)
          appliedForSettlement += applied
        }
      }
    } else if (s.titheObligationId) {
      legacyDirected.push(s)
    } else {
      legacyFifo.push(s)
    }
  }

  const inspectedLegacyIds = [...legacyDirected, ...legacyFifo].map((s) => s.id)
  const regularizedBySettlementId = new Map<string, TitheSettlementAllocation[]>()
  const skippedAmbiguousIds: string[] = []
  const ambiguities: TitheRegularizationAmbiguity[] = []

  // Paso 2: Preservar destinos explícitos válidos de abonos dirigidos históricos
  for (const s of legacyDirected) {
    const targetId = s.titheObligationId!
    const targetObl = activeOblById.get(targetId)
    const oblRemaining = remainingByOblId.get(targetId)
    if (!targetObl || oblRemaining === undefined) {
      skippedAmbiguousIds.push(s.id)
      ambiguities.push({
        settlementId: s.id,
        settlementDate: s.date,
        settlementAmount: s.amount,
        reason: 'missing_or_reversed_directed_target',
        blocking: true,
        message: `El abono dirigido "${s.description}" (${s.id}) apunta a una obligación inexistente o revertida (${targetId}); no se reasignó a otra obligación.`,
      })
      continue
    }
    if (oblRemaining < s.amount) {
      skippedAmbiguousIds.push(s.id)
      ambiguities.push({
        settlementId: s.id,
        settlementDate: s.date,
        settlementAmount: s.amount,
        reason: 'insufficient_directed_target_remaining',
        blocking: true,
        message: `El abono dirigido "${s.description}" (${s.id}) por ${s.amount} excede el saldo restante (${oblRemaining}) de la obligación destino (${targetId}); no se alteró el movimiento.`,
      })
      continue
    }
    remainingByOblId.set(targetId, oblRemaining - s.amount)
    regularizedBySettlementId.set(s.id, [
      {
        obligationId: targetId,
        amount: s.amount,
        mode: 'directed',
      },
    ])
  }

  // Paso 3: Reconstruir abonos FIFO históricos de forma determinista
  for (const s of legacyFifo) {
    const candidates = activeObligationsFifo.filter(
      (obl) => (remainingByOblId.get(obl.id) ?? 0) > 0,
    )
    const totalAvailable = candidates.reduce(
      (sum, obl) => sum + (remainingByOblId.get(obl.id) ?? 0),
      0,
    )
    if (totalAvailable < s.amount) {
      skippedAmbiguousIds.push(s.id)
      ambiguities.push({
        settlementId: s.id,
        settlementDate: s.date,
        settlementAmount: s.amount,
        reason: 'insufficient_active_obligations_for_fifo',
        blocking: true,
        message: `No existe saldo suficiente en obligaciones activas (${totalAvailable}) para reconstruir el abono histórico FIFO "${s.description}" (${s.id}) por ${s.amount}; el movimiento se dejó sin modificar.`,
        candidateObligationCount: candidates.length,
      })
      continue
    }

    let remaining = s.amount
    const planned: TitheSettlementAllocation[] = []
    let matchedAfterDate = false

    for (const obl of candidates) {
      if (remaining <= 0) break
      const oblRemaining = remainingByOblId.get(obl.id) ?? 0
      if (oblRemaining <= 0) continue
      const applied = Math.min(remaining, oblRemaining)
      if (applied > 0) {
        planned.push({
          obligationId: obl.id,
          amount: applied,
          mode: 'fifo',
        })
        if (obl.date > s.date) {
          matchedAfterDate = true
        }
        remaining -= applied
      }
    }

    const sumPlanned = planned.reduce((acc, item) => acc + item.amount, 0)
    if (remaining !== 0 || sumPlanned !== s.amount || planned.length === 0) {
      skippedAmbiguousIds.push(s.id)
      ambiguities.push({
        settlementId: s.id,
        settlementDate: s.date,
        settlementAmount: s.amount,
        reason: 'insufficient_active_obligations_for_fifo',
        blocking: true,
        message: `La reconstrucción FIFO de "${s.description}" (${s.id}) no alcanzó el importe exacto (${sumPlanned}/${s.amount}); el movimiento se dejó sin modificar.`,
        candidateObligationCount: candidates.length,
      })
      continue
    }

    for (const alloc of planned) {
      remainingByOblId.set(
        alloc.obligationId,
        (remainingByOblId.get(alloc.obligationId) ?? 0) - alloc.amount,
      )
    }
    regularizedBySettlementId.set(s.id, planned)

    if (candidates.length > 1 || matchedAfterDate) {
      ambiguities.push({
        settlementId: s.id,
        settlementDate: s.date,
        settlementAmount: s.amount,
        reason: 'deterministic_fifo_reconstructed',
        blocking: false,
        message: matchedAfterDate
          ? `Abono histórico "${s.description}" (${s.id}) reconstruido deterministamente en orden FIFO con los datos disponibles, pero al menos una obligación asignada tiene fecha posterior a ${s.date}; esta reconstrucción no garantiza el orden histórico original.`
          : `Abono histórico "${s.description}" (${s.id}) reconstruido deterministamente en orden FIFO entre ${candidates.length} obligaciones candidatas disponibles; se congela para estabilidad futura sin presentarlo como certeza histórica.`,
        reconstructedAllocations: planned,
        candidateObligationCount: candidates.length,
        matchedObligationAfterSettlementDate: matchedAfterDate,
      })
    }
  }

  return {
    inspectedLegacyIds,
    alreadyFrozenIds,
    regularizedBySettlementId,
    skippedAmbiguousIds,
    ambiguities,
  }
}

/**
 * Calcula el estado consolidado de diezmo a partir de obligaciones activas
 * (anteriores a AGENTX y generadas por ingresos) y liquidaciones confirmadas (netas de reversiones).
 *
 * Reglas de asignación de abonos:
 * 1) Primero se aplican las asignaciones inmutables persistidas (`titheAllocations`); nunca se
 *    vuelven a distribuir dinámicamente ni se derraman a otras obligaciones.
 * 2) Luego se aplican abonos dirigidos legados sin `titheAllocations` (`titheObligationId` explícito);
 *    si su destino no existe o está revertido, NUNCA se convierten silenciosamente en FIFO.
 * 3) Por último, solo los abonos generales legados (sin `titheAllocations` ni `titheObligationId`)
 *    se distribuyen en orden FIFO determinista para mantener compatibilidad hacia atrás.
 */
export function computeTitheSummary(
  obligations: TitheObligationItem[],
  movements: FinanceMovementItem[],
): TitheSummary {
  const nonDeletedObligations = obligations
    .filter((o) => !o.deletedAt)
    .map((o) => ({ ...o, origin: resolveTitheObligationOrigin(o) }))

  const activeObligationsAsc = nonDeletedObligations
    .filter((o) => o.status === 'active')
    .sort(compareActiveObligationsFifo)

  const allSettlementsDesc = movements
    .filter((m) => !m.deletedAt && m.type === 'tithe_settlement')
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))

  const activeSettlementsAsc = allSettlementsDesc
    .filter((m) => !m.reversedByMovementId)
    .slice()
    .sort(compareSettlementsChronological)

  // Mapa de saldo restante y asignaciones por obligación activa
  const remainingByOblId = new Map<string, number>()
  const allocationsByOblId = new Map<string, TitheObligationAllocation[]>()
  for (const obl of activeObligationsAsc) {
    remainingByOblId.set(obl.id, obl.titheAmount)
    allocationsByOblId.set(obl.id, [])
  }

  const remainingBySettlement = new Map<string, number>()
  for (const s of activeSettlementsAsc) {
    remainingBySettlement.set(s.id, s.amount)
  }

  // Paso 1: Aplicar asignaciones inmutables persistidas (`titheAllocations`)
  for (const s of activeSettlementsAsc) {
    if (!Array.isArray(s.titheAllocations) || s.titheAllocations.length === 0) continue
    // Este movimiento ya está congelado: jamás entra a reconstrucción dinámica
    remainingBySettlement.set(s.id, 0)
    let appliedForSettlement = 0
    for (const alloc of s.titheAllocations) {
      if (alloc.amount <= 0 || appliedForSettlement >= s.amount) continue
      const oblRemaining = remainingByOblId.get(alloc.obligationId)
      if (oblRemaining === undefined || oblRemaining <= 0) continue
      const applied = Math.min(
        Math.round(alloc.amount),
        oblRemaining,
        s.amount - appliedForSettlement,
      )
      if (applied > 0) {
        remainingByOblId.set(alloc.obligationId, oblRemaining - applied)
        appliedForSettlement += applied
        allocationsByOblId.get(alloc.obligationId)?.push({
          settlementId: s.id,
          date: s.date,
          description: s.description,
          sourceAccountId: s.sourceAccountId ?? null,
          appliedAmount: applied,
          directed: alloc.mode === 'directed',
        })
      }
    }
  }

  // Paso 2: Aplicar abonos dirigidos legados (sin `titheAllocations`, con `titheObligationId` explícito)
  for (const s of activeSettlementsAsc) {
    if (Array.isArray(s.titheAllocations) && s.titheAllocations.length > 0) continue
    if (!s.titheObligationId) continue
    const sRemaining = remainingBySettlement.get(s.id) ?? 0
    // Un abono con destino explícito NUNCA debe derramar silenciosamente al Paso 3 FIFO
    remainingBySettlement.set(s.id, 0)
    if (sRemaining <= 0) continue
    const oblRemaining = remainingByOblId.get(s.titheObligationId)
    if (oblRemaining === undefined || oblRemaining <= 0) continue
    const applied = Math.min(sRemaining, oblRemaining)
    if (applied > 0) {
      remainingByOblId.set(s.titheObligationId, oblRemaining - applied)
      allocationsByOblId.get(s.titheObligationId)?.push({
        settlementId: s.id,
        date: s.date,
        description: s.description,
        sourceAccountId: s.sourceAccountId ?? null,
        appliedAmount: applied,
        directed: true,
      })
    }
  }

  // Paso 3: Compatibilidad histórica — solo abonos generales legados sin `titheAllocations` ni `titheObligationId`
  for (const s of activeSettlementsAsc) {
    if (Array.isArray(s.titheAllocations) && s.titheAllocations.length > 0) continue
    if (s.titheObligationId) continue
    let sRemaining = remainingBySettlement.get(s.id) ?? 0
    if (sRemaining <= 0) continue
    for (const obl of activeObligationsAsc) {
      if (sRemaining <= 0) break
      const oblRemaining = remainingByOblId.get(obl.id) ?? 0
      if (oblRemaining <= 0) continue
      const applied = Math.min(sRemaining, oblRemaining)
      remainingByOblId.set(obl.id, oblRemaining - applied)
      sRemaining -= applied
      allocationsByOblId.get(obl.id)?.push({
        settlementId: s.id,
        date: s.date,
        description: s.description,
        sourceAccountId: s.sourceAccountId ?? null,
        appliedAmount: applied,
        directed: false,
      })
    }
    remainingBySettlement.set(s.id, sRemaining)
  }

  let openingOriginalTotal = 0
  let openingSettledTotal = 0
  let incomeGeneratedTotal = 0
  let incomeSettledTotal = 0
  let paidOffObligationsCount = 0
  let pendingObligationsCount = 0

  const sortedForDisplay = [...nonDeletedObligations].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  )

  const obligationProgress: TitheObligationProgress[] = sortedForDisplay.map((obl) => {
    const origin = resolveTitheObligationOrigin(obl)
    const allocs = (allocationsByOblId.get(obl.id) ?? []).slice().sort((a, b) =>
      b.date.localeCompare(a.date),
    )
    const settledAmount =
      obl.status === 'active'
        ? allocs.reduce((sum, item) => sum + item.appliedAmount, 0)
        : 0
    const pendingAmount =
      obl.status === 'active' ? Math.max(0, obl.titheAmount - settledAmount) : 0
    const isPaidOff = obl.status === 'active' && pendingAmount === 0 && obl.titheAmount > 0

    if (obl.status === 'active') {
      if (origin === 'opening_balance') {
        openingOriginalTotal += obl.titheAmount
        openingSettledTotal += settledAmount
      } else {
        incomeGeneratedTotal += obl.titheAmount
        incomeSettledTotal += settledAmount
      }
      if (isPaidOff) paidOffObligationsCount += 1
      else if (pendingAmount > 0) pendingObligationsCount += 1
    }

    return {
      obligation: obl,
      origin,
      originalAmount: obl.titheAmount,
      settledAmount,
      pendingAmount,
      isPaidOff,
      allocations: allocs,
    }
  })

  const totalGenerated = openingOriginalTotal + incomeGeneratedTotal
  const totalSettled = openingSettledTotal + incomeSettledTotal

  return {
    totalGenerated,
    totalSettled,
    pendingBalance: Math.max(0, totalGenerated - totalSettled),
    openingOriginalTotal,
    openingSettledTotal,
    openingPendingTotal: Math.max(0, openingOriginalTotal - openingSettledTotal),
    incomeGeneratedTotal,
    incomeSettledTotal,
    incomePendingTotal: Math.max(0, incomeGeneratedTotal - incomeSettledTotal),
    activeObligationsCount: activeObligationsAsc.length,
    paidOffObligationsCount,
    pendingObligationsCount,
    settlementsCount: activeSettlementsAsc.length,
    obligations: sortedForDisplay,
    obligationProgress,
    settlements: allSettlementsDesc,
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

  getById(id: string): TitheObligationItem | null {
    return readObligationsRaw().find((o) => o.id === id && !o.deletedAt) ?? null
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
      origin: 'income',
      sourceMovementId: params.sourceMovementId,
      accountId: params.accountId,
      grossIncomeAmount: grossAmount,
      titheAmount,
      netIncomeAmount,
      date: params.date,
      description: params.description.trim(),
      idempotencyKey: `tithe_inc:${params.sourceMovementId}`,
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

  /**
   * Registra una obligación inicial de diezmos pendientes anteriores al uso de AGENTX Agenda.
   * - Permite múltiples obligaciones anteriores diferenciadas por concepto/período.
   * - NO crea ningún movimiento de ingreso ni modifica el saldo de ninguna cuenta.
   * - Protegida contra duplicados mediante `idempotencyKey`.
   */
  createOpeningObligation(input: CreateOpeningTitheInput): TitheObligationItem {
    const cleanDesc = input.description.trim()
    if (!cleanDesc) {
      throw new Error('Escribe una descripción o concepto para la obligación inicial de diezmo.')
    }
    const cleanAmount = Math.round(Number(input.amount))
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      throw new Error('Ingresa un monto pendiente mayor que cero.')
    }
    const cleanDate = input.date.trim()
    if (!cleanDate) {
      throw new Error('Selecciona la fecha desde la cual se reconoce la obligación.')
    }

    const all = readObligationsRaw()
    if (input.idempotencyKey) {
      const existing = all.find(
        (o) => !o.deletedAt && o.idempotencyKey === input.idempotencyKey,
      )
      if (existing) return existing
    }

    const nowIso = new Date().toISOString()
    const id = createOpeningObligationId()
    const created: TitheObligationItem = {
      id,
      origin: 'opening_balance',
      sourceMovementId: null,
      accountId: null,
      grossIncomeAmount: 0,
      titheAmount: cleanAmount,
      netIncomeAmount: 0,
      date: cleanDate,
      periodLabel: input.periodLabel?.trim() || undefined,
      description: cleanDesc,
      notes: input.notes?.trim() || undefined,
      idempotencyKey: input.idempotencyKey ?? `tithe_open_idemp:${id}`,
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
      idempotencyKey: input.idempotencyKey,
    })
    return created
  },

  /**
   * Actualiza metadatos de una obligación inicial anterior a AGENTX.
   * REGLA DE INTEGRIDAD: no permite modificar el monto original si ya tiene abonos aplicados.
   */
  updateOpeningObligation(
    id: string,
    patch: UpdateOpeningTithePatch,
    appliedSettledAmount: number,
  ): TitheObligationItem {
    const all = readObligationsRaw()
    const current = all.find((o) => o.id === id && !o.deletedAt)
    if (!current) {
      throw new Error('No se encontró la obligación de diezmo a editar.')
    }
    if (resolveTitheObligationOrigin(current) !== 'opening_balance') {
      throw new Error('Solo se pueden editar obligaciones iniciales anteriores a AGENTX.')
    }
    if (current.status !== 'active') {
      throw new Error('No se puede editar una obligación que ya fue revertida.')
    }

    let nextAmount = current.titheAmount
    if (patch.amount !== undefined) {
      const cleanAmount = Math.round(Number(patch.amount))
      if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
        throw new Error('El monto original debe ser mayor que cero.')
      }
      if (cleanAmount !== current.titheAmount && appliedSettledAmount > 0) {
        throw new Error(
          'No se puede modificar el monto original de una obligación que ya tiene abonos aplicados. Revierte los abonos primero si necesitas corregir el monto.',
        )
      }
      nextAmount = cleanAmount
    }

    const nextDesc =
      patch.description !== undefined ? patch.description.trim() : current.description
    if (!nextDesc) {
      throw new Error('La descripción de la obligación no puede quedar vacía.')
    }

    const nowIso = new Date().toISOString()
    const updated: TitheObligationItem = {
      ...current,
      titheAmount: nextAmount,
      description: nextDesc,
      date: patch.date !== undefined && patch.date.trim() ? patch.date.trim() : current.date,
      periodLabel:
        patch.periodLabel !== undefined
          ? patch.periodLabel.trim() || undefined
          : current.periodLabel,
      notes: patch.notes !== undefined ? patch.notes.trim() || undefined : current.notes,
      syncStatus: 'pending',
      updatedAt: nowIso,
    }

    writeObligationsRaw(all.map((o) => (o.id === id ? updated : o)))
    financeSyncQueue.enqueue({
      entityType: 'tithe_obligation',
      entityId: updated.id,
      action: 'upsert',
      payloadUpdatedAt: nowIso,
    })
    return updated
  },

  markReversedById(id: string): TitheObligationItem | null {
    const all = readObligationsRaw()
    const nowIso = new Date().toISOString()
    let updated: TitheObligationItem | null = null
    const next = all.map((o) => {
      if (o.id !== id || o.deletedAt) return o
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
