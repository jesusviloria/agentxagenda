import type {
  FinanceAccount,
  FinanceAccountInput,
  FinanceAccountSnapshot,
  FinanceDashboardOverview,
  FinanceMovementItem,
  FinanceMovementType,
  FinancePeriod,
  TitheObligationItem,
  TitheSummary,
} from '../../types/agenda'
import { addDays } from '../../utils/dateTime'
import {
  calculateGmfForOperation,
  financeAccountsRepository,
  isCreditAccountType,
  isLiquidAccountType,
  isValidGmfStatus,
  MAX_GMF_RATE,
  TITHE_ACCOUNT_ID,
} from './financeAccountsRepository'
import {
  buildFinanceBackupPayload,
  financeSyncQueue,
} from './financeSyncQueue'
import {
  calculateTitheBreakdown,
  computeTitheSummary,
  isValidTitheAllocations,
  normalizeTitheAllocations,
  planHistoricalTitheRegularization,
  planTitheSettlementAllocations,
  resolveTitheObligationOrigin,
  titheRepository,
  type CreateOpeningTitheInput,
  type TitheRegularizationAmbiguity,
  type UpdateOpeningTithePatch,
} from './titheRepository'

const FINANCE_STORAGE_KEY = 'agenda_agentx_finance_v1'
const SCHEMA_VERSION_KEY = 'agenda_agentx_finance_schema_version'
const CURRENT_SCHEMA_VERSION = '2'
const TITHE_REGULARIZATION_RECOVERY_KEY = 'agenda_agentx_tithe_regularization_recovery_v1'

export const INCOME_CATEGORIES = [
  'Honorarios / Clientes',
  'AGENTX',
  'Estudio Fotográfico',
  'Salario / Fijo',
  'Reembolso',
  'Otros ingresos',
]

export const EXPENSE_CATEGORIES = [
  'Alimentación',
  'Transporte',
  'Suscripciones e IA',
  'Equipos y operación',
  'Vivienda y servicios',
  'Salud y bienestar',
  'Educación',
  'Otros gastos',
]

export const FINANCE_PERIOD_LABELS: Record<FinancePeriod, string> = {
  this_month: 'Este mes',
  last_30_days: 'Últimos 30 días',
  this_year: 'Este año',
  all: 'Todo el historial',
}

export const FINANCE_MOVEMENT_TYPE_LABELS: Record<FinanceMovementType, string> = {
  income: 'Ingreso',
  expense: 'Gasto',
  transfer: 'Transferencia',
  credit_purchase: 'Compra con tarjeta',
  credit_payment: 'Pago de tarjeta',
  opening_balance: 'Saldo inicial',
  tithe_settlement: 'Liquidación de diezmo',
  reversal: 'Reversión',
}

function createMovementId(prefix = 'fin'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isValidMovementType(value: unknown): value is FinanceMovementType {
  return (
    value === 'income' ||
    value === 'expense' ||
    value === 'transfer' ||
    value === 'credit_purchase' ||
    value === 'credit_payment' ||
    value === 'opening_balance' ||
    value === 'tithe_settlement' ||
    value === 'reversal'
  )
}

function isValidMovement(value: unknown): value is FinanceMovementItem {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    isValidMovementType(value.type) &&
    typeof value.description === 'string' &&
    typeof value.amount === 'number' &&
    Number.isFinite(value.amount) &&
    value.amount >= 0 &&
    typeof value.category === 'string' &&
    typeof value.date === 'string' &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    (value.projectId === undefined || value.projectId === null || typeof value.projectId === 'string') &&
    (value.gmfAmount === undefined ||
      (typeof value.gmfAmount === 'number' && Number.isFinite(value.gmfAmount) && value.gmfAmount >= 0)) &&
    (value.gmfRateApplied === undefined ||
      (typeof value.gmfRateApplied === 'number' &&
        Number.isFinite(value.gmfRateApplied) &&
        value.gmfRateApplied >= 0 &&
        value.gmfRateApplied <= MAX_GMF_RATE)) &&
    (value.gmfStatusAtTime === undefined || isValidGmfStatus(value.gmfStatusAtTime)) &&
    (value.titheAllocations === undefined || isValidTitheAllocations(value.titheAllocations)) &&
    (value.notes === undefined || typeof value.notes === 'string') &&
    (value.deletedAt === undefined || value.deletedAt === null || typeof value.deletedAt === 'string')
  )
}

/**
 * Conserva todos los movimientos históricos guardados antes del sistema de cuentas,
 * marcándolos explícitamente como históricos sin cuenta asignada sin alterar importes.
 */
function normalizeMovement(raw: FinanceMovementItem): FinanceMovementItem {
  const hasAnyAccount = Boolean(
    raw.sourceAccountId || raw.destinationAccountId || raw.cardAccountId,
  )
  const isLegacyUnassigned =
    raw.isLegacyUnassigned !== undefined
      ? raw.isLegacyUnassigned
      : (raw.type === 'income' || raw.type === 'expense') && !hasAnyAccount

  const normalizedAllocations = normalizeTitheAllocations(raw.titheAllocations)

  return {
    ...raw,
    sourceAccountId: raw.sourceAccountId ?? null,
    destinationAccountId: raw.destinationAccountId ?? null,
    cardAccountId: raw.cardAccountId ?? null,
    projectId: raw.projectId ?? null,
    subjectToTithe: Boolean(raw.subjectToTithe),
    titheObligationId: raw.titheObligationId ?? null,
    ...(normalizedAllocations !== undefined ? { titheAllocations: normalizedAllocations } : {}),
    relatedMovementId: raw.relatedMovementId ?? null,
    reversesType: raw.reversesType ?? null,
    reversedByMovementId: raw.reversedByMovementId ?? null,
    transferGroupId: raw.transferGroupId ?? null,
    isLegacyUnassigned,
    gmfAmount:
      typeof raw.gmfAmount === 'number' && Number.isFinite(raw.gmfAmount) && raw.gmfAmount > 0
        ? Math.round(raw.gmfAmount)
        : 0,
    gmfRateApplied:
      typeof raw.gmfRateApplied === 'number' && Number.isFinite(raw.gmfRateApplied) && raw.gmfRateApplied > 0
        ? raw.gmfRateApplied
        : 0,
    gmfStatusAtTime: raw.gmfStatusAtTime,
    idempotencyKey: raw.idempotencyKey ?? null,
    syncStatus: raw.syncStatus ?? 'pending',
    lastSyncedAt: raw.lastSyncedAt ?? null,
    deletedAt: raw.deletedAt ?? null,
  }
}

function readMovementsRaw(): FinanceMovementItem[] {
  try {
    const raw = window.localStorage.getItem(FINANCE_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const result: FinanceMovementItem[] = []
    for (const item of parsed) {
      if (!isValidMovement(item) || seen.has(item.id)) continue
      seen.add(item.id)
      result.push(normalizeMovement(item))
    }
    return result
  } catch {
    return []
  }
}

function writeMovementsRaw(movements: FinanceMovementItem[]): void {
  try {
    window.localStorage.setItem(SCHEMA_VERSION_KEY, CURRENT_SCHEMA_VERSION)
    window.localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(movements))
  } catch {
    // Ignorar errores de cuota
  }
}

export function formatCurrencyCOP(amount: number): string {
  const absFormatted = new Intl.NumberFormat('es-CO', {
    maximumFractionDigits: 0,
  }).format(Math.round(Math.abs(amount)))
  return amount < 0 ? `-$${absFormatted}` : `$${absFormatted}`
}

/**
 * Calcula los saldos reales de todas las cuentas estrictamente a partir del libro de movimientos
 * y el estado consolidado del diezmo (sin valores duplicados ni inconsistentes).
 */
