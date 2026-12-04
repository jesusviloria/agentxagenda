import type {
  FinanceAccount,
  FinanceAccountInput,
  FinanceAccountType,
} from '../../types/agenda'
import { financeSyncQueue } from './financeSyncQueue'

const ACCOUNTS_STORAGE_KEY = 'agenda_agentx_finance_accounts_v1'
const ACCOUNTS_SEEDED_KEY = 'agenda_agentx_finance_accounts_seeded_v1'
const SCHEMA_VERSION_KEY = 'agenda_agentx_finance_accounts_schema_version'
const CURRENT_SCHEMA_VERSION = '1'

export const CASH_ACCOUNT_ID = 'fin_acc_cash'
export const NEQUI_ACCOUNT_ID = 'fin_acc_nequi'
export const DAVIPLATA_ACCOUNT_ID = 'fin_acc_daviplata'
export const TITHE_ACCOUNT_ID = 'fin_acc_tithe'

export const FINANCE_ACCOUNT_TYPE_LABELS: Record<FinanceAccountType, string> = {
  cash: 'Efectivo',
  bank: 'Cuenta bancaria',
  digital_wallet: 'Billetera digital',
  savings: 'Ahorros',
  credit: 'Tarjeta de crédito',
  tithe: 'Obligación de diezmo',
}

export const CREATABLE_ACCOUNT_TYPES: Array<Exclude<FinanceAccountType, 'tithe'>> = [
  'cash',
  'bank',
  'digital_wallet',
  'savings',
  'credit',
]

export function isLiquidAccountType(type: FinanceAccountType): boolean {
  return type === 'cash' || type === 'bank' || type === 'digital_wallet' || type === 'savings'
}

export function isCreditAccountType(type: FinanceAccountType): boolean {
  return type === 'credit'
}

export function isTitheAccountType(type: FinanceAccountType): boolean {
  return type === 'tithe'
}

