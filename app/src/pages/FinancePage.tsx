import { useMemo, useState } from 'react'
import {
  AccountModalForm,
  CreditPaymentModalForm,
  CreditPurchaseModalForm,
  MovementDetailModalContent,
  OpeningBalanceModalForm,
  OpeningTitheModalForm,
  TitheSettlementModalForm,
  TransferModalForm,
} from '../components/finance/FinanceModals'
import { FinanceTransactionFlow } from '../components/finance/FinanceTransactionFlow'
import { Card } from '../components/ui/Card'
import { Modal } from '../components/ui/Modal'
import { PageHeader } from '../components/ui/PageHeader'
import { PAGE_META } from '../data/mockData'
import {
  FINANCE_ACCOUNT_TYPE_LABELS,
  FINANCE_GMF_STATUS_LABELS,
  FINANCE_GMF_STATUS_SHORT_LABELS,
  formatGmfRateLabel,
  isCreditAccountType,
  isLiquidAccountType,
  isTitheAccountType,
  normalizeGmfConfig,
  TITHE_ACCOUNT_ID,
} from '../services/repositories/financeAccountsRepository'
import {
  computeFinanceReport,
  EXPENSE_CATEGORIES,
  filterFinanceMovements,
  FINANCE_MOVEMENT_TYPE_LABELS,
  FINANCE_PERIOD_LABELS,
  financeMovementsRepository,
  formatCurrencyCOP,
  INCOME_CATEGORIES,
  type RecordCreditPaymentInput,
  type RecordCreditPurchaseInput,
  type RecordExpenseInput,
  type RecordIncomeInput,
  type RecordTitheSettlementInput,
  type RecordTransferInput,
} from '../services/repositories/financeMovementsRepository'
import { downloadFinanceBackupJson } from '../services/repositories/financeSyncQueue'
import type {
  CreateOpeningTitheInput,
  UpdateOpeningTithePatch,
} from '../services/repositories/titheRepository'
import type {
  FinanceAccount,
  FinanceAccountInput,
  FinanceAccountSnapshot,
  FinanceDashboardOverview,
  FinanceGmfConfig,
  FinanceMovementItem,
  FinanceMovementType,
  FinancePeriod,
  ProjectItem,
  TitheObligationProgress,
  TitheSummary,
} from '../types/agenda'
import type { BogotaNow } from '../utils/dateTime'
import { formatShortDueDate } from '../utils/dateTime'

interface FinancePageProps {
  accounts: FinanceAccountSnapshot[]
  movements: FinanceMovementItem[]
  titheSummary: TitheSummary
  overview: FinanceDashboardOverview
  projects: ProjectItem[]
  now: BogotaNow
  onCreateAccount: (input: FinanceAccountInput, dateKey: string) => void
  onUpdateAccount: (
    id: string,
    patch: Partial<
      Pick<
        FinanceAccount,
        'name' | 'institution' | 'creditLimit' | 'allowNegative' | 'allowOverdraft'
      > & { gmfConfig?: Partial<FinanceGmfConfig> }
    >,
  ) => void
  onSetOpeningBalance: (accountId: string, amount: number, dateKey: string, notes?: string) => void
  onDeleteAccount: (accountId: string) => void
  onRecordIncome: (input: RecordIncomeInput) => void
  onRecordExpense: (input: RecordExpenseInput) => void
  onRecordTransfer: (input: RecordTransferInput) => void
  onRecordTitheSettlement: (input: RecordTitheSettlementInput) => void
  onRecordCreditPurchase: (input: RecordCreditPurchaseInput) => void
  onRecordCreditPayment: (input: RecordCreditPaymentInput) => void
  onReverseMovement: (movementId: string, dateKey: string, reason?: string) => void
  onCreateOpeningTithe: (input: CreateOpeningTitheInput) => void
  onUpdateOpeningTithe: (id: string, patch: UpdateOpeningTithePatch) => void
  onReverseOpeningTithe: (id: string) => void
}

type ActiveModal =
  | { kind: 'income'; defaultAccountId?: string }
  | { kind: 'expense'; defaultAccountId?: string }
  | { kind: 'transfer'; defaultSourceId?: string }
  | { kind: 'tithe_settlement'; defaultObligationId?: string }
  | { kind: 'opening_tithe'; editing: TitheObligationProgress | null }
  | { kind: 'credit_purchase'; defaultCardId?: string }
  | { kind: 'credit_payment'; defaultCardId?: string }
  | { kind: 'account_form'; editing: FinanceAccountSnapshot | null }
  | { kind: 'opening_balance'; account: FinanceAccountSnapshot }
  | { kind: 'movement_detail'; movementId: string }
  | null

const PERIOD_OPTIONS: FinancePeriod[] = ['this_month', 'last_30_days', 'this_year', 'all']

const MOVEMENT_TYPE_FILTERS: FinanceMovementType[] = [
  'income',
  'expense',
  'transfer',
  'credit_purchase',
  'credit_payment',
  'opening_balance',
  'tithe_settlement',
  'reversal',
]

function getMovementSignAndTone(m: FinanceMovementItem): {
  prefix: string
  toneClass: string
} {
  if (m.reversedByMovementId) {
    return { prefix: '', toneClass: 'fin-val-muted' }
  }
  switch (m.type) {
    case 'income':
    case 'opening_balance':
      return { prefix: '+', toneClass: 'fin-val-income' }
    case 'expense':
    case 'credit_purchase':
      return { prefix: '−', toneClass: 'fin-val-expense' }
    case 'tithe_settlement':
      return { prefix: '−', toneClass: 'fin-val-tithe' }
    case 'transfer':
    case 'credit_payment':
    case 'reversal':
      return { prefix: '', toneClass: 'fin-val-neutral' }
  }
}