export function computeAccountSnapshots(
  accounts: FinanceAccount[],
  movements: FinanceMovementItem[],
  obligations: TitheObligationItem[],
): FinanceAccountSnapshot[] {
  const liquidBalances = new Map<string, number>()
  const creditUsedMap = new Map<string, number>()
  const hasOpeningMovement = new Set<string>()

  for (const acc of accounts) {
    liquidBalances.set(acc.id, 0)
    creditUsedMap.set(acc.id, 0)
  }

  const addLiquid = (accountId: string | null | undefined, delta: number) => {
    if (!accountId || !liquidBalances.has(accountId)) return
    liquidBalances.set(accountId, (liquidBalances.get(accountId) ?? 0) + delta)
  }

  const addCreditUsed = (cardId: string | null | undefined, delta: number) => {
    if (!cardId || !creditUsedMap.has(cardId)) return
    creditUsedMap.set(cardId, (creditUsedMap.get(cardId) ?? 0) + delta)
  }

  for (const m of movements) {
    if (m.deletedAt) continue
    const gmf =
      typeof m.gmfAmount === 'number' && Number.isFinite(m.gmfAmount) && m.gmfAmount > 0
        ? Math.round(m.gmfAmount)
        : 0

    switch (m.type) {
      case 'opening_balance':
        if (m.destinationAccountId) {
          addLiquid(m.destinationAccountId, m.amount)
          hasOpeningMovement.add(m.destinationAccountId)
        }
        if (m.cardAccountId) {
          addCreditUsed(m.cardAccountId, m.amount)
          hasOpeningMovement.add(m.cardAccountId)
        }
        break
      case 'income':
        addLiquid(m.destinationAccountId, m.amount)
        break
      case 'expense':
        addLiquid(m.sourceAccountId, -(m.amount + gmf))
        break
      case 'transfer':
        addLiquid(m.sourceAccountId, -(m.amount + gmf))
        addLiquid(m.destinationAccountId, m.amount)
        break
      case 'credit_purchase':
        addCreditUsed(m.cardAccountId, m.amount)
        break
      case 'credit_payment':
        addLiquid(m.sourceAccountId, -(m.amount + gmf))
        addCreditUsed(m.cardAccountId, -m.amount)
        break
      case 'tithe_settlement':
        addLiquid(m.sourceAccountId, -(m.amount + gmf))
        break
      case 'reversal':
        switch (m.reversesType) {
          case 'opening_balance':
            if (m.sourceAccountId) {
              addLiquid(m.sourceAccountId, -m.amount)
              hasOpeningMovement.add(m.sourceAccountId)
            }
            if (m.cardAccountId) {
              addCreditUsed(m.cardAccountId, -m.amount)
              hasOpeningMovement.add(m.cardAccountId)
            }
            break
          case 'income':
            addLiquid(m.sourceAccountId, -m.amount)
            break
          case 'expense':
            addLiquid(m.destinationAccountId, m.amount + gmf)
            break
          case 'transfer':
            addLiquid(m.sourceAccountId, -m.amount)
            addLiquid(m.destinationAccountId, m.amount + gmf)
            break
          case 'credit_purchase':
            addCreditUsed(m.cardAccountId, -m.amount)
            break
          case 'credit_payment':
            addLiquid(m.destinationAccountId, m.amount + gmf)
            addCreditUsed(m.cardAccountId, m.amount)
            break
          case 'tithe_settlement':
            addLiquid(m.destinationAccountId, m.amount + gmf)
            break
          default:
            break
        }
        break
    }
  }

  const titheSummary = computeTitheSummary(obligations, movements)

  return accounts.map((account) => {
    if (account.type === 'tithe') {
      return {
        ...account,
        currentBalance: titheSummary.pendingBalance,
        creditUsed: 0,
        creditAvailable: 0,
        creditUtilizationPercent: 0,
        pendingTithe: titheSummary.pendingBalance,
      }
    }

    if (account.type === 'credit') {
      let used = creditUsedMap.get(account.id) ?? 0
      if (!hasOpeningMovement.has(account.id) && account.openingBalance > 0) {
        used += account.openingBalance
      }
      const cleanUsed = Math.max(0, Math.round(used))
      const available = account.creditLimit - cleanUsed
      const utilization =
        account.creditLimit > 0 ? Math.round((cleanUsed / account.creditLimit) * 100) : 0

      return {
        ...account,
        creditUsed: cleanUsed,
        currentBalance: available,
        creditAvailable: available,
        creditUtilizationPercent: utilization,
        pendingTithe: 0,
      }
    }

    let liquidBalance = liquidBalances.get(account.id) ?? 0
    if (!hasOpeningMovement.has(account.id) && account.openingBalance > 0) {
      liquidBalance += account.openingBalance
    }
    const cleanLiquid = Math.round(liquidBalance)

    return {
      ...account,
      currentBalance: cleanLiquid,
      creditUsed: 0,
      creditAvailable: 0,
      creditUtilizationPercent: 0,
      pendingTithe: 0,
    }
  })
}

/**
 * Calcula el resumen patrimonial superior distinguiendo estrictamente:
 * - Dinero propio en cuentas líquidas (sin Diezmo ni cupos de crédito)
 * - Diezmo pendiente (obligación separada)
 * - Dinero disponible neto = cuentas líquidas - diezmo pendiente
 * - Deuda total de tarjetas y cupo disponible
 */
export function computeDashboardOverview(
  snapshots: FinanceAccountSnapshot[],
  titheSummary: TitheSummary,
): FinanceDashboardOverview {
  let totalLiquidAssets = 0
  let totalCreditDebt = 0
  let totalCreditAvailable = 0

  for (const acc of snapshots) {
    if (acc.deletedAt || !acc.isActive) continue
    if (isLiquidAccountType(acc.type)) {
      totalLiquidAssets += acc.currentBalance
    } else if (isCreditAccountType(acc.type)) {
      totalCreditDebt += acc.creditUsed
      totalCreditAvailable += Math.max(0, acc.creditAvailable)
    }
  }

  const tithePending = titheSummary.pendingBalance
  const netAvailableMoney = totalLiquidAssets - tithePending

  return {
    netAvailableMoney,
    totalLiquidAssets,
    totalCreditDebt,
    totalCreditAvailable,
    tithePending,
  }
}

export interface FinanceMovementFilterOptions {
  period: FinancePeriod
  todayKey: string
  accountId?: string | 'all' | 'unassigned'
  type?: FinanceMovementType | 'all'
  category?: string | 'all'
  projectId?: string | 'all' | 'none'
  dateFilter?: string
}