function createAccountId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `fin_acc_${crypto.randomUUID()}`
  }
  return `fin_acc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isValidAccountType(value: unknown): value is FinanceAccountType {
  return (
    value === 'cash' ||
    value === 'bank' ||
    value === 'digital_wallet' ||
    value === 'savings' ||
    value === 'credit' ||
    value === 'tithe'
  )
}

function isValidAccount(value: unknown): value is FinanceAccount {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    isValidAccountType(value.type) &&
    typeof value.openingBalance === 'number' &&
    Number.isFinite(value.openingBalance) &&
    typeof value.currentBalance === 'number' &&
    Number.isFinite(value.currentBalance) &&
    typeof value.creditLimit === 'number' &&
    Number.isFinite(value.creditLimit) &&
    typeof value.creditUsed === 'number' &&
    Number.isFinite(value.creditUsed) &&
    typeof value.currency === 'string' &&
    typeof value.isActive === 'boolean' &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    (value.institution === undefined || typeof value.institution === 'string') &&
    (value.allowNegative === undefined || typeof value.allowNegative === 'boolean') &&
    (value.allowOverdraft === undefined || typeof value.allowOverdraft === 'boolean') &&
    (value.deletedAt === undefined || value.deletedAt === null || typeof value.deletedAt === 'string')
  )
}

function buildInitialAccounts(nowIso: string): FinanceAccount[] {
  return [
    {
      id: CASH_ACCOUNT_ID,
      name: 'Cash',
      type: 'cash',
      openingBalance: 0,
      currentBalance: 0,
      creditLimit: 0,
      creditUsed: 0,
      currency: 'COP',
      isActive: true,
      allowNegative: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    },
    {
      id: NEQUI_ACCOUNT_ID,
      name: 'Nequi',
      type: 'digital_wallet',
      institution: 'Nequi',
      openingBalance: 0,
      currentBalance: 0,
      creditLimit: 0,
      creditUsed: 0,
      currency: 'COP',
      isActive: true,
      allowNegative: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    },
    {
      id: DAVIPLATA_ACCOUNT_ID,
      name: 'Daviplata',
      type: 'digital_wallet',
      institution: 'Davivienda',
      openingBalance: 0,
      currentBalance: 0,
      creditLimit: 0,
      creditUsed: 0,
      currency: 'COP',
      isActive: true,
      allowNegative: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    },
    {
      id: TITHE_ACCOUNT_ID,
      name: 'Diezmo',
      type: 'tithe',
      openingBalance: 0,
      currentBalance: 0,
      creditLimit: 0,
      creditUsed: 0,
      currency: 'COP',
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    },
  ]
}

function readAccountsRaw(): FinanceAccount[] {
  try {
    const raw = window.localStorage.getItem(ACCOUNTS_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const result: FinanceAccount[] = []
    for (const item of parsed) {
      if (!isValidAccount(item) || seen.has(item.id)) continue
      seen.add(item.id)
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

function writeAccountsRaw(accounts: FinanceAccount[]): void {
  try {
    window.localStorage.setItem(SCHEMA_VERSION_KEY, CURRENT_SCHEMA_VERSION)
    window.localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(accounts))
  } catch {
    // Ignorar errores de cuota
  }
}

/**
 * Siembra las 4 cuentas iniciales (Cash, Nequi, Daviplata, Diezmo) una sola vez,
 * de forma estrictamente idempotente sin duplicar nunca cuentas ni reiniciar saldos.
 */
export function ensureInitialFinanceAccounts(): FinanceAccount[] {
  const existing = readAccountsRaw()
  const alreadySeeded = window.localStorage.getItem(ACCOUNTS_SEEDED_KEY) === 'true'

  if (existing.length > 0) {
    // Garantizar que la cuenta especial Diezmo exista si por algún motivo faltara, sin re-sembrar cuentas ya presentes
    const hasTithe = existing.some((a) => a.id === TITHE_ACCOUNT_ID || a.type === 'tithe')
    if (hasTithe) {
      if (!alreadySeeded) {
        try {
          window.localStorage.setItem(ACCOUNTS_SEEDED_KEY, 'true')
        } catch {
          // Ignorar errores de cuota
        }
      }
      return existing
    }
    const nowIso = new Date().toISOString()
    const tithe = buildInitialAccounts(nowIso).find((a) => a.id === TITHE_ACCOUNT_ID)!
    const next = [...existing, { ...tithe, syncStatus: 'pending' as const, lastSyncedAt: null }]
    writeAccountsRaw(next)
    financeSyncQueue.enqueue({
      entityType: 'account',
      entityId: tithe.id,
      action: 'upsert',
      payloadUpdatedAt: nowIso,
    })
    return next
  }

  const nowIso = new Date().toISOString()
  const defaults = buildInitialAccounts(nowIso).map((acc) => ({
    ...acc,
    syncStatus: 'pending' as const,
    lastSyncedAt: null,
  }))
  writeAccountsRaw(defaults)
  for (const acc of defaults) {
    financeSyncQueue.enqueue({
      entityType: 'account',
      entityId: acc.id,
      action: 'upsert',
      payloadUpdatedAt: nowIso,
    })
  }
  try {
    window.localStorage.setItem(ACCOUNTS_SEEDED_KEY, 'true')
  } catch {
    // Ignorar errores de cuota
  }
  return defaults
}

export const financeAccountsRepository = {
  listAll(): FinanceAccount[] {
    return ensureInitialFinanceAccounts()
  },

  listActive(): FinanceAccount[] {
    return ensureInitialFinanceAccounts().filter((a) => !a.deletedAt && a.isActive)
  },

  getById(id: string): FinanceAccount | null {
    return ensureInitialFinanceAccounts().find((a) => a.id === id && !a.deletedAt) ?? null
  },

  create(input: FinanceAccountInput): FinanceAccount {
    const cleanName = input.name.trim()
    if (!cleanName) {
      throw new Error('Ingresa un nombre para la cuenta.')
    }
    const isCredit = input.type === 'credit'
    const creditLimit = isCredit ? Math.max(0, Math.round(Number(input.creditLimit) || 0)) : 0
    if (isCredit && creditLimit <= 0) {
      throw new Error('Ingresa un cupo total mayor que cero para la tarjeta de crédito.')
    }
    const openingBalance = Math.max(0, Math.round(Number(input.openingBalance) || 0))
    if (isCredit && !input.allowOverdraft && openingBalance > creditLimit) {
      throw new Error('El saldo utilizado inicial no puede superar el cupo total de la tarjeta.')
    }

    const nowIso = new Date().toISOString()
    const all = ensureInitialFinanceAccounts()
    const created: FinanceAccount = {
      id: createAccountId(),
      name: cleanName,
      type: input.type,
      institution: input.institution?.trim() || undefined,
      openingBalance,
      currentBalance: isCredit ? creditLimit - openingBalance : openingBalance,
      creditLimit,
      creditUsed: isCredit ? openingBalance : 0,
      currency: input.currency?.trim() || 'COP',
      isActive: true,
      allowNegative: isCredit ? false : Boolean(input.allowNegative),
      allowOverdraft: isCredit ? Boolean(input.allowOverdraft) : false,
      syncStatus: 'pending',
      lastSyncedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }

    writeAccountsRaw([...all, created])
    financeSyncQueue.enqueue({
      entityType: 'account',
      entityId: created.id,
      action: 'upsert',
      payloadUpdatedAt: nowIso,
    })
    return created
  },

  update(
    id: string,
    patch: Partial<
      Pick<
        FinanceAccount,
        | 'name'
        | 'institution'
        | 'openingBalance'
        | 'creditLimit'
        | 'isActive'
        | 'allowNegative'
        | 'allowOverdraft'
      >
    >,
  ): FinanceAccount | null {
    const all = ensureInitialFinanceAccounts()
    const nowIso = new Date().toISOString()
    let updated: FinanceAccount | null = null

    const next = all.map((account) => {
      if (account.id !== id || account.deletedAt) return account
      const isTithe = account.type === 'tithe'
      const isCredit = account.type === 'credit'
      const nextName =
        patch.name !== undefined && patch.name.trim() && !isTithe
          ? patch.name.trim()
          : account.name
      const nextCreditLimit =
        isCredit && patch.creditLimit !== undefined
          ? Math.max(0, Math.round(Number(patch.creditLimit) || 0))
          : account.creditLimit
      const nextOpening =
        !isTithe && patch.openingBalance !== undefined
          ? Math.max(0, Math.round(Number(patch.openingBalance) || 0))
          : account.openingBalance

      updated = {
        ...account,
        name: nextName,
        institution:
          patch.institution !== undefined
            ? patch.institution.trim() || undefined
            : account.institution,
        openingBalance: nextOpening,
        creditLimit: nextCreditLimit,
        isActive: !isTithe && patch.isActive !== undefined ? patch.isActive : account.isActive,
        allowNegative:
          !isCredit && !isTithe && patch.allowNegative !== undefined
            ? patch.allowNegative
            : account.allowNegative,
        allowOverdraft:
          isCredit && patch.allowOverdraft !== undefined
            ? patch.allowOverdraft
            : account.allowOverdraft,
        syncStatus: 'pending',
        updatedAt: nowIso,
      }
      return updated
    })

    if (updated) {
      writeAccountsRaw(next)
      financeSyncQueue.enqueue({
        entityType: 'account',
        entityId: id,
        action: 'upsert',
        payloadUpdatedAt: nowIso,
      })
    }
    return updated
  },

  softDelete(id: string): FinanceAccount[] {
    if (id === TITHE_ACCOUNT_ID) {
      throw new Error('La cuenta especial Diezmo no se puede eliminar.')
    }
    const all = ensureInitialFinanceAccounts()
    const nowIso = new Date().toISOString()
    const next = all.map((account) =>
      account.id === id && account.type !== 'tithe'
        ? {
            ...account,
            isActive: false,
            deletedAt: nowIso,
            syncStatus: 'pending' as const,
            updatedAt: nowIso,
          }
        : account,
    )
    writeAccountsRaw(next)
    financeSyncQueue.enqueue({
      entityType: 'account',
      entityId: id,
      action: 'delete',
      payloadUpdatedAt: nowIso,
    })
    return next.filter((a) => !a.deletedAt && a.isActive)
  },
}
