import type {
  FinanceAccount,
  FinanceAccountInput,
  FinanceAccountType,
  FinanceGmfConfig,
  FinanceGmfPreview,
  FinanceGmfStatus,
} from '../../types/agenda'
import { financeSyncQueue } from './financeSyncQueue'

const ACCOUNTS_STORAGE_KEY = 'agenda_agentx_finance_accounts_v1'
const ACCOUNTS_SEEDED_KEY = 'agenda_agentx_finance_accounts_seeded_v1'
const SCHEMA_VERSION_KEY = 'agenda_agentx_finance_accounts_schema_version'
const CURRENT_SCHEMA_VERSION = '1'

export const DEFAULT_GMF_RATE = 0.004 // 4 × 1.000
export const MAX_GMF_RATE = 0.1 // Tope de seguridad de validación (10%)

export const DEFAULT_GMF_CONFIG: FinanceGmfConfig = {
  status: 'unconfigured',
  rate: DEFAULT_GMF_RATE,
  applyToTransfers: false,
  applyToTitheSettlements: false,
  applyToCreditPayments: false,
}

export const FINANCE_GMF_STATUS_OPTIONS: FinanceGmfStatus[] = [
  'unconfigured',
  'active',
  'exempt',
  'disabled',
]

export const FINANCE_GMF_STATUS_LABELS: Record<FinanceGmfStatus, string> = {
  unconfigured: 'Pendiente de definir',
  active: 'GMF activo (Cuenta no exenta)',
  exempt: 'Cuenta exenta de GMF',
  disabled: 'GMF desactivado',
}

export const FINANCE_GMF_STATUS_SHORT_LABELS: Record<FinanceGmfStatus, string> = {
  unconfigured: 'GMF pendiente',
  active: 'GMF 4×1000',
  exempt: 'Exenta GMF',
  disabled: 'Sin GMF',
}

export function isValidGmfStatus(value: unknown): value is FinanceGmfStatus {
  return (
    value === 'unconfigured' ||
    value === 'active' ||
    value === 'exempt' ||
    value === 'disabled'
  )
}

export function isValidGmfConfig(value: unknown): value is Partial<FinanceGmfConfig> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const rec = value as Record<string, unknown>
  if (!isValidGmfStatus(rec.status)) return false
  if (
    rec.rate !== undefined &&
    (typeof rec.rate !== 'number' || !Number.isFinite(rec.rate) || rec.rate < 0 || rec.rate > MAX_GMF_RATE)
  ) {
    return false
  }
  if (rec.applyToTransfers !== undefined && typeof rec.applyToTransfers !== 'boolean') return false
  if (
    rec.applyToTitheSettlements !== undefined &&
    typeof rec.applyToTitheSettlements !== 'boolean'
  ) {
    return false
  }
  if (rec.applyToCreditPayments !== undefined && typeof rec.applyToCreditPayments !== 'boolean') {
    return false
  }
  return true
}

/**
 * Normaliza la configuración GMF de una cuenta líquida sin asumir nunca reglas tributarias
 * no configuradas por el usuario (por defecto: 'unconfigured', tasa 0.004, opciones secundarias desactivadas).
 */
export function normalizeGmfConfig(raw?: Partial<FinanceGmfConfig> | null): FinanceGmfConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_GMF_CONFIG }
  }
  const status: FinanceGmfStatus = isValidGmfStatus(raw.status) ? raw.status : 'unconfigured'
  const rawRate = typeof raw.rate === 'number' && Number.isFinite(raw.rate) ? raw.rate : DEFAULT_GMF_RATE
  const rate = Math.min(MAX_GMF_RATE, Math.max(0, rawRate))
  return {
    status,
    rate,
    applyToTransfers: Boolean(raw.applyToTransfers),
    applyToTitheSettlements: Boolean(raw.applyToTitheSettlements),
    applyToCreditPayments: Boolean(raw.applyToCreditPayments),
  }
}

export function formatGmfRateLabel(rate: number): string {
  const perThousand = Math.round(rate * 1000 * 100) / 100
  const percent = Math.round(rate * 100 * 1000) / 1000
  return `${perThousand} × 1.000 (${String(percent).replace('.', ',')}%)`
}

/**
 * Calcula de forma determinista el GMF para una operación saliente sobre una cuenta líquida,
 * dependiendo estrictamente de la configuración explícita de la cuenta (sin supuestos legales).
 */
export function calculateGmfForOperation(
  account: Pick<FinanceAccount, 'id' | 'name' | 'type' | 'gmfConfig'>,
  operationType: 'expense' | 'transfer' | 'tithe_settlement' | 'credit_payment',
  amount: number,
): FinanceGmfPreview {
  const baseAmount = Math.max(0, Math.round(Number(amount) || 0))
  const cfg = normalizeGmfConfig(account.gmfConfig)

  const eligibleAccount = isLiquidAccountType(account.type)
  let appliesByOperation = false
  if (eligibleAccount && cfg.status === 'active' && cfg.rate > 0 && baseAmount > 0) {
    switch (operationType) {
      case 'expense':
        appliesByOperation = true
        break
      case 'transfer':
        appliesByOperation = cfg.applyToTransfers
        break
      case 'tithe_settlement':
        appliesByOperation = cfg.applyToTitheSettlements
        break
      case 'credit_payment':
        appliesByOperation = cfg.applyToCreditPayments
        break
    }
  }

  const gmfAmount = appliesByOperation ? Math.round(baseAmount * cfg.rate) : 0
  return {
    accountId: account.id,
    accountName: account.name,
    operationType,
    gmfStatus: cfg.status,
    applies: appliesByOperation && gmfAmount > 0,
    rate: cfg.rate,
    baseAmount,
    gmfAmount,
    totalDebited: baseAmount + gmfAmount,
  }
}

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
    (value.gmfConfig === undefined || isValidGmfConfig(value.gmfConfig)) &&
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
        gmfConfig: isLiquidAccountType(item.type)
          ? normalizeGmfConfig(item.gmfConfig)
          : undefined,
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
      gmfConfig: isCredit ? undefined : normalizeGmfConfig(input.gmfConfig),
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
      > & { gmfConfig?: Partial<FinanceGmfConfig> }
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
      const nextGmfConfig =
        !isCredit && !isTithe
          ? patch.gmfConfig !== undefined
            ? normalizeGmfConfig({
                ...normalizeGmfConfig(account.gmfConfig),
                ...patch.gmfConfig,
              })
            : normalizeGmfConfig(account.gmfConfig)
          : undefined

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
        gmfConfig: nextGmfConfig,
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