export function filterFinanceMovements(
  movements: FinanceMovementItem[],
  options: FinanceMovementFilterOptions,
): FinanceMovementItem[] {
  const {
    period,
    todayKey,
    accountId = 'all',
    type = 'all',
    category = 'all',
    projectId = 'all',
    dateFilter = '',
  } = options

  const monthPrefix = todayKey.slice(0, 7)
  const yearPrefix = todayKey.slice(0, 4)
  const last30Start = addDays(todayKey, -29)

  return movements
    .filter((m) => {
      if (m.deletedAt) return false

      if (dateFilter) {
        if (m.date !== dateFilter) return false
      } else {
        if (period === 'this_month' && !m.date.startsWith(monthPrefix)) return false
        if (period === 'this_year' && !m.date.startsWith(yearPrefix)) return false
        if (period === 'last_30_days' && (m.date < last30Start || m.date > todayKey)) {
          return false
        }
      }

      if (accountId === 'unassigned') {
        if (!m.isLegacyUnassigned) return false
      } else if (accountId !== 'all') {
        const matchesAccount =
          m.sourceAccountId === accountId ||
          m.destinationAccountId === accountId ||
          m.cardAccountId === accountId
        if (!matchesAccount) return false
      }

      if (type !== 'all' && m.type !== type) return false
      if (category !== 'all' && m.category !== category) return false
      if (projectId === 'none' && m.projectId) return false
      if (projectId !== 'all' && projectId !== 'none' && m.projectId !== projectId) {
        return false
      }
      return true
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
}

export interface CategoryBreakdownItem {
  category: string
  total: number
  percent: number
  count: number
}

export interface FinanceReportSummary {
  totalIncome: number
  totalExpense: number
  totalGmf: number
  balance: number
  titheGeneratedInPeriod: number
  netIncomeForPlanning: number
  incomeCount: number
  expenseCount: number
  expensesByCategory: CategoryBreakdownItem[]
}

/**
 * Reporte de ingresos, gastos, GMF y balance del período filtrado:
 * - Incluye ingresos confirmados (income)
 * - Incluye gastos ordinarios (expense) y compras con tarjeta (credit_purchase)
 * - Contabiliza el GMF del período por separado sin duplicarlo dentro del gasto ordinario
 * - Excluye saldos iniciales (opening_balance), transferencias (transfer), pagos de tarjeta (credit_payment)
 *   y liquidaciones de diezmo (tithe_settlement) para evitar cualquier doble contabilización
 * - Excluye movimientos revertidos y asientos de reversión para reflejar resultados netos reales
 */
export function computeFinanceReport(movements: FinanceMovementItem[]): FinanceReportSummary {
  let totalIncome = 0
  let totalExpense = 0
  let totalGmf = 0
  let titheGeneratedInPeriod = 0
  let incomeCount = 0
  let expenseCount = 0
  const catMap = new Map<string, { total: number; count: number }>()

  for (const m of movements) {
    if (m.deletedAt || m.reversedByMovementId || m.type === 'reversal') continue

    if (typeof m.gmfAmount === 'number' && Number.isFinite(m.gmfAmount) && m.gmfAmount > 0) {
      totalGmf += Math.round(m.gmfAmount)
    }

    if (m.type === 'income') {
      totalIncome += m.amount
      incomeCount += 1
      if (m.subjectToTithe) {
        titheGeneratedInPeriod += calculateTitheBreakdown(m.amount).titheAmount
      }
    } else if (m.type === 'expense' || m.type === 'credit_purchase') {
      totalExpense += m.amount
      expenseCount += 1
      const prev = catMap.get(m.category) ?? { total: 0, count: 0 }
      catMap.set(m.category, {
        total: prev.total + m.amount,
        count: prev.count + 1,
      })
    }
  }

  const expensesByCategory: CategoryBreakdownItem[] = Array.from(catMap.entries())
    .map(([category, info]) => ({
      category,
      total: info.total,
      count: info.count,
      percent: totalExpense > 0 ? Math.round((info.total / totalExpense) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total)

  return {
    totalIncome,
    totalExpense,
    totalGmf,
    balance: totalIncome - totalExpense - totalGmf,
    titheGeneratedInPeriod,
    netIncomeForPlanning: totalIncome - titheGeneratedInPeriod,
    incomeCount,
    expenseCount,
    expensesByCategory,
  }
}

function parsePositiveAmount(raw: number, fieldLabel = 'importe'): number {
  const clean = Math.round(Number(raw))
  if (!Number.isFinite(clean) || clean <= 0) {
    throw new Error(`Ingresa un ${fieldLabel} mayor que cero.`)
  }
  return clean
}

function getCurrentSnapshots(): {
  accounts: FinanceAccount[]
  movements: FinanceMovementItem[]
  obligations: TitheObligationItem[]
  snapshots: FinanceAccountSnapshot[]
  titheSummary: TitheSummary
} {
  const accounts = financeAccountsRepository.listAll()
  const movements = readMovementsRaw()
  const obligations = titheRepository.listAll()
  const snapshots = computeAccountSnapshots(accounts, movements, obligations)
  const titheSummary = computeTitheSummary(obligations, movements)
  return { accounts, movements, obligations, snapshots, titheSummary }
}

function requireActiveAccount(
  snapshots: FinanceAccountSnapshot[],
  accountId: string,
  label: string,
): FinanceAccountSnapshot {
  const found = snapshots.find((a) => a.id === accountId && !a.deletedAt && a.isActive)
  if (!found) {
    throw new Error(`No se encontró la ${label} seleccionada.`)
  }
  return found
}

export interface RecordIncomeInput {
  destinationAccountId: string
  description: string
  amount: number
  category: string
  date: string
  subjectToTithe: boolean
  projectId?: string | null
  notes?: string
  idempotencyKey?: string
}

export interface RecordExpenseInput {
  sourceAccountId: string
  description: string
  amount: number
  category: string
  date: string
  projectId?: string | null
  notes?: string
  idempotencyKey?: string
}

export interface RecordTransferInput {
  sourceAccountId: string
  destinationAccountId: string
  amount: number
  date: string
  description?: string
  notes?: string
  idempotencyKey?: string
}

export interface RecordTitheSettlementInput {
  sourceAccountId: string
  amount: number
  date: string
  /** Opcional: dirigir el abono a una obligación específica; si se omite aplica en orden FIFO */
  titheObligationId?: string | null
  description?: string
  notes?: string
  idempotencyKey?: string
}

export interface RecordCreditPurchaseInput {
  cardAccountId: string
  description: string
  amount: number
  category: string
  date: string
  projectId?: string | null
  notes?: string
  idempotencyKey?: string
}

export interface RecordCreditPaymentInput {
  cardAccountId: string
  sourceAccountId: string
  amount: number
  date: string
  description?: string
  notes?: string
  idempotencyKey?: string
}

export interface TitheRegularizationRecoverySnapshot {
  createdAt: string
  rawMovementsJson: string
  movementCount: number
  targetSettlementIds: string[]
  accountBalances: Record<string, number>
}

export interface TitheRegularizationResult {
  status: 'noop' | 'regularized' | 'skipped_ambiguous' | 'aborted'
  inspectedLegacyCount: number
  alreadyFrozenCount: number
  regularizedCount: number
  skippedAmbiguousCount: number
  regularizedIds: string[]
  skippedAmbiguousIds: string[]
  recoverySnapshotVerified: boolean
  ambiguities: TitheRegularizationAmbiguity[]
  abortReason?: string
}

export const financeMovementsRepository = {
  listAll(): FinanceMovementItem[] {
    return readMovementsRaw()
  },

  listActive(): FinanceMovementItem[] {
    return readMovementsRaw()
      .filter((m) => !m.deletedAt)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  },

  getSnapshotBundle(): {
    accounts: FinanceAccountSnapshot[]
    movements: FinanceMovementItem[]
    titheSummary: TitheSummary
    overview: FinanceDashboardOverview
  } {
    const { movements, snapshots, titheSummary } = getCurrentSnapshots()
    const activeAccounts = snapshots.filter((a) => !a.deletedAt && a.isActive)
    const activeMovements = movements
      .filter((m) => !m.deletedAt)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    const overview = computeDashboardOverview(activeAccounts, titheSummary)
    return {
      accounts: activeAccounts,
      movements: activeMovements,
      titheSummary,
      overview,
    }
  },

  /**
   * Crea una cuenta nueva y, si se define saldo inicial (> 0), registra su asiento explícito
   * `opening_balance` sin contarlo como ingreso ni generar diezmo.
   */
  createAccountWithOpeningBalance(
    input: FinanceAccountInput,
    dateKey: string,
  ): { account: FinanceAccount; openingMovement: FinanceMovementItem | null } {
    const created = financeAccountsRepository.create(input)
    if (created.openingBalance <= 0) {
      return { account: created, openingMovement: null }
    }

    const nowIso = new Date().toISOString()
    const isCredit = created.type === 'credit'
    const openingMovement: FinanceMovementItem = {
      id: createMovementId('fin_open'),
      type: 'opening_balance',
      description: isCredit
        ? `Saldo inicial utilizado — ${created.name}`
        : `Saldo inicial — ${created.name}`,
      amount: created.openingBalance,
      category: 'Saldo inicial',
      date: dateKey,
      sourceAccountId: null,
      destinationAccountId: isCredit ? null : created.id,
      cardAccountId: isCredit ? created.id : null,
      projectId: null,
      subjectToTithe: false,
      titheObligationId: null,
      relatedMovementId: null,
      reversesType: null,
      reversedByMovementId: null,
      transferGroupId: null,
      isLegacyUnassigned: false,
      idempotencyKey: null,
      syncStatus: 'pending',
      lastSyncedAt: null,
      notes: 'Saldo de apertura registrado al crear la cuenta.',
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }

    const all = readMovementsRaw()
    writeMovementsRaw([openingMovement, ...all])
    financeSyncQueue.enqueue({
      entityType: 'movement',
      entityId: openingMovement.id,
      action: 'upsert',
      payloadUpdatedAt: nowIso,
    })
    return { account: created, openingMovement }
  },

  /**
   * Registra o ajusta el saldo inicial de una cuenta existente (por ejemplo Cash, Nequi o Daviplata).
   * Si ya existía un saldo inicial previo, lo revierte explícitamente y registra el nuevo para conservar auditoría.
   */
  setAccountOpeningBalance(
    accountId: string,
    newOpeningBalance: number,
    dateKey: string,
    notes?: string,
  ): FinanceMovementItem | null {
    const cleanAmount = Math.max(0, Math.round(Number(newOpeningBalance) || 0))
    const { snapshots, movements } = getCurrentSnapshots()
    const account = requireActiveAccount(snapshots, accountId, 'cuenta')
    if (account.type === 'tithe') {
      throw new Error('La cuenta especial Diezmo se calcula automáticamente y no lleva saldo inicial.')
    }

    const isCredit = account.type === 'credit'
    if (isCredit && !account.allowOverdraft && cleanAmount > account.creditLimit) {
      throw new Error('El saldo inicial utilizado no puede superar el cupo total de la tarjeta.')
    }

    const activeOpening = movements.find(
      (m) =>
        !m.deletedAt &&
        m.type === 'opening_balance' &&
        !m.reversedByMovementId &&
        (isCredit ? m.cardAccountId === accountId : m.destinationAccountId === accountId),
    )

    const previousOpeningAmount = activeOpening ? activeOpening.amount : account.openingBalance
    if (cleanAmount === previousOpeningAmount && (activeOpening || cleanAmount === 0)) {
      return activeOpening ?? null
    }

    // Validar que reducir el saldo inicial no provoque un saldo negativo accidental
    if (!isCredit && !account.allowNegative) {
      const projectedBalance = account.currentBalance - previousOpeningAmount + cleanAmount
      if (projectedBalance < 0) {
        throw new Error(
          `Este ajuste dejaría a ${account.name} con saldo negativo (${formatCurrencyCOP(projectedBalance)}).`,
        )
      }
    }

    const nowIso = new Date().toISOString()
    let nextMovements = [...movements]

    // Si había un saldo inicial anterior registrado, revertirlo explícitamente
    if (activeOpening) {
      const revId = createMovementId('fin_rev')
      const reversalMovement: FinanceMovementItem = {
        id: revId,
        type: 'reversal',
        reversesType: 'opening_balance',
        relatedMovementId: activeOpening.id,
        description: `Ajuste de saldo inicial anterior — ${account.name}`,
        amount: activeOpening.amount,
        category: 'Saldo inicial',
        date: dateKey,
        sourceAccountId: isCredit ? null : account.id,
        destinationAccountId: null,
        cardAccountId: isCredit ? account.id : null,
        projectId: null,
        subjectToTithe: false,
        titheObligationId: null,
        reversedByMovementId: null,
        transferGroupId: null,
        isLegacyUnassigned: false,
        notes: 'Reversión automática al actualizar el saldo inicial.',
        createdAt: nowIso,
        updatedAt: nowIso,
        deletedAt: null,
      }
      nextMovements = [
        reversalMovement,
        ...nextMovements.map((m) =>
          m.id === activeOpening.id
            ? { ...m, reversedByMovementId: revId, updatedAt: nowIso }
            : m,
        ),
      ]
    }

    let createdOpening: FinanceMovementItem | null = null
    if (cleanAmount > 0) {
      createdOpening = {
        id: createMovementId('fin_open'),
        type: 'opening_balance',
        description: isCredit
          ? `Saldo inicial utilizado — ${account.name}`
          : `Saldo inicial — ${account.name}`,
        amount: cleanAmount,
        category: 'Saldo inicial',
        date: dateKey,
        sourceAccountId: null,
        destinationAccountId: isCredit ? null : account.id,
        cardAccountId: isCredit ? account.id : null,
        projectId: null,
        subjectToTithe: false,
        titheObligationId: null,
        relatedMovementId: null,
        reversesType: null,
        reversedByMovementId: null,
        transferGroupId: null,
        isLegacyUnassigned: false,
        notes: notes?.trim() || 'Saldo disponible inicial registrado.',
        createdAt: nowIso,
        updatedAt: nowIso,
        deletedAt: null,
      }
      nextMovements = [createdOpening, ...nextMovements]
    }

      writeMovementsRaw(nextMovements)
    if (activeOpening) {
      const revEntry = nextMovements.find((m) => m.relatedMovementId === activeOpening.id)
      if (revEntry) {
        financeSyncQueue.enqueue({
          entityType: 'movement',
          entityId: revEntry.id,
          action: 'upsert',
          payloadUpdatedAt: nowIso,
        })
      }
      financeSyncQueue.enqueue({
        entityType: 'movement',
        entityId: activeOpening.id,
        action: 'upsert',
        payloadUpdatedAt: nowIso,
      })
    }
    if (createdOpening) {
      financeSyncQueue.enqueue({
        entityType: 'movement',
        entityId: createdOpening.id,
        action: 'upsert',
        payloadUpdatedAt: nowIso,
      })
    }
    financeAccountsRepository.update(accountId, { openingBalance: cleanAmount })
    return createdOpening
  },

  /**
   * Registra un ingreso real en una cuenta líquida y, si está marcado como sujeto a diezmo,
   * crea automáticamente una obligación de diezmo del 10% (única e idempotente).
   */
  recordIncome(input: RecordIncomeInput): {
    movement: FinanceMovementItem
    obligation: TitheObligationItem | null
  } {
    const cleanDesc = input.description.trim()
    if (!cleanDesc) throw new Error('Escribe una descripción para el ingreso.')
    const amount = parsePositiveAmount(input.amount, 'importe del ingreso')

    const { snapshots, movements } = getCurrentSnapshots()

    // Protección idempotente: evita duplicar el ingreso o su diezmo si se reintenta la operación
    if (input.idempotencyKey) {
      const existing = movements.find(
        (m) => !m.deletedAt && m.idempotencyKey === input.idempotencyKey,
      )
      if (existing) {
        const existingObl = existing.subjectToTithe
          ? titheRepository.getBySourceMovementId(existing.id)
          : null
        return { movement: existing, obligation: existingObl }
      }
    }

    const destination = requireActiveAccount(
      snapshots,
      input.destinationAccountId,
      'cuenta receptora',
    )
    if (!isLiquidAccountType(destination.type)) {
      throw new Error('Un ingreso solo puede registrarse en una cuenta de efectivo, banco, billetera o ahorros.')
    }

    const nowIso = new Date().toISOString()
    const movementId = createMovementId('fin_inc')
    let obligation: TitheObligationItem | null = null

    if (input.subjectToTithe) {
      obligation = titheRepository.createForIncome({
        sourceMovementId: movementId,
        accountId: destination.id,
        grossIncomeAmount: amount,
        date: input.date,
        description: cleanDesc,
      })
    }

    const created: FinanceMovementItem = {
      id: movementId,
      type: 'income',
      description: cleanDesc,
      amount,
      category: input.category.trim() || INCOME_CATEGORIES[0],
      date: input.date,
      sourceAccountId: null,
      destinationAccountId: destination.id,
      cardAccountId: null,
      projectId: input.projectId || null,
      subjectToTithe: Boolean(input.subjectToTithe),
      titheObligationId: obligation?.id ?? null,
      relatedMovementId: null,
      reversesType: null,
      reversedByMovementId: null,
      transferGroupId: null,
      isLegacyUnassigned: false,
      idempotencyKey: input.idempotencyKey ?? null,
      syncStatus: 'pending',
      lastSyncedAt: null,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }

    writeMovementsRaw([created, ...movements])
    financeSyncQueue.enqueue({
      entityType: 'movement',
      entityId: created.id,
      action: 'upsert',
      payloadUpdatedAt: nowIso,
      idempotencyKey: input.idempotencyKey,
    })
    return { movement: created, obligation }
  },

  /**
   * Registra un gasto ordinario desde una cuenta líquida validando saldo suficiente.
   */
  recordExpense(input: RecordExpenseInput): FinanceMovementItem {
    const cleanDesc = input.description.trim()
    if (!cleanDesc) throw new Error('Escribe una descripción para el gasto.')
    const amount = parsePositiveAmount(input.amount, 'importe del gasto')

    const { snapshots, movements } = getCurrentSnapshots()

    // Protección idempotente: evita duplicar el gasto si se reintenta o pulsa varias veces
    if (input.idempotencyKey) {
      const existing = movements.find(
        (m) => !m.deletedAt && m.idempotencyKey === input.idempotencyKey,
      )
      if (existing) return existing
    }

    const source = requireActiveAccount(snapshots, input.sourceAccountId, 'cuenta de origen')
    if (!isLiquidAccountType(source.type)) {
      throw new Error(
        'Para compras con tarjeta usa "Compra con tarjeta"; los gastos ordinarios salen de efectivo, banco, billetera o ahorros.',
      )
    }
    const gmf = calculateGmfForOperation(source, 'expense', amount)
    if (!source.allowNegative && gmf.totalDebited > source.currentBalance) {
      throw new Error(
        gmf.applies
          ? `Saldo insuficiente en ${source.name} para cubrir ${formatCurrencyCOP(amount)} + GMF ${formatCurrencyCOP(gmf.gmfAmount)} = ${formatCurrencyCOP(gmf.totalDebited)} (disponible: ${formatCurrencyCOP(source.currentBalance)}).`
          : `Saldo insuficiente en ${source.name} (disponible: ${formatCurrencyCOP(source.currentBalance)}).`,
      )
    }

    const nowIso = new Date().toISOString()
    const created: FinanceMovementItem = {
      id: createMovementId('fin_exp'),
      type: 'expense',
      description: cleanDesc,
      amount,
      category: input.category.trim() || EXPENSE_CATEGORIES[0],
      date: input.date,
      sourceAccountId: source.id,
      destinationAccountId: null,
      cardAccountId: null,
      projectId: input.projectId || null,
      subjectToTithe: false,
      titheObligationId: null,
      relatedMovementId: null,
      reversesType: null,
      reversedByMovementId: null,
      transferGroupId: null,
      isLegacyUnassigned: false,
      gmfAmount: gmf.gmfAmount,
      gmfRateApplied: gmf.applies ? gmf.rate : 0,
      gmfStatusAtTime: gmf.gmfStatus,
      idempotencyKey: input.idempotencyKey ?? null,
      syncStatus: 'pending',
      lastSyncedAt: null,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }

    writeMovementsRaw([created, ...movements])
    financeSyncQueue.enqueue({
      entityType: 'movement',
      entityId: created.id,
      action: 'upsert',
      payloadUpdatedAt: nowIso,
      idempotencyKey: input.idempotencyKey,
    })
    return created
  },

  /**
   * Transferencia ordinaria entre cuentas líquidas propias:
   * - Nunca cuenta como ingreso ni gasto ni genera diezmo.
   * - Rechaza transferencia a la misma cuenta o a la cuenta especial Diezmo.
   */
  recordTransfer(input: RecordTransferInput): FinanceMovementItem {
    const amount = parsePositiveAmount(input.amount, 'importe de la transferencia')
    if (input.sourceAccountId === input.destinationAccountId) {
      throw new Error('La cuenta de origen y la cuenta de destino no pueden ser la misma.')
    }
    if (input.destinationAccountId === TITHE_ACCOUNT_ID || input.sourceAccountId === TITHE_ACCOUNT_ID) {
      throw new Error(
        'Para transferir hacia Diezmo utiliza la operación explícita "Liquidar diezmo".',
      )
    }

    const { snapshots, movements } = getCurrentSnapshots()
    if (input.idempotencyKey) {
      const existing = movements.find(
        (m) => !m.deletedAt && m.idempotencyKey === input.idempotencyKey,
      )
      if (existing) return existing
    }
    const source = requireActiveAccount(snapshots, input.sourceAccountId, 'cuenta de origen')
    const destination = requireActiveAccount(
      snapshots,
      input.destinationAccountId,
      'cuenta de destino',
    )

    if (!isLiquidAccountType(source.type) || !isLiquidAccountType(destination.type)) {
      throw new Error('Las transferencias ordinarias solo se permiten entre cuentas de dinero propio.')
    }
    const gmf = calculateGmfForOperation(source, 'transfer', amount)
    if (!source.allowNegative && gmf.totalDebited > source.currentBalance) {
      throw new Error(
        gmf.applies
          ? `Saldo insuficiente en ${source.name} para transferir ${formatCurrencyCOP(amount)} + GMF ${formatCurrencyCOP(gmf.gmfAmount)} = ${formatCurrencyCOP(gmf.totalDebited)} (disponible: ${formatCurrencyCOP(source.currentBalance)}).`
          : `Saldo insuficiente en ${source.name} para transferir ${formatCurrencyCOP(amount)} (disponible: ${formatCurrencyCOP(source.currentBalance)}).`,
      )
    }

    const nowIso = new Date().toISOString()
    const transferGroupId = createMovementId('trf_grp')
    const cleanDesc =
      input.description?.trim() || `Transferencia: ${source.name} → ${destination.name}`

    const created: FinanceMovementItem = {
      id: createMovementId('fin_trf'),
      type: 'transfer',
      description: cleanDesc,
      amount,
      category: 'Transferencia entre cuentas',
      date: input.date,
      sourceAccountId: source.id,
      destinationAccountId: destination.id,
      cardAccountId: null,
      projectId: null,
      subjectToTithe: false,
      titheObligationId: null,
      relatedMovementId: null,
      reversesType: null,
      reversedByMovementId: null,
      transferGroupId,
      isLegacyUnassigned: false,
      gmfAmount: gmf.gmfAmount,
      gmfRateApplied: gmf.applies ? gmf.rate : 0,
      gmfStatusAtTime: gmf.gmfStatus,
      idempotencyKey: input.idempotencyKey ?? null,
      syncStatus: 'pending',
      lastSyncedAt: null,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }

    writeMovementsRaw([created, ...movements])
    financeSyncQueue.enqueue({
      entityType: 'movement',
      entityId: created.id,
      action: 'upsert',
      payloadUpdatedAt: nowIso,
      idempotencyKey: input.idempotencyKey,
    })
    return created
  },

  /**
   * Liquidación total o parcial de la obligación de diezmo:
   * - Disminuye la cuenta de origen y reduce la obligación pendiente.
   * - No registra gasto ordinario ni ingreso nuevo.
   * - Rechaza montos superiores a la obligación pendiente.
   */
  recordTitheSettlement(input: RecordTitheSettlementInput): FinanceMovementItem {
    const amount = parsePositiveAmount(input.amount, 'importe a liquidar')
    const { snapshots, movements, obligations } = getCurrentSnapshots()
    if (input.idempotencyKey) {
      const existing = movements.find(
        (m) => !m.deletedAt && m.idempotencyKey === input.idempotencyKey,
      )
      if (existing) return existing
    }

    // Calcular y validar asignaciones exactas e inmutables ANTES de persistir
    const planned = planTitheSettlementAllocations(
      obligations,
      movements,
      amount,
      input.titheObligationId,
    )
    const { allocations, targetObligationId, targetObligationDesc } = planned

    const source = requireActiveAccount(snapshots, input.sourceAccountId, 'cuenta de origen')
    if (!isLiquidAccountType(source.type)) {
      throw new Error('La liquidación de diezmo debe salir de una cuenta de dinero disponible.')
    }
    const gmf = calculateGmfForOperation(source, 'tithe_settlement', amount)
    if (!source.allowNegative && gmf.totalDebited > source.currentBalance) {
      throw new Error(
        gmf.applies
          ? `Saldo insuficiente en ${source.name} para cubrir ${formatCurrencyCOP(amount)} + GMF ${formatCurrencyCOP(gmf.gmfAmount)} = ${formatCurrencyCOP(gmf.totalDebited)} (disponible: ${formatCurrencyCOP(source.currentBalance)}).`
          : `Saldo insuficiente en ${source.name} (disponible: ${formatCurrencyCOP(source.currentBalance)}).`,
      )
    }

    const nowIso = new Date().toISOString()
    const cleanDesc =
      input.description?.trim() ||
      (targetObligationDesc
        ? `Abono diezmo (${targetObligationDesc}) desde ${source.name}`
        : `Liquidación de diezmo desde ${source.name}`)

    const created: FinanceMovementItem = {
      id: createMovementId('fin_tithe'),
      type: 'tithe_settlement',
      description: cleanDesc,
      amount,
      category: 'Liquidación de diezmo',
      date: input.date,
      sourceAccountId: source.id,
      destinationAccountId: TITHE_ACCOUNT_ID,
      cardAccountId: null,
      projectId: null,
      subjectToTithe: false,
      titheObligationId: targetObligationId,
      titheAllocations: allocations,
      relatedMovementId: null,
      reversesType: null,
      reversedByMovementId: null,
      transferGroupId: createMovementId('tithe_grp'),
      isLegacyUnassigned: false,
      gmfAmount: gmf.gmfAmount,
      gmfRateApplied: gmf.applies ? gmf.rate : 0,
      gmfStatusAtTime: gmf.gmfStatus,
      idempotencyKey: input.idempotencyKey ?? null,
      syncStatus: 'pending',
      lastSyncedAt: null,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }

    writeMovementsRaw([created, ...movements])
    financeSyncQueue.enqueue({
      entityType: 'movement',
      entityId: created.id,
      action: 'upsert',
      payloadUpdatedAt: nowIso,
      idempotencyKey: input.idempotencyKey,
    })
    return created
  },

  /**
   * Compra con tarjeta de crédito:
   * - Aumenta el cupo utilizado y la deuda de la tarjeta.
   * - Se cuenta como gasto en los reportes financieros.
   * - No disminuye efectivo ni billeteras.
   * - Rechaza compras superiores al cupo disponible salvo configuración explícita de sobregiro.
   */
  recordCreditPurchase(input: RecordCreditPurchaseInput): FinanceMovementItem {
    const cleanDesc = input.description.trim()
    if (!cleanDesc) throw new Error('Escribe una descripción para la compra con tarjeta.')
    const amount = parsePositiveAmount(input.amount, 'importe de la compra')

    const { snapshots, movements } = getCurrentSnapshots()
    if (input.idempotencyKey) {
      const existing = movements.find(
        (m) => !m.deletedAt && m.idempotencyKey === input.idempotencyKey,
      )
      if (existing) return existing
    }
    const card = requireActiveAccount(snapshots, input.cardAccountId, 'tarjeta de crédito')
    if (!isCreditAccountType(card.type)) {
      throw new Error('Selecciona una tarjeta de crédito válida.')
    }
    if (!card.allowOverdraft && amount > card.creditAvailable) {
      throw new Error(
        `La compra (${formatCurrencyCOP(amount)}) excede el cupo disponible de ${card.name} (${formatCurrencyCOP(card.creditAvailable)}).`,
      )
    }

    const nowIso = new Date().toISOString()
    const created: FinanceMovementItem = {
      id: createMovementId('fin_ccp'),
      type: 'credit_purchase',
      description: cleanDesc,
      amount,
      category: input.category.trim() || EXPENSE_CATEGORIES[0],
      date: input.date,
      sourceAccountId: null,
      destinationAccountId: null,
      cardAccountId: card.id,
      projectId: input.projectId || null,
      subjectToTithe: false,
      titheObligationId: null,
      relatedMovementId: null,
      reversesType: null,
      reversedByMovementId: null,
      transferGroupId: null,
      isLegacyUnassigned: false,
      idempotencyKey: input.idempotencyKey ?? null,
      syncStatus: 'pending',
      lastSyncedAt: null,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }

    writeMovementsRaw([created, ...movements])
    financeSyncQueue.enqueue({
      entityType: 'movement',
      entityId: created.id,
      action: 'upsert',
      payloadUpdatedAt: nowIso,
      idempotencyKey: input.idempotencyKey,
    })
    return created
  },

  /**
   * Pago parcial o total de tarjeta de crédito:
   * - Disminuye el saldo de la cuenta de origen.
   * - Reduce el cupo utilizado y la deuda de la tarjeta.
   * - NO se contabiliza como gasto (el gasto ya se registró en la compra).
   */
  recordCreditPayment(input: RecordCreditPaymentInput): FinanceMovementItem {
    const amount = parsePositiveAmount(input.amount, 'importe del pago')
    const { snapshots, movements } = getCurrentSnapshots()
    if (input.idempotencyKey) {
      const existing = movements.find(
        (m) => !m.deletedAt && m.idempotencyKey === input.idempotencyKey,
      )
      if (existing) return existing
    }
    const card = requireActiveAccount(snapshots, input.cardAccountId, 'tarjeta de crédito')
    const source = requireActiveAccount(snapshots, input.sourceAccountId, 'cuenta de origen')

    if (!isCreditAccountType(card.type)) {
      throw new Error('Selecciona una tarjeta de crédito válida para pagar.')
    }
    if (!isLiquidAccountType(source.type)) {
      throw new Error('El pago de tarjeta debe realizarse desde una cuenta de efectivo, banco, billetera o ahorros.')
    }
    if (card.creditUsed <= 0) {
      throw new Error(`${card.name} no tiene deuda pendiente por pagar.`)
    }
    if (amount > card.creditUsed) {
      throw new Error(
        `El pago (${formatCurrencyCOP(amount)}) supera la deuda actual de ${card.name} (${formatCurrencyCOP(card.creditUsed)}).`,
      )
    }
    const gmf = calculateGmfForOperation(source, 'credit_payment', amount)
    if (!source.allowNegative && gmf.totalDebited > source.currentBalance) {
      throw new Error(
        gmf.applies
          ? `Saldo insuficiente en ${source.name} para cubrir ${formatCurrencyCOP(amount)} + GMF ${formatCurrencyCOP(gmf.gmfAmount)} = ${formatCurrencyCOP(gmf.totalDebited)} (disponible: ${formatCurrencyCOP(source.currentBalance)}).`
          : `Saldo insuficiente en ${source.name} (disponible: ${formatCurrencyCOP(source.currentBalance)}).`,
      )
    }

    const nowIso = new Date().toISOString()
    const cleanDesc = input.description?.trim() || `Pago de tarjeta ${card.name} desde ${source.name}`

    const created: FinanceMovementItem = {
      id: createMovementId('fin_ccpay'),
      type: 'credit_payment',
      description: cleanDesc,
      amount,
      category: 'Pago de tarjeta',
      date: input.date,
      sourceAccountId: source.id,
      destinationAccountId: null,
      cardAccountId: card.id,
      projectId: null,
      subjectToTithe: false,
      titheObligationId: null,
      relatedMovementId: null,
      reversesType: null,
      reversedByMovementId: null,
      transferGroupId: createMovementId('ccpay_grp'),
      isLegacyUnassigned: false,
      gmfAmount: gmf.gmfAmount,
      gmfRateApplied: gmf.applies ? gmf.rate : 0,
      gmfStatusAtTime: gmf.gmfStatus,
      idempotencyKey: input.idempotencyKey ?? null,
      syncStatus: 'pending',
      lastSyncedAt: null,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }

    writeMovementsRaw([created, ...movements])
    financeSyncQueue.enqueue({
      entityType: 'movement',
      entityId: created.id,
      action: 'upsert',
      payloadUpdatedAt: nowIso,
      idempotencyKey: input.idempotencyKey,
    })
    return created
  },

  /**
   * Operación explícita de reversión para movimientos confirmados:
   * - Nunca borra silenciosamente el historial.
   * - Restaura exactamente los saldos, cupos y obligaciones de diezmo.
   */
  reverseMovement(movementId: string, dateKey: string, reason?: string): FinanceMovementItem {
    const { snapshots, movements, titheSummary } = getCurrentSnapshots()
    const original = movements.find((m) => m.id === movementId && !m.deletedAt)
    if (!original) {
      throw new Error('No se encontró el movimiento a revertir.')
    }
    if (original.type === 'reversal') {
      throw new Error('No se puede revertir una reversión.')
    }
    if (original.reversedByMovementId) {
      throw new Error('Este movimiento ya fue revertido anteriormente.')
    }

    // Validaciones de integridad antes de crear la reversión
    if (original.type === 'income') {
      if (original.subjectToTithe) {
        const obl = titheRepository.getBySourceMovementId(original.id)
        if (obl && obl.status === 'active') {
          const oblProgress = titheSummary.obligationProgress.find(
            (p) => p.obligation.id === obl.id,
          )
          const hasActiveLinkedSettlement = movements.some(
            (m) =>
              !m.deletedAt &&
              m.type === 'tithe_settlement' &&
              !m.reversedByMovementId &&
              (m.titheObligationId === obl.id ||
                Boolean(
                  m.titheAllocations?.some((a) => a.obligationId === obl.id && a.amount > 0),
                )),
          )
          if ((oblProgress && oblProgress.settledAmount > 0) || hasActiveLinkedSettlement) {
            throw new Error(
              'Este ingreso generó una obligación de diezmo que ya tiene abonos activos. Revierte primero la liquidación de diezmo o los abonos relacionados antes de revertir el ingreso.',
            )
          }
          const remainingGenerated = titheSummary.totalGenerated - obl.titheAmount
          if (remainingGenerated < titheSummary.totalSettled) {
            throw new Error(
              'Este ingreso generó diezmo que ya fue liquidado. Revierte primero la liquidación de diezmo o los abonos relacionados antes de revertir el ingreso.',
            )
          }
        }
      }
      if (original.destinationAccountId) {
        const dest = snapshots.find((a) => a.id === original.destinationAccountId)
        if (dest && !dest.allowNegative && dest.currentBalance - original.amount < 0) {
          throw new Error(
            `Revertir este ingreso dejaría a ${dest.name} con saldo negativo (${formatCurrencyCOP(dest.currentBalance - original.amount)}).`,
          )
        }
      }
    }

    if (original.type === 'transfer' && original.destinationAccountId) {
      const dest = snapshots.find((a) => a.id === original.destinationAccountId)
      if (dest && !dest.allowNegative && dest.currentBalance - original.amount < 0) {
        throw new Error(
          `Revertir esta transferencia dejaría a ${dest.name} con saldo negativo (${formatCurrencyCOP(dest.currentBalance - original.amount)}).`,
        )
      }
    }

    if (original.type === 'opening_balance' && original.destinationAccountId) {
      const dest = snapshots.find((a) => a.id === original.destinationAccountId)
      if (dest && !dest.allowNegative && dest.currentBalance - original.amount < 0) {
        throw new Error(
          `Revertir este saldo inicial dejaría a ${dest.name} con saldo negativo (${formatCurrencyCOP(dest.currentBalance - original.amount)}).`,
        )
      }
    }

    const nowIso = new Date().toISOString()
    const revId = createMovementId('fin_rev')

    let sourceAccountId: string | null = null
    let destinationAccountId: string | null = null
    let cardAccountId: string | null = null

    switch (original.type) {
      case 'opening_balance':
        sourceAccountId = original.destinationAccountId ?? null
        cardAccountId = original.cardAccountId ?? null
        break
      case 'income':
        sourceAccountId = original.destinationAccountId ?? null
        break
      case 'expense':
        destinationAccountId = original.sourceAccountId ?? null
        break
      case 'transfer':
        sourceAccountId = original.destinationAccountId ?? null
        destinationAccountId = original.sourceAccountId ?? null
        break
      case 'credit_purchase':
        cardAccountId = original.cardAccountId ?? null
        break
      case 'credit_payment':
        destinationAccountId = original.sourceAccountId ?? null
        cardAccountId = original.cardAccountId ?? null
        break
      case 'tithe_settlement':
        sourceAccountId = TITHE_ACCOUNT_ID
        destinationAccountId = original.sourceAccountId ?? null
        break
    }

    const reversal: FinanceMovementItem = {
      id: revId,
      type: 'reversal',
      reversesType: original.type,
      relatedMovementId: original.id,
      description: `Reversión: ${original.description}`,
      amount: original.amount,
      category: original.category,
      date: dateKey,
      sourceAccountId,
      destinationAccountId,
      cardAccountId,
      projectId: original.projectId ?? null,
      subjectToTithe: false,
      titheObligationId: original.titheObligationId ?? null,
      reversedByMovementId: null,
      transferGroupId: original.transferGroupId ?? null,
      isLegacyUnassigned: original.isLegacyUnassigned ?? false,
      gmfAmount: original.gmfAmount ?? 0,
      gmfRateApplied: original.gmfRateApplied ?? 0,
      gmfStatusAtTime: original.gmfStatusAtTime,
      idempotencyKey: null,
      syncStatus: 'pending',
      lastSyncedAt: null,
      notes: reason?.trim() || 'Movimiento revertido explícitamente por el usuario.',
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }

    // Si era un ingreso con diezmo, marcar la obligación como revertida
    if (original.type === 'income' && original.subjectToTithe) {
      titheRepository.markReversedBySourceMovementId(original.id)
    }

    // Si era saldo inicial, sincronizar el campo openingBalance de la cuenta a 0
    if (original.type === 'opening_balance') {
      const targetAccId = original.destinationAccountId || original.cardAccountId
      if (targetAccId) {
        financeAccountsRepository.update(targetAccId, { openingBalance: 0 })
      }
    }

    const nextMovements = [
      reversal,
      ...movements.map((m) =>
        m.id === original.id
          ? {
              ...m,
              reversedByMovementId: revId,
              syncStatus: 'pending' as const,
              updatedAt: nowIso,
            }
          : m,
      ),
    ]
    writeMovementsRaw(nextMovements)
    financeSyncQueue.enqueue({
      entityType: 'movement',
      entityId: reversal.id,
      action: 'upsert',
      payloadUpdatedAt: nowIso,
    })
    financeSyncQueue.enqueue({
      entityType: 'movement',
      entityId: original.id,
      action: 'upsert',
      payloadUpdatedAt: nowIso,
    })
    return reversal
  },

  /**
   * Registra una obligación inicial de diezmos pendientes anteriores al uso de AGENTX Agenda.
   * No crea ningún movimiento de ingreso ni modifica el saldo de ninguna cuenta.
   */
  createOpeningTitheObligation(input: CreateOpeningTitheInput): TitheObligationItem {
    return titheRepository.createOpeningObligation(input)
  },

  /**
   * Edita una obligación inicial de diezmos validando que no se altere su monto original
   * si ya tiene abonos aplicados.
   */
  updateOpeningTitheObligation(
    id: string,
    patch: UpdateOpeningTithePatch,
  ): TitheObligationItem {
    const { titheSummary } = getCurrentSnapshots()
    const progress = titheSummary.obligationProgress.find((p) => p.obligation.id === id)
    if (!progress) {
      throw new Error('No se encontró la obligación de diezmo seleccionada.')
    }
    return titheRepository.updateOpeningObligation(id, patch, progress.settledAmount)
  },

  /**
   * Revierte explícitamente una obligación inicial anterior a AGENTX conservando auditoría,
   * siempre que no tenga abonos activos que excedan el saldo restante de diezmo.
   */
  reverseOpeningTitheObligation(id: string): TitheObligationItem {
    const { movements, titheSummary } = getCurrentSnapshots()
    const progress = titheSummary.obligationProgress.find((p) => p.obligation.id === id)
    if (!progress) {
      throw new Error('No se encontró la obligación de diezmo seleccionada.')
    }
    if (resolveTitheObligationOrigin(progress.obligation) !== 'opening_balance') {
      throw new Error(
        'Las obligaciones generadas por un ingreso se revierten desde el movimiento de ingreso correspondiente.',
      )
    }
    if (progress.obligation.status !== 'active') {
      throw new Error('Esta obligación ya fue revertida anteriormente.')
    }
    const hasActiveLinkedSettlement = movements.some(
      (m) =>
        !m.deletedAt &&
        m.type === 'tithe_settlement' &&
        !m.reversedByMovementId &&
        (m.titheObligationId === id ||
          Boolean(m.titheAllocations?.some((a) => a.obligationId === id && a.amount > 0))),
    )
    if (progress.settledAmount > 0 || hasActiveLinkedSettlement) {
      throw new Error(
        'Esta obligación ya tiene abonos aplicados. Revierte primero sus abonos antes de revertir la obligación.',
      )
    }
    const remainingGenerated = titheSummary.totalGenerated - progress.obligation.titheAmount
    if (remainingGenerated < titheSummary.totalSettled) {
      throw new Error(
        'No se puede revertir esta obligación porque el total abonado superaría el diezmo generado restante.',
      )
    }
    const updated = titheRepository.markReversedById(id)
    if (!updated) {
      throw new Error('No se pudo revertir la obligación seleccionada.')
    }
    return updated
  },

  /**
   * Lee y valida el snapshot de recuperación creado antes de la última regularización
   * histórica de asignaciones de diezmos (`titheAllocations`).
   */
  getTitheRegularizationRecoverySnapshot(): TitheRegularizationRecoverySnapshot | null {
    try {
      const raw = window.localStorage.getItem(TITHE_REGULARIZATION_RECOVERY_KEY)
      if (!raw) return null
      const parsed: unknown = JSON.parse(raw)
      if (!isRecord(parsed)) return null
      if (
        typeof parsed.createdAt !== 'string' ||
        typeof parsed.rawMovementsJson !== 'string' ||
        typeof parsed.movementCount !== 'number' ||
        !Array.isArray(parsed.targetSettlementIds)
      ) {
        return null
      }
      return {
        createdAt: parsed.createdAt,
        rawMovementsJson: parsed.rawMovementsJson,
        movementCount: parsed.movementCount,
        targetSettlementIds: parsed.targetSettlementIds.filter(
          (id): id is string => typeof id === 'string',
        ),
        accountBalances: isRecord(parsed.accountBalances)
          ? (parsed.accountBalances as Record<string, number>)
          : {},
      }
    } catch {
      return null
    }
  },

  /**
   * Restaura íntegramente el estado previo de movimientos guardado en el snapshot de recuperación
   * y verifica mediante lectura posterior que la restauración coincidió exactamente.
   */
  restoreTitheRegularizationRecoverySnapshot(): {
    ok: boolean
    restoredMovementCount: number
    error?: string
  } {
    const snapshot = this.getTitheRegularizationRecoverySnapshot()
    if (!snapshot) {
      return {
        ok: false,
        restoredMovementCount: 0,
        error: 'No existe un snapshot de recuperación verificable para restaurar.',
      }
    }
    let parsedMovements: unknown
    try {
      parsedMovements = JSON.parse(snapshot.rawMovementsJson)
    } catch {
      return {
        ok: false,
        restoredMovementCount: 0,
        error: 'El snapshot de recuperación está corrupto y no se pudo analizar.',
      }
    }
    if (!Array.isArray(parsedMovements) || parsedMovements.length !== snapshot.movementCount) {
      return {
        ok: false,
        restoredMovementCount: 0,
        error: 'El snapshot de recuperación no coincide con el conteo de movimientos esperado.',
      }
    }
    try {
      window.localStorage.setItem(SCHEMA_VERSION_KEY, CURRENT_SCHEMA_VERSION)
      window.localStorage.setItem(FINANCE_STORAGE_KEY, snapshot.rawMovementsJson)
      const verifyRaw = window.localStorage.getItem(FINANCE_STORAGE_KEY)
      if (verifyRaw !== snapshot.rawMovementsJson) {
        return {
          ok: false,
          restoredMovementCount: 0,
          error: 'La verificación posterior a la restauración no coincidió con el snapshot.',
        }
      }
      return {
        ok: true,
        restoredMovementCount: snapshot.movementCount,
      }
    } catch {
      return {
        ok: false,
        restoredMovementCount: 0,
        error: 'No se pudo escribir en localStorage al restaurar el snapshot de recuperación.',
      }
    }
  },

  /**
   * Regularización histórica segura e idempotente de liquidaciones de diezmo antiguas
   * que aún no poseen `titheAllocations`.
   * - Nunca altera importes, fechas, cuentas, saldos, GMF ni movimientos revertidos.
   * - Nunca modifica asignaciones ya congeladas.
   * - Crea y verifica un snapshot de recuperación ANTES de escribir cambios.
   * - Aborta sin modificar datos si cualquier invariante financiero diverge.
   * - Documenta explícitamente cualquier ambigüedad histórica.
   */
  regularizeHistoricalTitheAllocations(): TitheRegularizationResult {
    const accounts = financeAccountsRepository.listAll()
    const movements = readMovementsRaw()
    const obligations = titheRepository.listAll()
    const plan = planHistoricalTitheRegularization(obligations, movements)

    if (plan.inspectedLegacyIds.length === 0) {
      return {
        status: 'noop',
        inspectedLegacyCount: 0,
        alreadyFrozenCount: plan.alreadyFrozenIds.length,
        regularizedCount: 0,
        skippedAmbiguousCount: 0,
        regularizedIds: [],
        skippedAmbiguousIds: [],
        recoverySnapshotVerified: false,
        ambiguities: [],
      }
    }

    if (plan.regularizedBySettlementId.size === 0) {
      return {
        status: 'skipped_ambiguous',
        inspectedLegacyCount: plan.inspectedLegacyIds.length,
        alreadyFrozenCount: plan.alreadyFrozenIds.length,
        regularizedCount: 0,
        skippedAmbiguousCount: plan.skippedAmbiguousIds.length,
        regularizedIds: [],
        skippedAmbiguousIds: plan.skippedAmbiguousIds,
        recoverySnapshotVerified: false,
        ambiguities: plan.ambiguities,
      }
    }

    const beforeSnapshots = computeAccountSnapshots(accounts, movements, obligations)
    const beforeTitheSummary = computeTitheSummary(obligations, movements)
    const activeOblIds = new Set(
      obligations.filter((o) => !o.deletedAt && o.status === 'active').map((o) => o.id),
    )

    const nextMovements = movements.map((m) => {
      const plannedAllocs = plan.regularizedBySettlementId.get(m.id)
      if (!plannedAllocs) return m
      // Doble resguardo: jamás tocar eliminados, revertidos o ya congelados
      if (
        m.deletedAt ||
        m.reversedByMovementId ||
        (Array.isArray(m.titheAllocations) && m.titheAllocations.length > 0)
      ) {
        return m
      }
      const sumAllocs = plannedAllocs.reduce((acc, a) => acc + a.amount, 0)
      const allValidTargets = plannedAllocs.every(
        (a) => a.amount > 0 && activeOblIds.has(a.obligationId),
      )
      if (sumAllocs !== m.amount || !allValidTargets) {
        return m
      }
      return {
        ...m,
        titheAllocations: plannedAllocs,
      }
    })

    // Verificar invariantes financieros ANTES de persistir ningún cambio
    if (nextMovements.length !== movements.length) {
      return {
        status: 'aborted',
        inspectedLegacyCount: plan.inspectedLegacyIds.length,
        alreadyFrozenCount: plan.alreadyFrozenIds.length,
        regularizedCount: 0,
        skippedAmbiguousCount: plan.skippedAmbiguousIds.length,
        regularizedIds: [],
        skippedAmbiguousIds: plan.skippedAmbiguousIds,
        recoverySnapshotVerified: false,
        ambiguities: plan.ambiguities,
        abortReason: 'El conteo total de movimientos cambió durante la regularización.',
      }
    }

    const afterSnapshots = computeAccountSnapshots(accounts, nextMovements, obligations)
    const afterTitheSummary = computeTitheSummary(obligations, nextMovements)

    const beforeBalances: Record<string, number> = {}
    for (const acc of beforeSnapshots) {
      beforeBalances[acc.id] = acc.currentBalance
      const afterAcc = afterSnapshots.find((a) => a.id === acc.id)
      if (
        !afterAcc ||
        afterAcc.currentBalance !== acc.currentBalance ||
        afterAcc.creditUsed !== acc.creditUsed
      ) {
        return {
          status: 'aborted',
          inspectedLegacyCount: plan.inspectedLegacyIds.length,
          alreadyFrozenCount: plan.alreadyFrozenIds.length,
          regularizedCount: 0,
          skippedAmbiguousCount: plan.skippedAmbiguousIds.length,
          regularizedIds: [],
          skippedAmbiguousIds: plan.skippedAmbiguousIds,
          recoverySnapshotVerified: false,
          ambiguities: plan.ambiguities,
          abortReason: `Se detectó una alteración de saldo en la cuenta ${acc.name}; regularización abortada.`,
        }
      }
    }

    if (
      afterTitheSummary.totalGenerated !== beforeTitheSummary.totalGenerated ||
      afterTitheSummary.totalSettled !== beforeTitheSummary.totalSettled ||
      afterTitheSummary.pendingBalance !== beforeTitheSummary.pendingBalance
    ) {
      return {
        status: 'aborted',
        inspectedLegacyCount: plan.inspectedLegacyIds.length,
        alreadyFrozenCount: plan.alreadyFrozenIds.length,
        regularizedCount: 0,
        skippedAmbiguousCount: plan.skippedAmbiguousIds.length,
        regularizedIds: [],
        skippedAmbiguousIds: plan.skippedAmbiguousIds,
        recoverySnapshotVerified: false,
        ambiguities: plan.ambiguities,
        abortReason:
          'Los totales de diezmos divergieron tras planificar la regularización; se abortó sin sobrescribir datos.',
      }
    }

    const regularizedIds = Array.from(plan.regularizedBySettlementId.keys())

    // Crear y VERIFICAR el snapshot de recuperación ANTES de escribir FINANCE_STORAGE_KEY
    const rawBefore =
      window.localStorage.getItem(FINANCE_STORAGE_KEY) ?? JSON.stringify(movements)
    const recoveryPayload: TitheRegularizationRecoverySnapshot = {
      createdAt: new Date().toISOString(),
      rawMovementsJson: rawBefore,
      movementCount: movements.length,
      targetSettlementIds: regularizedIds,
      accountBalances: beforeBalances,
    }
    try {
      window.localStorage.setItem(
        TITHE_REGULARIZATION_RECOVERY_KEY,
        JSON.stringify(recoveryPayload),
      )
      const verified = this.getTitheRegularizationRecoverySnapshot()
      if (
        !verified ||
        verified.rawMovementsJson !== rawBefore ||
        verified.movementCount !== movements.length
      ) {
        return {
          status: 'aborted',
          inspectedLegacyCount: plan.inspectedLegacyIds.length,
          alreadyFrozenCount: plan.alreadyFrozenIds.length,
          regularizedCount: 0,
          skippedAmbiguousCount: plan.skippedAmbiguousIds.length,
          regularizedIds: [],
          skippedAmbiguousIds: plan.skippedAmbiguousIds,
          recoverySnapshotVerified: false,
          ambiguities: plan.ambiguities,
          abortReason:
            'No se pudo verificar el snapshot de recuperación antes de escribir; regularización abortada sin modificar datos.',
        }
      }
    } catch {
      return {
        status: 'aborted',
        inspectedLegacyCount: plan.inspectedLegacyIds.length,
        alreadyFrozenCount: plan.alreadyFrozenIds.length,
        regularizedCount: 0,
        skippedAmbiguousCount: plan.skippedAmbiguousIds.length,
        regularizedIds: [],
        skippedAmbiguousIds: plan.skippedAmbiguousIds,
        recoverySnapshotVerified: false,
        ambiguities: plan.ambiguities,
        abortReason:
          'Error al guardar el snapshot de recuperación en localStorage; regularización abortada sin modificar datos.',
      }
    }

    // Persistir movimientos regularizados y verificar lectura posterior
    writeMovementsRaw(nextMovements)
    const persistedAfter = readMovementsRaw()
    const allPersistedOk = regularizedIds.every((id) => {
      const m = persistedAfter.find((item) => item.id === id)
      return Boolean(m && Array.isArray(m.titheAllocations) && m.titheAllocations.length > 0)
    })

    if (!allPersistedOk || persistedAfter.length !== movements.length) {
      // Revertir automáticamente usando el snapshot de recuperación recién verificado
      this.restoreTitheRegularizationRecoverySnapshot()
      return {
        status: 'aborted',
        inspectedLegacyCount: plan.inspectedLegacyIds.length,
        alreadyFrozenCount: plan.alreadyFrozenIds.length,
        regularizedCount: 0,
        skippedAmbiguousCount: plan.skippedAmbiguousIds.length,
        regularizedIds: [],
        skippedAmbiguousIds: plan.skippedAmbiguousIds,
        recoverySnapshotVerified: true,
        ambiguities: plan.ambiguities,
        abortReason:
          'La verificación posterior a la escritura falló; se restauró automáticamente el snapshot de recuperación.',
      }
    }

    return {
      status: 'regularized',
      inspectedLegacyCount: plan.inspectedLegacyIds.length,
      alreadyFrozenCount: plan.alreadyFrozenIds.length,
      regularizedCount: regularizedIds.length,
      skippedAmbiguousCount: plan.skippedAmbiguousIds.length,
      regularizedIds,
      skippedAmbiguousIds: plan.skippedAmbiguousIds,
      recoverySnapshotVerified: true,
      ambiguities: plan.ambiguities,
    }
  },

  /**
   * Exporta un respaldo JSON íntegro de todas las cuentas, movimientos (incluidos históricos y reversiones),
   * obligaciones de diezmo y cola de sincronización local.
   */
  exportBackupPayload() {
    return buildFinanceBackupPayload({
      accounts: financeAccountsRepository.listAll(),
      movements: readMovementsRaw(),
      titheObligations: titheRepository.listAll(),
      outbox: financeSyncQueue.listAll(),
    })
  },
}
