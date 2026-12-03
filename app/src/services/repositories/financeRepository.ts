import type {
  FinanceEntryInput,
  FinanceEntryItem,
  FinanceEntryType,
  FinancePeriod,
} from '../../types/agenda'
import { addDays } from '../../utils/dateTime'

const FINANCE_STORAGE_KEY = 'agenda_agentx_finance_v1'
const SCHEMA_VERSION_KEY = 'agenda_agentx_finance_schema_version'
const CURRENT_SCHEMA_VERSION = '1'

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

function createFinanceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `fin_${crypto.randomUUID()}`
  }
  return `fin_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isValidFinanceEntry(value: unknown): value is FinanceEntryItem {
  if (!isRecord(value)) return false
  const typeValid = value.type === 'income' || value.type === 'expense'
  return (
    typeof value.id === 'string' &&
    typeValid &&
    typeof value.description === 'string' &&
    typeof value.amount === 'number' &&
    Number.isFinite(value.amount) &&
    value.amount >= 0 &&
    typeof value.category === 'string' &&
    typeof value.date === 'string' &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    (value.projectId === undefined ||
      value.projectId === null ||
      typeof value.projectId === 'string') &&
    (value.notes === undefined || typeof value.notes === 'string') &&
    (value.deletedAt === undefined ||
      value.deletedAt === null ||
      typeof value.deletedAt === 'string')
  )
}

function readEntriesRaw(): FinanceEntryItem[] {
  try {
    const raw = window.localStorage.getItem(FINANCE_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    return parsed.filter((item): item is FinanceEntryItem => {
      if (!isValidFinanceEntry(item) || seen.has(item.id)) return false
      seen.add(item.id)
      return true
    })
  } catch {
    return []
  }
}

function writeEntriesRaw(entries: FinanceEntryItem[]): void {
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
  const { period, todayKey, type = 'all', category = 'all', projectId = 'all', dateFilter = '' } =
    options
  const monthPrefix = todayKey.slice(0, 7)
  const yearPrefix = todayKey.slice(0, 4)
  const last30Start = addDays(todayKey, -29)

  return entries
    .filter((entry) => {
      if (entry.deletedAt) return false
      if (dateFilter) {
        if (entry.date !== dateFilter) return false
      } else {
        if (period === 'this_month' && !entry.date.startsWith(monthPrefix)) return false
        if (period === 'this_year' && !entry.date.startsWith(yearPrefix)) return false
        if (period === 'last_30_days' && (entry.date < last30Start || entry.date > todayKey)) {
          return false
        }
      }
      if (type !== 'all' && entry.type !== type) return false
      if (category !== 'all' && entry.category !== category) return false
      if (projectId === 'none' && entry.projectId) return false
      if (projectId !== 'all' && projectId !== 'none' && entry.projectId !== projectId) {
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

export interface FinanceSummary {
  totalIncome: number
  totalExpense: number
  balance: number
  incomeCount: number
  expenseCount: number
  expensesByCategory: CategoryBreakdownItem[]
}

/**
 * Calcula todos los totales y distribución de gastos estrictamente a partir de los movimientos filtrados.
 */
export function computeFinanceSummary(entries: FinanceEntryItem[]): FinanceSummary {
  let totalIncome = 0
  let totalExpense = 0
  let incomeCount = 0
  let expenseCount = 0
  const catMap = new Map<string, { total: number; count: number }>()

  for (const entry of entries) {
    if (entry.deletedAt) continue
    if (entry.type === 'income') {
      totalIncome += entry.amount
      incomeCount += 1
    } else {
      totalExpense += entry.amount
      expenseCount += 1
      const prev = catMap.get(entry.category) ?? { total: 0, count: 0 }
      catMap.set(entry.category, {
        total: prev.total + entry.amount,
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
    balance: totalIncome - totalExpense,
    incomeCount,
    expenseCount,
    expensesByCategory,
  }
}

export function formatCurrencyCOP(amount: number): string {
  const absFormatted = new Intl.NumberFormat('es-CO', {
    maximumFractionDigits: 0,
  }).format(Math.round(Math.abs(amount)))
  return amount < 0 ? `-$${absFormatted}` : `$${absFormatted}`
}

export const financeRepository = {
  listAll(): FinanceEntryItem[] {
    return readEntriesRaw()
  },

  listActive(): FinanceEntryItem[] {
    return readEntriesRaw()
      .filter((e) => !e.deletedAt)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  },

  create(input: FinanceEntryInput): FinanceEntryItem {
    const nowIso = new Date().toISOString()
    const all = readEntriesRaw()
    const created: FinanceEntryItem = {
      id: createFinanceId(),
      type: input.type,
      description: input.description.trim(),
      amount: Math.max(0, Number(input.amount) || 0),
      category: input.category.trim() || (input.type === 'income' ? 'Otros ingresos' : 'Otros gastos'),
      date: input.date,
      projectId: input.projectId || null,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }
    writeEntriesRaw([created, ...all])
    return created
  },

  update(id: string, patch: Partial<FinanceEntryInput>): FinanceEntryItem | null {
    const nowIso = new Date().toISOString()
    const all = readEntriesRaw()
    let updated: FinanceEntryItem | null = null
    const next = all.map((entry) => {
      if (entry.id !== id) return entry
      updated = {
        ...entry,
        type: patch.type !== undefined ? patch.type : entry.type,
        description:
          patch.description !== undefined ? patch.description.trim() : entry.description,
        amount: patch.amount !== undefined ? Math.max(0, Number(patch.amount) || 0) : entry.amount,
        category: patch.category !== undefined ? patch.category.trim() : entry.category,
        date: patch.date !== undefined ? patch.date : entry.date,
        projectId: patch.projectId !== undefined ? patch.projectId || null : entry.projectId,
        notes: patch.notes !== undefined ? patch.notes.trim() || undefined : entry.notes,
        updatedAt: nowIso,
      }
      return updated
    })
    if (updated) {
      writeEntriesRaw(next)
    }
    return updated
  },

  softDelete(id: string): FinanceEntryItem[] {
    const nowIso = new Date().toISOString()
    const all = readEntriesRaw()
    const next = all.map((entry) =>
      entry.id === id ? { ...entry, deletedAt: nowIso, updatedAt: nowIso } : entry,
    )
    writeEntriesRaw(next)
    return next.filter((e) => !e.deletedAt)
  },
}