export function FinancePage({
  accounts,
  movements,
  titheSummary,
  overview,
  projects,
  now,
  onCreateAccount,
  onUpdateAccount,
  onSetOpeningBalance,
  onDeleteAccount,
  onRecordIncome,
  onRecordExpense,
  onRecordTransfer,
  onRecordTitheSettlement,
  onRecordCreditPurchase,
  onRecordCreditPayment,
  onReverseMovement,
  onCreateOpeningTithe,
  onUpdateOpeningTithe,
  onReverseOpeningTithe,
}: FinancePageProps) {
  const meta = PAGE_META.finance

  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null)
  const [activeModal, setActiveModal] = useState<ActiveModal>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [confirmDeleteAccountId, setConfirmDeleteAccountId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  // Filtros del historial y reporte
  const [period, setPeriod] = useState<FinancePeriod>('this_month')
  const [accountFilter, setAccountFilter] = useState<string>('all')
  const [typeFilter, setTypeFilter] = useState<FinanceMovementType | 'all'>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [projectFilter, setProjectFilter] = useState<string>('all')
  const [dateFilter, setDateFilter] = useState<string>('')

  const liquidAccounts = useMemo(
    () => accounts.filter((a) => isLiquidAccountType(a.type)),
    [accounts],
  )
  const creditAccounts = useMemo(
    () => accounts.filter((a) => isCreditAccountType(a.type)),
    [accounts],
  )
  const titheAccount = useMemo(
    () => accounts.find((a) => isTitheAccountType(a.type)) ?? null,
    [accounts],
  )

  const accountsMap = useMemo(() => {
    const map = new Map<string, FinanceAccountSnapshot>()
    for (const acc of accounts) map.set(acc.id, acc)
    return map
  }, [accounts])

  const projectsMap = useMemo(() => {
    const map = new Map<string, ProjectItem>()
    for (const p of projects) map.set(p.id, p)
    return map
  }, [projects])

  const hasLegacyUnassigned = useMemo(
    () => movements.some((m) => m.isLegacyUnassigned),
    [movements],
  )

  const allCategories = useMemo(() => {
    const set = new Set<string>([...INCOME_CATEGORIES, ...EXPENSE_CATEGORIES])
    for (const m of movements) {
      if (m.category) set.add(m.category)
    }
    return Array.from(set)
  }, [movements])

  const filteredMovements = useMemo(
    () =>
      filterFinanceMovements(movements, {
        period,
        todayKey: now.dateKey,
        accountId: accountFilter,
        type: typeFilter,
        category: categoryFilter,
        projectId: projectFilter,
        dateFilter,
      }),
    [movements, period, now.dateKey, accountFilter, typeFilter, categoryFilter, projectFilter, dateFilter],
  )

  const report = useMemo(() => computeFinanceReport(filteredMovements), [filteredMovements])

  const hasActiveFilters =
    accountFilter !== 'all' ||
    typeFilter !== 'all' ||
    categoryFilter !== 'all' ||
    projectFilter !== 'all' ||
    Boolean(dateFilter)

  const selectedAccount = useMemo(
    () => (selectedAccountId ? (accountsMap.get(selectedAccountId) ?? null) : null),
    [selectedAccountId, accountsMap],
  )

  const detailMovement = useMemo(() => {
    if (activeModal?.kind !== 'movement_detail') return null
    return movements.find((m) => m.id === activeModal.movementId) ?? null
  }, [activeModal, movements])

  const showNotice = (msg: string) => {
    setFeedback(msg)
    window.setTimeout(() => {
      setFeedback((curr) => (curr === msg ? null : curr))
    }, 3600)
  }

  const formatAccountRoute = (m: FinanceMovementItem): string => {
    if (m.isLegacyUnassigned) return 'Histórico sin cuenta asignada'
    const src = m.sourceAccountId ? accountsMap.get(m.sourceAccountId)?.name : null
    const dst = m.destinationAccountId ? accountsMap.get(m.destinationAccountId)?.name : null
    const card = m.cardAccountId ? accountsMap.get(m.cardAccountId)?.name : null

    switch (m.type) {
      case 'income':
        return dst ? `En ${dst}` : 'Sin cuenta'
      case 'expense':
        return src ? `Desde ${src}` : 'Sin cuenta'
      case 'transfer':
        return `${src ?? 'Origen'} → ${dst ?? 'Destino'}`
      case 'tithe_settlement':
        return `${src ?? 'Origen'} → Diezmo`
      case 'credit_purchase':
        return card ? `Tarjeta ${card}` : 'Tarjeta'
      case 'credit_payment':
        return `${src ?? 'Origen'} → ${card ?? 'Tarjeta'}`
      case 'opening_balance':
        return dst ? `Apertura en ${dst}` : card ? `Deuda inicial en ${card}` : 'Saldo inicial'
      case 'reversal':
        if (src && dst) return `${src} → ${dst}`
        if (card && dst) return `${card} ↔ ${dst}`
        if (dst) return `Retorna a ${dst}`
        if (src) return `Ajuste en ${src}`
        if (card) return `Ajuste en ${card}`
        return 'Reversión'
    }
  }

  const renderMovementRow = (m: FinanceMovementItem) => {
    const { prefix, toneClass } = getMovementSignAndTone(m)
    const project = m.projectId ? projectsMap.get(m.projectId) : null
    return (
      <button
        key={m.id}
        type="button"
        className={`fin-movement-row${m.reversedByMovementId ? ' is-reversed' : ''}`}
        onClick={() => setActiveModal({ kind: 'movement_detail', movementId: m.id })}
      >
        <div className="fin-movement-left">
          <div className="fin-movement-badges">
            <span className={`fin-type-pill fin-type-pill--${m.type}`}>
              {FINANCE_MOVEMENT_TYPE_LABELS[m.type]}
            </span>
            {m.type === 'income' && m.subjectToTithe && !m.reversedByMovementId && (
              <span className="fin-type-pill fin-type-pill--tithe_badge">Diezmo 10%</span>
            )}
            {(m.gmfAmount ?? 0) > 0 && !m.reversedByMovementId && m.type !== 'reversal' && (
              <span className="tag">GMF {formatCurrencyCOP(m.gmfAmount ?? 0)}</span>
            )}
            {m.reversedByMovementId && (
              <span className="fin-type-pill fin-type-pill--reversed">Revertido</span>
            )}
            {m.isLegacyUnassigned && <span className="tag">Histórico</span>}
          </div>
          <div className="fin-movement-title">{m.description}</div>
          <div className="fin-movement-meta">
            <span>{formatShortDueDate(m.date, now.dateKey)}</span>
            <span>·</span>
            <span>{formatAccountRoute(m)}</span>
            {m.category && m.type !== 'transfer' && m.type !== 'opening_balance' && (
              <>
                <span>·</span>
                <span>{m.category}</span>
              </>
            )}
            {project && (
              <>
                <span>·</span>
                <span>{project.name}</span>
              </>
            )}
          </div>
        </div>
        <div className="fin-movement-right">
          <strong className={`fin-entry-amount ${toneClass}`}>
            {prefix}
            {formatCurrencyCOP(m.amount)}
          </strong>
          <span className="task-meta">Detalle ›</span>
        </div>
      </button>
    )
  }

  /* ==========================================================================
     VISTA DETALLE DE CUENTA ESPECIAL DIEZMO
     ========================================================================== */
  const renderTitheDetail = () => (
    <section className="mod-screen" aria-label="Detalle de Diezmo">
      <div className="task-screen-nav">
        <button
          type="button"
          className="secondary task-back-btn"
          onClick={() => setSelectedAccountId(null)}
        >
          ← Volver a Finanzas
        </button>
        <div className="task-screen-nav-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => setActiveModal({ kind: 'opening_tithe', editing: null })}
          >
            ＋ Saldo inicial pendiente
          </button>
          <button
            type="button"
            className="primary"
            disabled={titheSummary.pendingBalance <= 0}
            onClick={() => setActiveModal({ kind: 'tithe_settlement' })}
          >
            ✦ Liquidar diezmo
          </button>
        </div>
      </div>

      {feedback && (
        <div className="notice-bar" role="status">
          <span>{feedback}</span>
        </div>
      )}

      <div className="card mod-hero-card">
        <div className="mod-hero-head">
          <div className="mod-hero-title-group">
            <div className="mod-badges-row">
              <span className="fin-type-pill fin-type-pill--tithe_settlement">
                Dinero comprometido · No disponible para gastos
              </span>
            </div>
            <h1 className="mod-detail-title">Diezmo</h1>
            <p className="mod-detail-subtitle">
              Administra tus obligaciones anteriores a AGENTX y los diezmos del 10% generados por
              ingresos, con abonos parciales, pagos totales e historial completo.
            </p>
          </div>
          <div className="mod-kpi-row">
            <div className="mod-kpi-box">
              <span className="mod-kpi-label">Pendiente total</span>
              <strong className="fin-val-tithe">
                {formatCurrencyCOP(titheSummary.pendingBalance)}
              </strong>
            </div>
            <div className="mod-kpi-box">
              <span className="mod-kpi-label">Anteriores a AGENTX</span>
              <strong>{formatCurrencyCOP(titheSummary.openingPendingTotal)}</strong>
              <span className="task-meta">
                Orig: {formatCurrencyCOP(titheSummary.openingOriginalTotal)}
              </span>
            </div>
            <div className="mod-kpi-box">
              <span className="mod-kpi-label">Generados en AGENTX</span>
              <strong>{formatCurrencyCOP(titheSummary.incomePendingTotal)}</strong>
              <span className="task-meta">
                Gen: {formatCurrencyCOP(titheSummary.incomeGeneratedTotal)}
              </span>
            </div>
            <div className="mod-kpi-box">
              <span className="mod-kpi-label">Total abonado</span>
              <strong className="fin-val-income">
                {formatCurrencyCOP(titheSummary.totalSettled)}
              </strong>
            </div>
          </div>
        </div>
      </div>

      <div className="grid">
        <Card
          title="Obligaciones de diezmo"
          badge={`${titheSummary.pendingObligationsCount} pend. · ${titheSummary.paidOffObligationsCount} pagadas`}
        >
          {titheSummary.obligationProgress.length > 0 ? (
            <div className="fin-movement-list">
              {titheSummary.obligationProgress.map((prog) => {
                const obl = prog.obligation
                const acc = obl.accountId ? accountsMap.get(obl.accountId) : null
                const isOpening = prog.origin === 'opening_balance'
                return (
                  <div
                    key={obl.id}
                    className={`fin-tithe-row${obl.status === 'reversed' ? ' is-reversed' : ''}`}
                    style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 10,
                      }}
                    >
                      <div className="fin-movement-left">
                        <div className="fin-movement-badges">
                          {isOpening ? (
                            <span className="fin-type-pill fin-type-pill--opening_balance">
                              Anterior a AGENTX
                            </span>
                          ) : (
                            <span className="fin-type-pill fin-type-pill--income">
                              10% sobre ingreso
                            </span>
                          )}
                          {obl.status === 'reversed' ? (
                            <span className="fin-type-pill fin-type-pill--reversed">Revertido</span>
                          ) : prog.isPaidOff ? (
                            <span className="fin-type-pill fin-type-pill--income">Pagada</span>
                          ) : (
                            <span className="fin-type-pill fin-type-pill--tithe_badge">
                              Pendiente {formatCurrencyCOP(prog.pendingAmount)}
                            </span>
                          )}
                        </div>
                        <div className="fin-movement-title">{obl.description}</div>
                        <div className="fin-movement-meta">
                          <span>{formatShortDueDate(obl.date, now.dateKey)}</span>
                          {obl.periodLabel && (
                            <>
                              <span>·</span>
                              <span>Período: {obl.periodLabel}</span>
                            </>
                          )}
                          {acc && (
                            <>
                              <span>·</span>
                              <span>{acc.name}</span>
                            </>
                          )}
                          {!isOpening && (
                            <>
                              <span>·</span>
                              <span>Bruto {formatCurrencyCOP(obl.grossIncomeAmount)}</span>
                            </>
                          )}
                          <span>·</span>
                          <span>Original {formatCurrencyCOP(prog.originalAmount)}</span>
                          <span>·</span>
                          <span>Abonado {formatCurrencyCOP(prog.settledAmount)}</span>
                        </div>
                        {obl.notes && (
                          <span className="task-meta" style={{ marginTop: 2 }}>
                            {obl.notes}
                          </span>
                        )}
                      </div>
                      <div className="fin-movement-right">
                        <strong
                          className={`fin-entry-amount ${
                            prog.isPaidOff ? 'fin-val-income' : 'fin-val-tithe'
                          }`}
                        >
                          {formatCurrencyCOP(
                            obl.status === 'reversed' ? prog.originalAmount : prog.pendingAmount,
                          )}
                        </strong>
                        <span className="task-meta">
                          {obl.status === 'reversed'
                            ? 'Revertida'
                            : prog.isPaidOff
                              ? 'Saldada'
                              : 'Pendiente'}
                        </span>
                      </div>
                    </div>

                    {prog.allocations.length > 0 && (
                      <div
                        className="task-meta"
                        style={{
                          borderTop: '1px solid var(--border)',
                          paddingTop: 6,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 2,
                        }}
                      >
                        <strong>Historial de abonos ({prog.allocations.length}):</strong>
                        {prog.allocations.slice(0, 4).map((alloc) => (
                          <span key={`${obl.id}:${alloc.settlementId}`}>
                            · {formatShortDueDate(alloc.date, now.dateKey)} —{' '}
                            {formatCurrencyCOP(alloc.appliedAmount)} (
                            {alloc.directed ? 'dirigido' : 'FIFO'})
                          </span>
                        ))}
                      </div>
                    )}

                    {obl.status === 'active' && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {prog.pendingAmount > 0 && (
                          <button
                            type="button"
                            className="secondary tiny"
                            onClick={() =>
                              setActiveModal({
                                kind: 'tithe_settlement',
                                defaultObligationId: obl.id,
                              })
                            }
                          >
                            Abonar a esta
                          </button>
                        )}
                        {isOpening && (
                          <button
                            type="button"
                            className="secondary tiny"
                            onClick={() =>
                              setActiveModal({ kind: 'opening_tithe', editing: prog })
                            }
                          >
                            Editar
                          </button>
                        )}
                        {isOpening && prog.settledAmount === 0 && (
                          <button
                            type="button"
                            className="danger-btn tiny"
                            onClick={() => {
                              try {
                                onReverseOpeningTithe(obl.id)
                                showNotice('Obligación inicial revertida en el historial.')
                              } catch (err) {
                                showNotice(
                                  err instanceof Error
                                    ? err.message
                                    : 'No se pudo revertir la obligación.',
                                )
                              }
                            }}
                          >
                            Revertir
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="empty" style={{ padding: '24px 12px' }}>
              <strong>Sin obligaciones registradas aún</strong>
              Registra un saldo inicial anterior a AGENTX o marca «Sí» en diezmo al registrar un
              ingreso.
            </div>
          )}
        </Card>

        <Card
          title="Historial de abonos y liquidaciones"
          badge={`${titheSummary.settlementsCount} confirmadas`}
        >
          {titheSummary.settlements.length > 0 ? (
            <div className="fin-movement-list">
              {titheSummary.settlements.map((settlement) => renderMovementRow(settlement))}
            </div>
          ) : (
            <div className="empty" style={{ padding: '24px 12px' }}>
              <strong>Aún no hay abonos registrados</strong>
              Usa «Liquidar diezmo» para pagar total o parcialmente tus obligaciones pendientes.
            </div>
          )}
        </Card>
      </div>
    </section>
  )

  /* ==========================================================================
     VISTA DETALLE DE CUENTA LÍQUIDA O TARJETA DE CRÉDITO
     ========================================================================== */
  const renderAccountDetail = (account: FinanceAccountSnapshot) => {
    const isCredit = isCreditAccountType(account.type)
    const accountMovements = filterFinanceMovements(movements, {
      period: 'all',
      todayKey: now.dateKey,
      accountId: account.id,
    })

    return (
      <section className="mod-screen" aria-label={`Detalle de cuenta ${account.name}`}>
        <div className="task-screen-nav">
          <button
            type="button"
            className="secondary task-back-btn"
            onClick={() => {
              setSelectedAccountId(null)
              setConfirmDeleteAccountId(null)
              setDeleteError(null)
            }}
          >
            ← Volver a Finanzas
          </button>
          <div className="task-screen-nav-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setActiveModal({ kind: 'opening_balance', account })}
            >
              Saldo inicial
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setActiveModal({ kind: 'account_form', editing: account })}
            >
              Editar cuenta
            </button>
            {isCredit ? (
              <>
                <button
                  type="button"
                  className="secondary"
                  onClick={() =>
                    setActiveModal({ kind: 'credit_purchase', defaultCardId: account.id })
                  }
                >
                  ＋ Compra
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={account.creditUsed <= 0}
                  onClick={() =>
                    setActiveModal({ kind: 'credit_payment', defaultCardId: account.id })
                  }
                >
                  ✓ Pagar tarjeta
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setActiveModal({ kind: 'income', defaultAccountId: account.id })}
                >
                  ＋ Ingreso
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setActiveModal({ kind: 'expense', defaultAccountId: account.id })}
                >
                  － Gasto
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => setActiveModal({ kind: 'transfer', defaultSourceId: account.id })}
                >
                  ⇄ Transferir
                </button>
              </>
            )}
          </div>
        </div>

        {feedback && (
          <div className="notice-bar" role="status">
            <span>{feedback}</span>
          </div>
        )}
        {deleteError && <p className="form-error">{deleteError}</p>}

        <div className="card mod-hero-card">
          <div className="mod-hero-head">
            <div className="mod-hero-title-group">
              <div className="mod-badges-row">
                <span className="tag">{FINANCE_ACCOUNT_TYPE_LABELS[account.type]}</span>
                {account.institution && <span className="tag">{account.institution}</span>}
                <span className="tag">{account.currency}</span>
                {!isCredit && (
                  <span className="tag">
                    {FINANCE_GMF_STATUS_SHORT_LABELS[normalizeGmfConfig(account.gmfConfig).status]}
                  </span>
                )}
              </div>
              <h1 className="mod-detail-title">{account.name}</h1>
              <p className="mod-detail-subtitle">
                {isCredit
                  ? `Cupo total ${formatCurrencyCOP(account.creditLimit)} · Utilización ${account.creditUtilizationPercent}%`
                  : (() => {
                      const gmf = normalizeGmfConfig(account.gmfConfig)
                      const gmfText =
                        gmf.status === 'active'
                          ? `GMF activo (${formatGmfRateLabel(gmf.rate)})`
                          : FINANCE_GMF_STATUS_LABELS[gmf.status]
                      return `Saldo inicial: ${formatCurrencyCOP(account.openingBalance)} · ${gmfText}`
                    })()}
              </p>
            </div>

            {isCredit ? (
              <div className="mod-kpi-row">
                <div className="mod-kpi-box">
                  <span className="mod-kpi-label">Cupo total</span>
                  <strong>{formatCurrencyCOP(account.creditLimit)}</strong>
                </div>
                <div className="mod-kpi-box">
                  <span className="mod-kpi-label">Utilizado / Deuda</span>
                  <strong className="fin-val-expense">
                    {formatCurrencyCOP(account.creditUsed)}
                  </strong>
                </div>
                <div className="mod-kpi-box">
                  <span className="mod-kpi-label">Disponible</span>
                  <strong className="fin-val-income">
                    {formatCurrencyCOP(account.creditAvailable)}
                  </strong>
                </div>
              </div>
            ) : (
              <div className="mod-kpi-row">
                <div className="mod-kpi-box">
                  <span className="mod-kpi-label">Saldo disponible</span>
                  <strong className={account.currentBalance < 0 ? 'fin-val-expense' : 'fin-val-income'}>
                    {formatCurrencyCOP(account.currentBalance)}
                  </strong>
                </div>
                <div className="mod-kpi-box">
                  <span className="mod-kpi-label">Movimientos</span>
                  <strong>{accountMovements.length}</strong>
                </div>
              </div>
            )}
          </div>

          {isCredit && (
            <div
              className="progress"
              aria-label={`Utilización ${account.creditUtilizationPercent}%`}
            >
              <span
                style={{
                  width: `${Math.min(100, Math.max(0, account.creditUtilizationPercent))}%`,
                }}
              />
            </div>
          )}
        </div>

        <Card title={`Historial de ${account.name}`} badge={`${accountMovements.length} registros`}>
          {accountMovements.length > 0 ? (
            <div className="fin-movement-list">
              {accountMovements.map((m) => renderMovementRow(m))}
            </div>
          ) : (
            <div className="empty" style={{ padding: '24px 12px' }}>
              <strong>Sin movimientos en esta cuenta</strong>
              Registra el saldo inicial o crea un movimiento para comenzar.
            </div>
          )}
        </Card>

        {account.id !== TITHE_ACCOUNT_ID && (
          <Card title="Administración de cuenta">
            {confirmDeleteAccountId === account.id ? (
              <div className="inline-confirm">
                <span>¿Eliminar la cuenta «{account.name}»? (Conserva el historial existente)</span>
                <div className="inline-confirm-actions">
                  <button
                    type="button"
                    className="secondary tiny"
                    onClick={() => {
                      setConfirmDeleteAccountId(null)
                      setDeleteError(null)
                    }}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="danger-btn tiny"
                    onClick={() => {
                      try {
                        onDeleteAccount(account.id)
                        setSelectedAccountId(null)
                        setConfirmDeleteAccountId(null)
                        setDeleteError(null)
                        showNotice(`Cuenta «${account.name}» eliminada.`)
                      } catch (err) {
                        setDeleteError(
                          err instanceof Error ? err.message : 'No se pudo eliminar la cuenta.',
                        )
                        setConfirmDeleteAccountId(null)
                      }
                    }}
                  >
                    Sí, eliminar
                  </button>
                </div>
              </div>
            ) : (
              <div className="fin-admin-row">
                <p className="task-meta" style={{ margin: 0 }}>
                  Solo puedes eliminar cuentas con saldo $0 y sin deuda pendiente.
                </p>
                <button
                  type="button"
                  className="danger-btn tiny"
                  onClick={() => {
                    setDeleteError(null)
                    setConfirmDeleteAccountId(account.id)
                  }}
                >
                  Eliminar cuenta
                </button>
              </div>
            )}
          </Card>
        )}
      </section>
    )
  }

  const handleExportFinanceBackup = () => {
    const payload = financeMovementsRepository.exportBackupPayload()
    const filename = downloadFinanceBackupJson(payload, now.dateKey)
    showNotice(
      `Respaldo exportado (${filename}): ${payload.data.accounts.length} cuentas y ${payload.data.movements.length} movimientos.`,
    )
  }

  /* ==========================================================================
     MODALES COMPARTIDOS
     ========================================================================== */
  const renderModals = () => (
    <>
      {(activeModal?.kind === 'income' || activeModal?.kind === 'expense') && (
        <FinanceTransactionFlow
          key={`${activeModal.kind}:${activeModal.defaultAccountId ?? 'default'}`}
          kind={activeModal.kind}
          liquidAccounts={liquidAccounts}
          projects={projects}
          defaultDate={now.dateKey}
          defaultAccountId={activeModal.defaultAccountId}
          tithePending={titheSummary.pendingBalance}
          onClose={() => setActiveModal(null)}
          onSubmitIncome={(input) => {
            onRecordIncome(input)
            showNotice(
              input.subjectToTithe
                ? 'Ingreso registrado con obligación de diezmo del 10%.'
                : 'Ingreso registrado correctamente.',
            )
          }}
          onSubmitExpense={(input) => {
            onRecordExpense(input)
            showNotice('Gasto registrado correctamente.')
          }}
        />
      )}

      <Modal
        isOpen={activeModal?.kind === 'transfer'}
        title="Transferir entre cuentas"
        onClose={() => setActiveModal(null)}
      >
        {activeModal?.kind === 'transfer' && (
          <TransferModalForm
            liquidAccounts={liquidAccounts}
            defaultDate={now.dateKey}
            defaultSourceId={activeModal.defaultSourceId}
            onClose={() => setActiveModal(null)}
            onSubmit={(input) => {
              onRecordTransfer(input)
              showNotice('Transferencia completada sin duplicar ingresos ni gastos.')
            }}
          />
        )}
      </Modal>

      <Modal
        isOpen={activeModal?.kind === 'tithe_settlement'}
        title="Liquidar diezmo"
        onClose={() => setActiveModal(null)}
      >
        {activeModal?.kind === 'tithe_settlement' && (
          <TitheSettlementModalForm
            liquidAccounts={liquidAccounts}
            titheSummary={titheSummary}
            defaultDate={now.dateKey}
            defaultObligationId={activeModal.defaultObligationId}
            onClose={() => setActiveModal(null)}
            onSubmit={(input) => {
              onRecordTitheSettlement(input)
              showNotice('Abono de diezmo registrado correctamente.')
            }}
          />
        )}
      </Modal>

      <Modal
        isOpen={activeModal?.kind === 'opening_tithe'}
        title={
          activeModal?.kind === 'opening_tithe' && activeModal.editing
            ? 'Editar obligación inicial de diezmo'
            : 'Registrar saldo inicial de diezmo pendiente'
        }
        onClose={() => setActiveModal(null)}
      >
        {activeModal?.kind === 'opening_tithe' && (
          <OpeningTitheModalForm
            editingProgress={activeModal.editing}
            defaultDate={now.dateKey}
            onClose={() => setActiveModal(null)}
            onCreate={(input) => {
              onCreateOpeningTithe(input)
              showNotice(
                'Obligación inicial de diezmo registrada como dinero comprometido (sin crear ingreso).',
              )
            }}
            onUpdate={(id, patch) => {
              onUpdateOpeningTithe(id, patch)
              showNotice('Obligación inicial de diezmo actualizada.')
            }}
          />
        )}
      </Modal>

      <Modal
        isOpen={activeModal?.kind === 'credit_purchase'}
        title="Registrar compra con tarjeta"
        onClose={() => setActiveModal(null)}
      >
        {activeModal?.kind === 'credit_purchase' && (
          <CreditPurchaseModalForm
            creditAccounts={creditAccounts}
            projects={projects}
            defaultDate={now.dateKey}
            defaultCardId={activeModal.defaultCardId}
            onClose={() => setActiveModal(null)}
            onSubmit={(input) => {
              onRecordCreditPurchase(input)
              showNotice('Compra con tarjeta registrada.')
            }}
          />
        )}
      </Modal>

      <Modal
        isOpen={activeModal?.kind === 'credit_payment'}
        title="Pagar tarjeta de crédito"
        onClose={() => setActiveModal(null)}
      >
        {activeModal?.kind === 'credit_payment' && (
          <CreditPaymentModalForm
            creditAccounts={creditAccounts}
            liquidAccounts={liquidAccounts}
            defaultDate={now.dateKey}
            defaultCardId={activeModal.defaultCardId}
            onClose={() => setActiveModal(null)}
            onSubmit={(input) => {
              onRecordCreditPayment(input)
              showNotice('Pago de tarjeta registrado sin duplicar gastos.')
            }}
          />
        )}
      </Modal>

      <Modal
        isOpen={activeModal?.kind === 'account_form'}
        title={
          activeModal?.kind === 'account_form' && activeModal.editing
            ? `Editar cuenta — ${activeModal.editing.name}`
            : 'Nueva cuenta financiera'
        }
        onClose={() => setActiveModal(null)}
      >
        {activeModal?.kind === 'account_form' && (
          <AccountModalForm
            editingAccount={activeModal.editing}
            defaultDate={now.dateKey}
            onClose={() => setActiveModal(null)}
            onCreate={(input, dateKey) => {
              onCreateAccount(input, dateKey)
              showNotice(`Cuenta «${input.name.trim()}» creada.`)
            }}
            onUpdate={(id, patch) => {
              onUpdateAccount(id, patch)
              showNotice('Cuenta actualizada.')
            }}
          />
        )}
      </Modal>

      <Modal
        isOpen={activeModal?.kind === 'opening_balance'}
        title={
          activeModal?.kind === 'opening_balance'
            ? `Saldo inicial — ${activeModal.account.name}`
            : 'Saldo inicial'
        }
        onClose={() => setActiveModal(null)}
      >
        {activeModal?.kind === 'opening_balance' && (
          <OpeningBalanceModalForm
            account={activeModal.account}
            defaultDate={now.dateKey}
            onClose={() => setActiveModal(null)}
            onSubmit={(accountId, amount, dateKey, notes) => {
              onSetOpeningBalance(accountId, amount, dateKey, notes)
              showNotice('Saldo inicial actualizado en el historial.')
            }}
          />
        )}
      </Modal>

      <Modal
        isOpen={Boolean(detailMovement)}
        title="Detalle del movimiento"
        onClose={() => setActiveModal(null)}
      >
        {detailMovement && (
          <MovementDetailModalContent
            movement={detailMovement}
            accountsMap={accountsMap}
            projectsMap={projectsMap}
            tithePending={titheSummary.pendingBalance}
            defaultDate={now.dateKey}
            onClose={() => setActiveModal(null)}
            onReverse={(id, dateKey, reason) => {
              onReverseMovement(id, dateKey, reason)
              showNotice('Movimiento revertido explícitamente y saldos restablecidos.')
            }}
          />
        )}
      </Modal>
    </>
  )

  if (selectedAccount) {
    return (
      <>
        {isTitheAccountType(selectedAccount.type)
          ? renderTitheDetail()
          : renderAccountDetail(selectedAccount)}
        {renderModals()}
      </>
    )
  }

  /* ==========================================================================
     VISTA PRINCIPAL DE FINANZAS
     ========================================================================== */
  return (
    <section className="mod-screen" aria-label="Finanzas">
      <PageHeader
        title={meta.title}
        subtitle="Cuentas, diezmo selectivo, transferencias, tarjetas de crédito e historial local."
        actionLabel="＋ Ingreso"
        onAction={() => setActiveModal({ kind: 'income' })}
      />

      {feedback && (
        <div className="notice-bar" role="status">
          <span>{feedback}</span>
        </div>
      )}

      {/* 1. Resumen patrimonial superior */}
      <div className="fin-overview-grid" aria-label="Resumen patrimonial">
        <div className="card mod-stat-card fin-stat-card--hero">
          <span className="mod-kpi-label">Dinero disponible neto</span>
          <strong
            className={`mod-stat-value${
              overview.netAvailableMoney < 0 ? ' fin-val-expense' : ' fin-val-income'
            }`}
          >
            {formatCurrencyCOP(overview.netAvailableMoney)}
          </strong>
          <span className="task-meta">Efectivo y digitales menos diezmo pendiente</span>
        </div>

        <div className="card mod-stat-card">
          <span className="mod-kpi-label">Efectivo y digitales</span>
          <strong className="mod-stat-value">{formatCurrencyCOP(overview.totalLiquidAssets)}</strong>
          <span className="task-meta">
            {liquidAccounts.length} {liquidAccounts.length === 1 ? 'cuenta' : 'cuentas'} de dinero
            propio
          </span>
        </div>

        <button
          type="button"
          className="card mod-stat-card fin-stat-card--clickable"
          onClick={() => setSelectedAccountId(TITHE_ACCOUNT_ID)}
        >
          <span className="mod-kpi-label">Diezmo pendiente</span>
          <strong className="mod-stat-value fin-val-tithe">
            {formatCurrencyCOP(overview.tithePending)}
          </strong>
          <span className="task-meta">Obligación separada · ver detalle ›</span>
        </button>

        <div className="card mod-stat-card">
          <span className="mod-kpi-label">Deuda de tarjetas</span>
          <strong
            className={`mod-stat-value${overview.totalCreditDebt > 0 ? ' fin-val-expense' : ''}`}
          >
            {formatCurrencyCOP(overview.totalCreditDebt)}
          </strong>
          <span className="task-meta">
            {creditAccounts.length}{' '}
            {creditAccounts.length === 1 ? 'tarjeta activa' : 'tarjetas activas'}
          </span>
        </div>

        <div className="card mod-stat-card">
          <span className="mod-kpi-label">Cupo crédito disponible</span>
          <strong className="mod-stat-value">{formatCurrencyCOP(overview.totalCreditAvailable)}</strong>
          <span className="task-meta">Línea de crédito · no es dinero propio</span>
        </div>
      </div>

      {/* 2. Acciones rápidas */}
      <div className="fin-actions-bar" role="group" aria-label="Acciones rápidas de Finanzas">
        <button
          type="button"
          className="primary fin-action-chip"
          onClick={() => setActiveModal({ kind: 'income' })}
        >
          ＋ Nuevo ingreso
        </button>
        <button
          type="button"
          className="secondary fin-action-chip"
          onClick={() => setActiveModal({ kind: 'expense' })}
        >
          － Nuevo gasto
        </button>
        <button
          type="button"
          className="secondary fin-action-chip"
          onClick={() => setActiveModal({ kind: 'transfer' })}
        >
          ⇄ Transferir
        </button>
        <button
          type="button"
          className="secondary fin-action-chip"
          onClick={() => setActiveModal({ kind: 'credit_purchase' })}
        >
          Compra con tarjeta
        </button>
        <button
          type="button"
          className="secondary fin-action-chip"
          onClick={() => setActiveModal({ kind: 'credit_payment' })}
        >
          Pagar tarjeta
        </button>
        <button
          type="button"
          className="secondary fin-action-chip fin-action-chip--tithe"
          onClick={() => setActiveModal({ kind: 'tithe_settlement' })}
        >
          ✦ Liquidar diezmo
        </button>
        <button
          type="button"
          className="secondary fin-action-chip"
          onClick={() => setActiveModal({ kind: 'account_form', editing: null })}
        >
          ＋ Crear cuenta
        </button>
        <button
          type="button"
          className="secondary fin-action-chip"
          onClick={handleExportFinanceBackup}
        >
          ↓ Respaldo JSON
        </button>
      </div>

      {/* 3. Cuentas y Tarjetas */}
      <div className="fin-accounts-section">
        <div className="fin-section-head">
          <h2>Tus cuentas</h2>
          <span className="task-meta">
            Toca cualquier cuenta para ver su historial o registrar su saldo inicial
          </span>
        </div>

        <div className="fin-accounts-grid">
          {liquidAccounts.map((acc) => (
            <div key={acc.id} className="card fin-account-card">
              <div
                className="fin-account-clickable"
                role="button"
                tabIndex={0}
                onClick={() => setSelectedAccountId(acc.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setSelectedAccountId(acc.id)
                  }
                }}
              >
                <div className="fin-account-top">
                  <div className="fin-account-name-col">
                    <strong>{acc.name}</strong>
                    <span className="task-meta">
                      {FINANCE_ACCOUNT_TYPE_LABELS[acc.type]}
                      {acc.institution ? ` · ${acc.institution}` : ''}
                    </span>
                  </div>
                  <span className="tag">
                    {FINANCE_GMF_STATUS_SHORT_LABELS[normalizeGmfConfig(acc.gmfConfig).status]}
                  </span>
                </div>
                <div
                  className={`fin-account-balance${
                    acc.currentBalance < 0 ? ' fin-val-expense' : ''
                  }`}
                >
                  {formatCurrencyCOP(acc.currentBalance)}
                </div>
                <div className="fin-account-foot">
                  <span>Saldo inicial: {formatCurrencyCOP(acc.openingBalance)}</span>
                  <span>Detalle ›</span>
                </div>
              </div>
              <div className="fin-account-quick">
                <button
                  type="button"
                  className="secondary tiny"
                  onClick={() => setActiveModal({ kind: 'opening_balance', account: acc })}
                >
                  Saldo inicial
                </button>
                <button
                  type="button"
                  className="secondary tiny"
                  onClick={() => setActiveModal({ kind: 'income', defaultAccountId: acc.id })}
                >
                  ＋ Ingreso
                </button>
                <button
                  type="button"
                  className="secondary tiny"
                  onClick={() => setActiveModal({ kind: 'expense', defaultAccountId: acc.id })}
                >
                  － Gasto
                </button>
              </div>
            </div>
          ))}

          {/* Tarjeta especial Diezmo */}
          {titheAccount && (
            <div className="card fin-account-card fin-account-card--tithe">
              <div
                className="fin-account-clickable"
                role="button"
                tabIndex={0}
                onClick={() => setSelectedAccountId(titheAccount.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setSelectedAccountId(titheAccount.id)
                  }
                }}
              >
                <div className="fin-account-top">
                  <div className="fin-account-name-col">
                    <strong>{titheAccount.name}</strong>
                    <span className="task-meta">Obligación pendiente (no suma al patrimonio)</span>
                  </div>
                  <span className="fin-type-pill fin-type-pill--tithe_settlement">Especial</span>
                </div>
                <div className="fin-account-balance fin-val-tithe">
                  {formatCurrencyCOP(titheSummary.pendingBalance)}
                </div>
                <div className="fin-account-foot">
                  <span>
                    Generado {formatCurrencyCOP(titheSummary.totalGenerated)} · Pagado{' '}
                    {formatCurrencyCOP(titheSummary.totalSettled)}
                  </span>
                  <span>Detalle ›</span>
                </div>
              </div>
              <div className="fin-account-quick">
                <button
                  type="button"
                  className="secondary tiny"
                  onClick={() => setActiveModal({ kind: 'opening_tithe', editing: null })}
                >
                  ＋ Saldo anterior
                </button>
                <button
                  type="button"
                  className="secondary tiny"
                  onClick={() => setSelectedAccountId(titheAccount.id)}
                >
                  Ver historial
                </button>
                <button
                  type="button"
                  className="primary tiny"
                  disabled={titheSummary.pendingBalance <= 0}
                  onClick={() => setActiveModal({ kind: 'tithe_settlement' })}
                >
                  Liquidar diezmo
                </button>
              </div>
            </div>
          )}

          {/* Tarjetas de crédito */}
          {creditAccounts.map((card) => (
            <div key={card.id} className="card fin-account-card fin-account-card--credit">
              <div
                className="fin-account-clickable"
                role="button"
                tabIndex={0}
                onClick={() => setSelectedAccountId(card.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setSelectedAccountId(card.id)
                  }
                }}
              >
                <div className="fin-account-top">
                  <div className="fin-account-name-col">
                    <strong>{card.name}</strong>
                    <span className="task-meta">
                      Tarjeta de crédito{card.institution ? ` · ${card.institution}` : ''}
                    </span>
                  </div>
                  <span className="tag">{card.creditUtilizationPercent}% uso</span>
                </div>
                <div className="fin-credit-metrics">
                  <div>
                    <span className="task-meta">Utilizado</span>
                    <strong className="fin-val-expense">
                      {formatCurrencyCOP(card.creditUsed)}
                    </strong>
                  </div>
                  <div>
                    <span className="task-meta">Disponible</span>
                    <strong className="fin-val-income">
                      {formatCurrencyCOP(card.creditAvailable)}
                    </strong>
                  </div>
                  <div>
                    <span className="task-meta">Cupo total</span>
                    <strong>{formatCurrencyCOP(card.creditLimit)}</strong>
                  </div>
                </div>
                <div
                  className="progress"
                  aria-label={`Utilización ${card.creditUtilizationPercent}%`}
                >
                  <span
                    style={{
                      width: `${Math.min(100, Math.max(0, card.creditUtilizationPercent))}%`,
                    }}
                  />
                </div>
              </div>
              <div className="fin-account-quick">
                <button
                  type="button"
                  className="secondary tiny"
                  onClick={() =>
                    setActiveModal({ kind: 'credit_purchase', defaultCardId: card.id })
                  }
                >
                  ＋ Compra
                </button>
                <button
                  type="button"
                  className="primary tiny"
                  disabled={card.creditUsed <= 0}
                  onClick={() =>
                    setActiveModal({ kind: 'credit_payment', defaultCardId: card.id })
                  }
                >
                  Pagar tarjeta
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 4. Reporte del período + Filtros + Historial */}
      <div className="tabs" role="tablist" aria-label="Período financiero">
        {PERIOD_OPTIONS.map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={period === p}
            className={period === p ? 'active' : undefined}
            onClick={() => {
              setPeriod(p)
              setDateFilter('')
            }}
          >
            {FINANCE_PERIOD_LABELS[p]}
          </button>
        ))}
      </div>

      <div className="fin-kpi-grid" aria-label="Reporte del período">
        <div className="card mod-stat-card">
          <span className="mod-kpi-label">Ingresos del período</span>
          <strong className="mod-stat-value fin-val-income">
            {formatCurrencyCOP(report.totalIncome)}
          </strong>
          <span className="task-meta">
            {report.incomeCount} {report.incomeCount === 1 ? 'ingreso' : 'ingresos'}
            {report.titheGeneratedInPeriod > 0
              ? ` · Neto 90%: ${formatCurrencyCOP(report.netIncomeForPlanning)}`
              : ''}
          </span>
        </div>

        <div className="card mod-stat-card">
          <span className="mod-kpi-label">Gastos del período</span>
          <strong className="mod-stat-value fin-val-expense">
            {formatCurrencyCOP(report.totalExpense)}
          </strong>
          <span className="task-meta">
            {report.expenseCount} {report.expenseCount === 1 ? 'gasto' : 'gastos'} (sin duplicar
            pagos ni transferencias)
            {report.totalGmf > 0 ? ` · GMF período: ${formatCurrencyCOP(report.totalGmf)}` : ''}
          </span>
        </div>

        <div className="card mod-stat-card">
          <span className="mod-kpi-label">Balance del período</span>
          <strong
            className={`mod-stat-value${
              report.balance > 0
                ? ' fin-val-income'
                : report.balance < 0
                  ? ' fin-val-expense'
                  : ''
            }`}
          >
            {formatCurrencyCOP(report.balance)}
          </strong>
          <span className="task-meta">
            {dateFilter
              ? `Fecha: ${formatShortDueDate(dateFilter, now.dateKey)}`
              : FINANCE_PERIOD_LABELS[period]}
          </span>
        </div>
      </div>

      {/* Filtros */}
      <div className="card fin-filters-card">
        <div className="fin-filters-grid fin-filters-grid--5">
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="fin-filter-acc">Cuenta</label>
            <select
              id="fin-filter-acc"
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
            >
              <option value="all">Todas las cuentas</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
              {hasLegacyUnassigned && (
                <option value="unassigned">Históricos sin cuenta asignada</option>
              )}
            </select>
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="fin-filter-type">Tipo</label>
            <select
              id="fin-filter-type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as FinanceMovementType | 'all')}
            >
              <option value="all">Todos los tipos</option>
              {MOVEMENT_TYPE_FILTERS.map((t) => (
                <option key={t} value={t}>
                  {FINANCE_MOVEMENT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="fin-filter-cat">Categoría</label>
            <select
              id="fin-filter-cat"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="all">Todas</option>
              {allCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="fin-filter-proj">Proyecto</label>
            <select
              id="fin-filter-proj"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
            >
              <option value="all">Todos</option>
              <option value="none">Personal / sin proyecto</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="fin-filter-date">Fecha exacta</label>
            <input
              id="fin-filter-date"
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
          </div>
        </div>

        {hasActiveFilters && (
          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              className="secondary tiny"
              onClick={() => {
                setAccountFilter('all')
                setTypeFilter('all')
                setCategoryFilter('all')
                setProjectFilter('all')
                setDateFilter('')
              }}
            >
              Limpiar filtros
            </button>
          </div>
        )}
      </div>

      {/* Historial y Distribución */}
      <div className="grid">
        <Card
          title="Historial de movimientos"
          badge={`${filteredMovements.length} ${
            filteredMovements.length === 1 ? 'registro' : 'registros'
          }`}
        >
          {filteredMovements.length > 0 ? (
            <div className="fin-movement-list">
              {filteredMovements.map((m) => renderMovementRow(m))}
            </div>
          ) : (
            <div className="empty" style={{ padding: '32px 14px' }}>
              <strong>
                {movements.length === 0
                  ? 'Aún no hay movimientos registrados'
                  : 'Sin movimientos con los filtros actuales'}
              </strong>
              {movements.length === 0
                ? 'Empieza registrando el saldo inicial de tus cuentas o tu primer ingreso/gasto real.'
                : 'Cambia el período o limpia los filtros para consultar todo el historial.'}
            </div>
          )}
        </Card>

        <Card title="Gastos por categoría" badge={formatCurrencyCOP(report.totalExpense)}>
          {report.expensesByCategory.length > 0 ? (
            <div className="fin-breakdown-list">
              {report.expensesByCategory.map((item) => (
                <div key={item.category} className="fin-breakdown-item">
                  <div className="fin-breakdown-head">
                    <strong>{item.category}</strong>
                    <span>
                      {formatCurrencyCOP(item.total)} ({item.percent}%)
                    </span>
                  </div>
                  <div
                    className="progress"
                    style={{ marginTop: 6 }}
                    aria-label={`${item.category} ${item.percent}%`}
                  >
                    <span style={{ width: `${item.percent}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty" style={{ padding: '24px 12px' }}>
              <strong>Sin gastos en este período</strong>
              Registra gastos o compras con tarjeta para ver su distribución por categoría.
            </div>
          )}
        </Card>
      </div>

      {renderModals()}
    </section>
  )
}
