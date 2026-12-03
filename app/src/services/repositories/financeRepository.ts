import type {
  FinanceEntryInput,
  FinanceEntryItem,
  FinanceEntryType,
  FinanceMovementItem,
  FinancePeriod,
} from '../../types/agenda'
import {
  computeFinanceReport,
  EXPENSE_CATEGORIES,
  filterFinanceMovements,
  FINANCE_PERIOD_LABELS,
  financeMovementsRepository,
  formatCurrencyCOP,
  INCOME_CATEGORIES,
} from './financeMovementsRepository'
import type { CategoryBreakdownItem } from './financeMovementsRepository'

export {
  EXPENSE_CATEGORIES,
  FINANCE_PERIOD_LABELS,
  formatCurrencyCOP,
  INCOME_CATEGORIES,
}
export type { CategoryBreakdownItem }

const FINANCE_STORAGE_KEY = 'agenda_agentx_finance_v1'
const SCHEMA_VERSION_KEY = 'agenda_agentx_finance_schema_version'
const CURRENT_SCHEMA_VERSION = '2'

function createFinanceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `fin_${crypto.randomUUID()}`
  }
  return `fin_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function writeRaw(entries: FinanceMovementItem[]): void {
  try {
    window.localStorage.setItem(SCHEMA_VERSION_KEY, CURRENT_SCHEMA_VERSION)
    window.localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(entries))
  } catch {
    // Ignorar errores de cuota
  }
}

export interface FinanceFilterOptions {
  period: FinancePeriod
  todayKey: string
  type?: FinanceEntryType | 'all'
  category?: string | 'all'
  projectId?: string | 'all' | 'none'
  dateFilter?: string
}

export function filterFinanceEntries(
  entries: FinanceEntryItem[],
  options: FinanceFilterOptions,
): FinanceEntryItem[] {
  return filterFinanceMovements(entries, options).filter(
    (m): m is FinanceEntryItem => m.type === 'income' || m.type === 'expense',
  )
}

export interface FinanceSummary {
  totalIncome: number
  totalExpense: number
  balance: number
  incomeCount: number
  expenseCount: number
  expensesByCategory: CategoryBreakdownItem[]
}

/**
 * Compatibilidad con reportes previos: delega en computeFinanceReport para garantizar
 * la misma lógica sin doble contabilización.
 */
export function computeFinanceSummary(entries: FinanceMovementItem[]): FinanceSummary {
  const report = computeFinanceReport(entries)
  return {
    totalIncome: report.totalIncome,
    totalExpense: report.totalExpense,
    balance: report.balance,
    incomeCount: report.incomeCount,
    expenseCount: report.expenseCount,
    expensesByCategory: report.expensesByCategory,
  }
}

/**
 * Fachada retrocompatible para lecturas/pruebas de la etapa anterior sobre `agenda_agentx_finance_v1`.
 */
export const financeRepository = {
  listAll(): FinanceEntryItem[] {
    return financeMovementsRepository
      .listAll()
      .filter((m): m is FinanceEntryItem => m.type === 'income' || m.type === 'expense')
  },

  listActive(): FinanceEntryItem[] {
    return financeMovementsRepository
      .listActive()
      .filter((m): m is FinanceEntryItem => m.type === 'income' || m.type === 'expense')
  },

  create(input: FinanceEntryInput): FinanceEntryItem {
    const nowIso = new Date().toISOString()
    const all = financeMovementsRepository.listAll()
    const hasAccount = Boolean(input.sourceAccountId || input.destinationAccountId)
    const created: FinanceEntryItem = {
      id: createFinanceId(),
      type: input.type,
      description: input.description.trim(),
      amount: Math.max(0, Number(input.amount) || 0),
      category:
        input.category.trim() || (input.type === 'income' ? 'Otros ingresos' : 'Otros gastos'),
      date: input.date,
      sourceAccountId: input.sourceAccountId ?? null,
      destinationAccountId: input.destinationAccountId ?? null,
      cardAccountId: null,
      projectId: input.projectId || null,
      subjectToTithe: Boolean(input.subjectToTithe),
      titheObligationId: null,
      relatedMovementId: null,
      reversesType: null,
      reversedByMovementId: null,
      transferGroupId: null,
      isLegacyUnassigned: !hasAccount,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }
    writeRaw([created, ...all])
    return created
  },

  update(id: string, patch: Partial<FinanceEntryInput>): FinanceEntryItem | null {
    const nowIso = new Date().toISOString()
    const all = financeMovementsRepository.listAll()
    let updated: FinanceEntryItem | null = null
    const next = all.map((entry) => {
      if (entry.id !== id || (entry.type !== 'income' && entry.type !== 'expense')) return entry
      const merged: FinanceEntryItem = {
        ...entry,
        type: patch.type !== undefined ? patch.type : entry.type,
        description:
          patch.description !== undefined ? patch.description.trim() : entry.description,
        amount:
          patch.amount !== undefined ? Math.max(0, Number(patch.amount) || 0) : entry.amount,
        category: patch.category !== undefined ? patch.category.trim() : entry.category,
        date: patch.date !== undefined ? patch.date : entry.date,
        projectId: patch.projectId !== undefined ? patch.projectId || null : entry.projectId,
        notes: patch.notes !== undefined ? patch.notes.trim() || undefined : entry.notes,
        updatedAt: nowIso,
      }
      updated = merged
      return merged
    })
    if (updated) {
      writeRaw(next)
    }
    return updated
  },

  softDelete(id: string): FinanceEntryItem[] {
    const nowIso = new Date().toISOString()
    const all = financeMovementsRepository.listAll()
    const next = all.map((entry) =>
      entry.id === id ? { ...entry, deletedAt: nowIso, updatedAt: nowIso } : entry,
    )
    writeRaw(next)
    return next.filter(
      (e): e is FinanceEntryItem => !e.deletedAt && (e.type === 'income' || e.type === 'expense'),
    )
  },
}
