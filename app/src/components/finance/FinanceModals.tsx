import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  CREATABLE_ACCOUNT_TYPES,
  FINANCE_ACCOUNT_TYPE_LABELS,
  isCreditAccountType,
  isLiquidAccountType,
} from '../../services/repositories/financeAccountsRepository'
import {
  EXPENSE_CATEGORIES,
  FINANCE_MOVEMENT_TYPE_LABELS,
  formatCurrencyCOP,
  INCOME_CATEGORIES,
  type RecordCreditPaymentInput,
  type RecordCreditPurchaseInput,
  type RecordExpenseInput,
  type RecordIncomeInput,
  type RecordTitheSettlementInput,
  type RecordTransferInput,
} from '../../services/repositories/financeMovementsRepository'
import { calculateTitheBreakdown } from '../../services/repositories/titheRepository'
import type {
  FinanceAccount,
  FinanceAccountInput,
  FinanceAccountSnapshot,
  FinanceAccountType,
  FinanceMovementItem,
  ProjectItem,
  TitheSummary,
} from '../../types/agenda'
import { formatShortDueDate } from '../../utils/dateTime'

function parseInputAmount(raw: string): number {
  const cleaned = raw.replace(/[^\d]/g, '')
  if (!cleaned) return 0
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0
}

/* ============================================================================
   1. Registrar Ingreso (con diezmo selectivo)
   ============================================================================ */
export function IncomeModalForm({
  liquidAccounts,
  projects,
  defaultDate,
  defaultAccountId,
  tithePending,
  onClose,
  onSubmit,
}: {
  liquidAccounts: FinanceAccountSnapshot[]
  projects: ProjectItem[]
  defaultDate: string
  defaultAccountId?: string
  tithePending: number
  onClose: () => void
  onSubmit: (input: RecordIncomeInput) => void
}) {
  const [accountId, setAccountId] = useState(
    defaultAccountId && liquidAccounts.some((a) => a.id === defaultAccountId)
      ? defaultAccountId
      : (liquidAccounts[0]?.id ?? ''),
  )
  const [description, setDescription] = useState('')
  const [amountRaw, setAmountRaw] = useState('')
  const [category, setCategory] = useState(INCOME_CATEGORIES[0])
  const [date, setDate] = useState(defaultDate)
  const [subjectToTithe, setSubjectToTithe] = useState(false)
  const [projectId, setProjectId] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  const selectedAccount = liquidAccounts.find((a) => a.id === accountId) ?? null
  const amount = parseInputAmount(amountRaw)
  const titheCalc = calculateTitheBreakdown(amount)

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    try {
      onSubmit({
        destinationAccountId: accountId,
        description,
        amount,
        category,
        date,
        subjectToTithe,
        projectId: projectId || null,
        notes: notes.trim() || undefined,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el ingreso.')
    }
  }

  return (
    <form className="modal-form" onSubmit={handleSubmit}>
      <div className="modal-form-body">
        {error && <p className="form-error">{error}</p>}

        <div className="field">
          <label htmlFor="fin-inc-account">Cuenta receptora</label>
          <select
            id="fin-inc-account"
            value={accountId}
            onChange={(e) => {
              setAccountId(e.target.value)
              setError('')
            }}
          >
            {liquidAccounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name} ({formatCurrencyCOP(acc.currentBalance)})
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="fin-inc-desc">Descripción</label>
          <input
            id="fin-inc-desc"
            type="text"
            value={description}
            onChange={(e) => {
              setDescription(e.target.value)
              setError('')
            }}
            placeholder="Ej. Pago cliente, sesión fotográfica, honorarios…"
            required
          />
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="fin-inc-amount">Valor bruto (COP)</label>
            <input
              id="fin-inc-amount"
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              value={amountRaw}
              onChange={(e) => {
                setAmountRaw(e.target.value)
                setError('')
              }}
              placeholder="Ej. 1000000"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="fin-inc-date">Fecha</label>
            <input
              id="fin-inc-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="field">
          <label>¿Este ingreso está sujeto a diezmo?</label>
          <div className="segmented" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <button
              type="button"
              className={`segmented-btn${!subjectToTithe ? ' active' : ''}`}
              onClick={() => setSubjectToTithe(false)}
            >
              No
            </button>
            <button
              type="button"
              className={`segmented-btn${subjectToTithe ? ' active' : ''}`}
              onClick={() => setSubjectToTithe(true)}
            >
              Sí (10%)
            </button>
          </div>
        </div>

        {selectedAccount && amount > 0 && (
          <div className="fin-preview-box" role="status">
            <div className="fin-preview-title">Impacto del movimiento</div>
            <div className="fin-preview-row">
              <span>{selectedAccount.name}</span>
              <strong>
                {formatCurrencyCOP(selectedAccount.currentBalance)} →{' '}
                {formatCurrencyCOP(selectedAccount.currentBalance + amount)}
              </strong>
            </div>
            {subjectToTithe && (
              <>
                <div className="fin-preview-row">
                  <span>Obligación de diezmo (10%)</span>
                  <strong className="fin-val-tithe">
                    {formatCurrencyCOP(tithePending)} →{' '}
                    {formatCurrencyCOP(tithePending + titheCalc.titheAmount)} (+
                    {formatCurrencyCOP(titheCalc.titheAmount)})
                  </strong>
                </div>
                <div className="fin-preview-row">
                  <span>Ingreso neto disponible (90%)</span>
                  <strong className="fin-val-income">
                    {formatCurrencyCOP(titheCalc.netIncomeAmount)}
                  </strong>
                </div>
              </>
            )}
          </div>
        )}

        <div className="field-row">
          <div className="field">
            <label htmlFor="fin-inc-cat">Categoría</label>
            <select
              id="fin-inc-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {INCOME_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="fin-inc-proj">Proyecto (opcional)</label>
            <select
              id="fin-inc-proj"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">Personal / sin proyecto</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <label htmlFor="fin-inc-notes">Notas (opcional)</label>
          <textarea
            id="fin-inc-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Referencia, factura o detalle adicional…"
          />
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="primary">
          Registrar ingreso
        </button>
      </div>
    </form>
  )
}

/* ============================================================================
   2. Registrar Gasto Ordinario
   ============================================================================ */
export function ExpenseModalForm({
  liquidAccounts,
  projects,
  defaultDate,
  defaultAccountId,
  onClose,
  onSubmit,
}: {
  liquidAccounts: FinanceAccountSnapshot[]
  projects: ProjectItem[]
  defaultDate: string
  defaultAccountId?: string
  onClose: () => void
  onSubmit: (input: RecordExpenseInput) => void
}) {
  const [accountId, setAccountId] = useState(
    defaultAccountId && liquidAccounts.some((a) => a.id === defaultAccountId)
      ? defaultAccountId
      : (liquidAccounts[0]?.id ?? ''),
  )
  const [description, setDescription] = useState('')
  const [amountRaw, setAmountRaw] = useState('')
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0])
  const [date, setDate] = useState(defaultDate)
  const [projectId, setProjectId] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  const selectedAccount = liquidAccounts.find((a) => a.id === accountId) ?? null
  const amount = parseInputAmount(amountRaw)
  const afterBalance = selectedAccount ? selectedAccount.currentBalance - amount : 0

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    try {
      onSubmit({
        sourceAccountId: accountId,
        description,
        amount,
        category,
        date,
        projectId: projectId || null,
        notes: notes.trim() || undefined,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el gasto.')
    }
  }

  return (
    <form className="modal-form" onSubmit={handleSubmit}>
      <div className="modal-form-body">
        {error && <p className="form-error">{error}</p>}

        <div className="field">
          <label htmlFor="fin-exp-account">Cuenta de origen</label>
          <select
            id="fin-exp-account"
            value={accountId}
            onChange={(e) => {
              setAccountId(e.target.value)
              setError('')
            }}
          >
            {liquidAccounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name} ({formatCurrencyCOP(acc.currentBalance)})
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="fin-exp-desc">Descripción</label>
          <input
            id="fin-exp-desc"
            type="text"
            value={description}
            onChange={(e) => {
              setDescription(e.target.value)
              setError('')
            }}
            placeholder="Ej. Almuerzo, transporte, suscripción…"
            required
          />
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="fin-exp-amount">Valor (COP)</label>
            <input
              id="fin-exp-amount"
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              value={amountRaw}
              onChange={(e) => {
                setAmountRaw(e.target.value)
                setError('')
              }}
              placeholder="Ej. 45000"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="fin-exp-date">Fecha</label>
            <input
              id="fin-exp-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
        </div>

        {selectedAccount && amount > 0 && (
          <div className="fin-preview-box" role="status">
            <div className="fin-preview-title">Impacto del movimiento</div>
            <div className="fin-preview-row">
              <span>{selectedAccount.name}</span>
              <strong className={afterBalance < 0 ? 'fin-val-expense' : undefined}>
                {formatCurrencyCOP(selectedAccount.currentBalance)} →{' '}
                {formatCurrencyCOP(afterBalance)}
              </strong>
            </div>
            {afterBalance < 0 && !selectedAccount.allowNegative && (
              <p className="fin-preview-warn">
                Saldo insuficiente: esta cuenta no permite saldo negativo.
              </p>
            )}
          </div>
        )}

        <div className="field-row">
          <div className="field">
            <label htmlFor="fin-exp-cat">Categoría</label>
            <select
              id="fin-exp-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="fin-exp-proj">Proyecto (opcional)</label>
            <select
              id="fin-exp-proj"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">Personal / sin proyecto</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <label htmlFor="fin-exp-notes">Notas (opcional)</label>
          <textarea
            id="fin-exp-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Comprobante o detalle…"
          />
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="primary">
          Registrar gasto
        </button>
      </div>
    </form>
  )
}

/* ============================================================================
   3. Transferencia entre cuentas propias
   ============================================================================ */
export function TransferModalForm({
  liquidAccounts,
  defaultDate,
  defaultSourceId,
  onClose,
  onSubmit,
}: {
  liquidAccounts: FinanceAccountSnapshot[]
  defaultDate: string
  defaultSourceId?: string
  onClose: () => void
  onSubmit: (input: RecordTransferInput) => void
}) {
  const initialSource =
    defaultSourceId && liquidAccounts.some((a) => a.id === defaultSourceId)
      ? defaultSourceId
      : (liquidAccounts[0]?.id ?? '')
  const initialDest =
    liquidAccounts.find((a) => a.id !== initialSource)?.id ?? liquidAccounts[0]?.id ?? ''

  const [sourceAccountId, setSourceAccountId] = useState(initialSource)
  const [destinationAccountId, setDestinationAccountId] = useState(initialDest)
  const [amountRaw, setAmountRaw] = useState('')
  const [date, setDate] = useState(defaultDate)
  const [description, setDescription] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  const source = liquidAccounts.find((a) => a.id === sourceAccountId) ?? null
  const dest = liquidAccounts.find((a) => a.id === destinationAccountId) ?? null
  const amount = parseInputAmount(amountRaw)

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    try {
      onSubmit({
        sourceAccountId,
        destinationAccountId,
        amount,
        date,
        description: description.trim() || undefined,
        notes: notes.trim() || undefined,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la transferencia.')
    }
  }

  return (
    <form className="modal-form" onSubmit={handleSubmit}>
      <div className="modal-form-body">
        {error && <p className="form-error">{error}</p>}
        <p className="mod-helper-text">
          Mueve dinero entre cuentas propias sin contarlo como ingreso ni gasto. Para transferir a
          Diezmo usa <strong>Liquidar diezmo</strong>.
        </p>

        <div className="field-row">
          <div className="field">
            <label htmlFor="fin-trf-src">Cuenta de origen</label>
            <select
              id="fin-trf-src"
              value={sourceAccountId}
              onChange={(e) => {
                setSourceAccountId(e.target.value)
                setError('')
              }}
            >
              {liquidAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({formatCurrencyCOP(acc.currentBalance)})
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="fin-trf-dst">Cuenta de destino</label>
            <select
              id="fin-trf-dst"
              value={destinationAccountId}
              onChange={(e) => {
                setDestinationAccountId(e.target.value)
                setError('')
              }}
            >
              {liquidAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({formatCurrencyCOP(acc.currentBalance)})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="fin-trf-amount">Importe (COP)</label>
            <input
              id="fin-trf-amount"
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              value={amountRaw}
              onChange={(e) => {
                setAmountRaw(e.target.value)
                setError('')
              }}
              placeholder="Ej. 200000"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="fin-trf-date">Fecha</label>
            <input
              id="fin-trf-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
        </div>

        {source && dest && source.id !== dest.id && amount > 0 && (
          <div className="fin-preview-box" role="status">
            <div className="fin-preview-title">Saldos antes y después</div>
            <div className="fin-preview-row">
              <span>{source.name} (sale)</span>
              <strong
                className={
                  source.currentBalance - amount < 0 ? 'fin-val-expense' : undefined
                }
              >
                {formatCurrencyCOP(source.currentBalance)} →{' '}
                {formatCurrencyCOP(source.currentBalance - amount)}
              </strong>
            </div>
            <div className="fin-preview-row">
              <span>{dest.name} (entra)</span>
              <strong className="fin-val-income">
                {formatCurrencyCOP(dest.currentBalance)} →{' '}
                {formatCurrencyCOP(dest.currentBalance + amount)}
              </strong>
            </div>
          </div>
        )}

        <div className="field">
          <label htmlFor="fin-trf-desc">Descripción (opcional)</label>
          <input
            id="fin-trf-desc"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ej. Paso de Nequi a Daviplata"
          />
        </div>

        <div className="field">
          <label htmlFor="fin-trf-notes">Notas (opcional)</label>
          <textarea
            id="fin-trf-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Referencia opcional…"
          />
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="primary">
          Transferir
        </button>
      </div>
    </form>
  )
}

/* ============================================================================
   4. Liquidar Diezmo (total o parcial)
   ============================================================================ */
export function TitheSettlementModalForm({
  liquidAccounts,
  titheSummary,
  defaultDate,
  onClose,
  onSubmit,
}: {
  liquidAccounts: FinanceAccountSnapshot[]
  titheSummary: TitheSummary
  defaultDate: string
  onClose: () => void
  onSubmit: (input: RecordTitheSettlementInput) => void
}) {
  const bestDefault =
    liquidAccounts.find((a) => a.currentBalance > 0)?.id ?? liquidAccounts[0]?.id ?? ''
  const [sourceAccountId, setSourceAccountId] = useState(bestDefault)
  const [amountRaw, setAmountRaw] = useState(
    titheSummary.pendingBalance > 0 ? String(titheSummary.pendingBalance) : '',
  )
  const [date, setDate] = useState(defaultDate)
  const [description, setDescription] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  const source = liquidAccounts.find((a) => a.id === sourceAccountId) ?? null
  const amount = parseInputAmount(amountRaw)
  const remainingAfter = titheSummary.pendingBalance - amount

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    try {
      onSubmit({
        sourceAccountId,
        amount,
        date,
        description: description.trim() || undefined,
        notes: notes.trim() || undefined,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo liquidar el diezmo.')
    }
  }

  return (
    <form className="modal-form" onSubmit={handleSubmit}>
      <div className="modal-form-body">
        {error && <p className="form-error">{error}</p>}

        <div className="fin-preview-box">
          <div className="fin-preview-row">
            <span>Diezmo pendiente por liquidar</span>
            <strong className="fin-val-tithe">
              {formatCurrencyCOP(titheSummary.pendingBalance)}
            </strong>
          </div>
          <p className="task-meta" style={{ margin: '4px 0 0' }}>
            Se registra como liquidación de obligación, no como gasto ordinario ni ingreso nuevo.
          </p>
        </div>

        <div className="field">
          <label htmlFor="fin-tithe-src">Cuenta desde la que liquidas</label>
          <select
            id="fin-tithe-src"
            value={sourceAccountId}
            onChange={(e) => {
              setSourceAccountId(e.target.value)
              setError('')
            }}
          >
            {liquidAccounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name} ({formatCurrencyCOP(acc.currentBalance)})
              </option>
            ))}
          </select>
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="fin-tithe-amount">Importe a liquidar (COP)</label>
            <input
              id="fin-tithe-amount"
              type="number"
              inputMode="numeric"
              min="1"
              max={titheSummary.pendingBalance || undefined}
              step="1"
              value={amountRaw}
              onChange={(e) => {
                setAmountRaw(e.target.value)
                setError('')
              }}
              placeholder="Ej. 60000"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="fin-tithe-date">Fecha</label>
            <input
              id="fin-tithe-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
        </div>

        {titheSummary.pendingBalance > 0 && (
          <div className="fin-quick-amount-row">
            <button
              type="button"
              className="secondary tiny"
              onClick={() => setAmountRaw(String(Math.round(titheSummary.pendingBalance / 2)))}
            >
              50% ({formatCurrencyCOP(Math.round(titheSummary.pendingBalance / 2))})
            </button>
            <button
              type="button"
              className="secondary tiny"
              onClick={() => setAmountRaw(String(titheSummary.pendingBalance))}
            >
              Liquidar total ({formatCurrencyCOP(titheSummary.pendingBalance)})
            </button>
          </div>
        )}

        {source && amount > 0 && (
          <div className="fin-preview-box" role="status">
            <div className="fin-preview-title">Saldos antes y después</div>
            <div className="fin-preview-row">
              <span>{source.name}</span>
              <strong
                className={source.currentBalance - amount < 0 ? 'fin-val-expense' : undefined}
              >
                {formatCurrencyCOP(source.currentBalance)} →{' '}
                {formatCurrencyCOP(source.currentBalance - amount)}
              </strong>
            </div>
            <div className="fin-preview-row">
              <span>Diezmo pendiente</span>
              <strong className={remainingAfter < 0 ? 'fin-val-expense' : 'fin-val-tithe'}>
                {formatCurrencyCOP(titheSummary.pendingBalance)} →{' '}
                {formatCurrencyCOP(Math.max(0, remainingAfter))}
              </strong>
            </div>
            {remainingAfter < 0 && (
              <p className="fin-preview-warn">
                El importe supera el diezmo pendiente y será rechazado.
              </p>
            )}
          </div>
        )}

        <div className="field">
          <label htmlFor="fin-tithe-desc">Descripción (opcional)</label>
          <input
            id="fin-tithe-desc"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ej. Transferencia diezmo iglesia"
          />
        </div>

        <div className="field">
          <label htmlFor="fin-tithe-notes">Notas (opcional)</label>
          <textarea
            id="fin-tithe-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Comprobante o detalle…"
          />
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancelar
        </button>
        <button
          type="submit"
          className="primary"
          disabled={titheSummary.pendingBalance <= 0}
        >
          Confirmar liquidación
        </button>
      </div>
    </form>
  )
}

/* ============================================================================
   5. Compra con Tarjeta de Crédito
   ============================================================================ */
export function CreditPurchaseModalForm({
  creditAccounts,
  projects,
  defaultDate,
  defaultCardId,
  onClose,
  onSubmit,
}: {
  creditAccounts: FinanceAccountSnapshot[]
  projects: ProjectItem[]
  defaultDate: string
  defaultCardId?: string
  onClose: () => void
  onSubmit: (input: RecordCreditPurchaseInput) => void
}) {
  const [cardAccountId, setCardAccountId] = useState(
    defaultCardId && creditAccounts.some((c) => c.id === defaultCardId)
      ? defaultCardId
      : (creditAccounts[0]?.id ?? ''),
  )
  const [description, setDescription] = useState('')
  const [amountRaw, setAmountRaw] = useState('')
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0])
  const [date, setDate] = useState(defaultDate)
  const [projectId, setProjectId] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  const selectedCard = creditAccounts.find((c) => c.id === cardAccountId) ?? null
  const amount = parseInputAmount(amountRaw)
  const nextUsed = selectedCard ? selectedCard.creditUsed + amount : 0
  const nextAvailable = selectedCard ? selectedCard.creditLimit - nextUsed : 0

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    try {
      onSubmit({
        cardAccountId,
        description,
        amount,
        category,
        date,
        projectId: projectId || null,
        notes: notes.trim() || undefined,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la compra.')
    }
  }

  return (
    <form className="modal-form" onSubmit={handleSubmit}>
      <div className="modal-form-body">
        {error && <p className="form-error">{error}</p>}

        {creditAccounts.length === 0 ? (
          <div className="empty" style={{ padding: '20px 10px' }}>
            <strong>No tienes tarjetas de crédito registradas</strong>
            Crea primero una cuenta tipo Tarjeta de crédito desde el botón «＋ Cuenta».
          </div>
        ) : (
          <>
            <div className="field">
              <label htmlFor="fin-ccp-card">Tarjeta utilizada</label>
              <select
                id="fin-ccp-card"
                value={cardAccountId}
                onChange={(e) => {
                  setCardAccountId(e.target.value)
                  setError('')
                }}
              >
                {creditAccounts.map((card) => (
                  <option key={card.id} value={card.id}>
                    {card.name} (disp: {formatCurrencyCOP(card.creditAvailable)})
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="fin-ccp-desc">Descripción</label>
              <input
                id="fin-ccp-desc"
                type="text"
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value)
                  setError('')
                }}
                placeholder="Ej. Lente cámara, vuelo, suscripción anual…"
                required
              />
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="fin-ccp-amount">Importe (COP)</label>
                <input
                  id="fin-ccp-amount"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  step="1"
                  value={amountRaw}
                  onChange={(e) => {
                    setAmountRaw(e.target.value)
                    setError('')
                  }}
                  placeholder="Ej. 350000"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="fin-ccp-date">Fecha</label>
                <input
                  id="fin-ccp-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                />
              </div>
            </div>

            {selectedCard && amount > 0 && (
              <div className="fin-preview-box" role="status">
                <div className="fin-preview-title">Impacto en {selectedCard.name}</div>
                <div className="fin-preview-row">
                  <span>Cupo utilizado / deuda</span>
                  <strong>
                    {formatCurrencyCOP(selectedCard.creditUsed)} → {formatCurrencyCOP(nextUsed)}
                  </strong>
                </div>
                <div className="fin-preview-row">
                  <span>Cupo disponible</span>
                  <strong className={nextAvailable < 0 ? 'fin-val-expense' : undefined}>
                    {formatCurrencyCOP(selectedCard.creditAvailable)} →{' '}
                    {formatCurrencyCOP(nextAvailable)}
                  </strong>
                </div>
                {nextAvailable < 0 && !selectedCard.allowOverdraft && (
                  <p className="fin-preview-warn">
                    Esta compra excede el cupo disponible de la tarjeta.
                  </p>
                )}
              </div>
            )}

            <div className="field-row">
              <div className="field">
                <label htmlFor="fin-ccp-cat">Categoría</label>
                <select
                  id="fin-ccp-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="fin-ccp-proj">Proyecto (opcional)</label>
                <select
                  id="fin-ccp-proj"
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                >
                  <option value="">Personal / sin proyecto</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="fin-ccp-notes">Notas (opcional)</label>
              <textarea
                id="fin-ccp-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Cuotas, comercio o detalle…"
              />
            </div>
          </>
        )}
      </div>

      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancelar
        </button>
        {creditAccounts.length > 0 && (
          <button type="submit" className="primary">
            Registrar compra
          </button>
        )}
      </div>
    </form>
  )
}

/* ============================================================================
   6. Pago de Tarjeta de Crédito (total o parcial)
   ============================================================================ */
export function CreditPaymentModalForm({
  creditAccounts,
  liquidAccounts,
  defaultDate,
  defaultCardId,
  onClose,
  onSubmit,
}: {
  creditAccounts: FinanceAccountSnapshot[]
  liquidAccounts: FinanceAccountSnapshot[]
  defaultDate: string
  defaultCardId?: string
  onClose: () => void
  onSubmit: (input: RecordCreditPaymentInput) => void
}) {
  const initialCard =
    defaultCardId && creditAccounts.some((c) => c.id === defaultCardId)
      ? defaultCardId
      : (creditAccounts.find((c) => c.creditUsed > 0)?.id ?? creditAccounts[0]?.id ?? '')
  const initialSource =
    liquidAccounts.find((a) => a.currentBalance > 0)?.id ?? liquidAccounts[0]?.id ?? ''

  const [cardAccountId, setCardAccountId] = useState(initialCard)
  const [sourceAccountId, setSourceAccountId] = useState(initialSource)
  const selectedCard = creditAccounts.find((c) => c.id === cardAccountId) ?? null
  const [amountRaw, setAmountRaw] = useState(
    selectedCard && selectedCard.creditUsed > 0 ? String(selectedCard.creditUsed) : '',
  )
  const [date, setDate] = useState(defaultDate)
  const [description, setDescription] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  const source = liquidAccounts.find((a) => a.id === sourceAccountId) ?? null
  const amount = parseInputAmount(amountRaw)

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    try {
      onSubmit({
        cardAccountId,
        sourceAccountId,
        amount,
        date,
        description: description.trim() || undefined,
        notes: notes.trim() || undefined,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el pago de tarjeta.')
    }
  }

  return (
    <form className="modal-form" onSubmit={handleSubmit}>
      <div className="modal-form-body">
        {error && <p className="form-error">{error}</p>}

        {creditAccounts.length === 0 ? (
          <div className="empty" style={{ padding: '20px 10px' }}>
            <strong>No tienes tarjetas de crédito registradas</strong>
            Crea primero una tarjeta de crédito para poder registrar compras y pagos.
          </div>
        ) : (
          <>
            <p className="mod-helper-text">
              Reduce tu deuda y libera cupo sin volver a contarlo como gasto ordinario.
            </p>

            <div className="field-row">
              <div className="field">
                <label htmlFor="fin-ccpay-card">Tarjeta a pagar</label>
                <select
                  id="fin-ccpay-card"
                  value={cardAccountId}
                  onChange={(e) => {
                    const nextId = e.target.value
                    setCardAccountId(nextId)
                    const nextCard = creditAccounts.find((c) => c.id === nextId)
                    if (nextCard && nextCard.creditUsed > 0) {
                      setAmountRaw(String(nextCard.creditUsed))
                    } else {
                      setAmountRaw('')
                    }
                    setError('')
                  }}
                >
                  {creditAccounts.map((card) => (
                    <option key={card.id} value={card.id}>
                      {card.name} (deuda: {formatCurrencyCOP(card.creditUsed)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="fin-ccpay-src">Pagar desde</label>
                <select
                  id="fin-ccpay-src"
                  value={sourceAccountId}
                  onChange={(e) => {
                    setSourceAccountId(e.target.value)
                    setError('')
                  }}
                >
                  {liquidAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatCurrencyCOP(acc.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="fin-ccpay-amount">Importe a pagar (COP)</label>
                <input
                  id="fin-ccpay-amount"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max={selectedCard?.creditUsed || undefined}
                  step="1"
                  value={amountRaw}
                  onChange={(e) => {
                    setAmountRaw(e.target.value)
                    setError('')
                  }}
                  placeholder="Ej. 200000"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="fin-ccpay-date">Fecha</label>
                <input
                  id="fin-ccpay-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                />
              </div>
            </div>

            {selectedCard && selectedCard.creditUsed > 0 && (
              <div className="fin-quick-amount-row">
                <button
                  type="button"
                  className="secondary tiny"
                  onClick={() =>
                    setAmountRaw(String(Math.round(selectedCard.creditUsed / 2)))
                  }
                >
                  50% ({formatCurrencyCOP(Math.round(selectedCard.creditUsed / 2))})
                </button>
                <button
                  type="button"
                  className="secondary tiny"
                  onClick={() => setAmountRaw(String(selectedCard.creditUsed))}
                >
                  Pagar total ({formatCurrencyCOP(selectedCard.creditUsed)})
                </button>
              </div>
            )}

            {selectedCard && source && amount > 0 && (
              <div className="fin-preview-box" role="status">
                <div className="fin-preview-title">Saldos antes y después</div>
                <div className="fin-preview-row">
                  <span>{source.name}</span>
                  <strong
                    className={
                      source.currentBalance - amount < 0 ? 'fin-val-expense' : undefined
                    }
                  >
                    {formatCurrencyCOP(source.currentBalance)} →{' '}
                    {formatCurrencyCOP(source.currentBalance - amount)}
                  </strong>
                </div>
                <div className="fin-preview-row">
                  <span>Deuda {selectedCard.name}</span>
                  <strong className="fin-val-income">
                    {formatCurrencyCOP(selectedCard.creditUsed)} →{' '}
                    {formatCurrencyCOP(Math.max(0, selectedCard.creditUsed - amount))}
                  </strong>
                </div>
              </div>
            )}

            <div className="field">
              <label htmlFor="fin-ccpay-desc">Descripción (opcional)</label>
              <input
                id="fin-ccpay-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ej. Abono tarjeta Visa"
              />
            </div>

            <div className="field">
              <label htmlFor="fin-ccpay-notes">Notas (opcional)</label>
              <textarea
                id="fin-ccpay-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Referencia del pago…"
              />
            </div>
          </>
        )}
      </div>

      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancelar
        </button>
        {creditAccounts.length > 0 && (
          <button
            type="submit"
            className="primary"
            disabled={!selectedCard || selectedCard.creditUsed <= 0}
          >
            Confirmar pago
          </button>
        )}
      </div>
    </form>
  )
}

/* ============================================================================
   7. Crear / Editar Cuenta Financiera
   ============================================================================ */
export function AccountModalForm({
  editingAccount,
  defaultDate,
  onClose,
  onCreate,
  onUpdate,
}: {
  editingAccount: FinanceAccountSnapshot | null
  defaultDate: string
  onClose: () => void
  onCreate: (input: FinanceAccountInput, dateKey: string) => void
  onUpdate: (
    id: string,
    patch: Partial<
      Pick<
        FinanceAccount,
        'name' | 'institution' | 'creditLimit' | 'allowNegative' | 'allowOverdraft'
      >
    >,
  ) => void
}) {
  const [name, setName] = useState(editingAccount?.name ?? '')
  const [type, setType] = useState<Exclude<FinanceAccountType, 'tithe'>>(
    editingAccount && editingAccount.type !== 'tithe' ? editingAccount.type : 'bank',
  )
  const [institution, setInstitution] = useState(editingAccount?.institution ?? '')
  const [openingRaw, setOpeningRaw] = useState(
    editingAccount ? String(editingAccount.openingBalance) : '',
  )
  const [creditLimitRaw, setCreditLimitRaw] = useState(
    editingAccount && editingAccount.creditLimit > 0 ? String(editingAccount.creditLimit) : '',
  )
  const [allowNegative, setAllowNegative] = useState(Boolean(editingAccount?.allowNegative))
  const [allowOverdraft, setAllowOverdraft] = useState(Boolean(editingAccount?.allowOverdraft))
  const [error, setError] = useState('')

  const isCredit = type === 'credit'

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    try {
      if (editingAccount) {
        onUpdate(editingAccount.id, {
          name,
          institution,
          creditLimit: isCredit ? parseInputAmount(creditLimitRaw) : undefined,
          allowNegative: !isCredit ? allowNegative : undefined,
          allowOverdraft: isCredit ? allowOverdraft : undefined,
        })
      } else {
        onCreate(
          {
            name,
            type,
            institution: institution.trim() || undefined,
            openingBalance: parseInputAmount(openingRaw),
            creditLimit: isCredit ? parseInputAmount(creditLimitRaw) : 0,
            currency: 'COP',
            allowNegative: !isCredit ? allowNegative : false,
            allowOverdraft: isCredit ? allowOverdraft : false,
          },
          defaultDate,
        )
      }
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la cuenta.')
    }
  }

  return (
    <form className="modal-form" onSubmit={handleSubmit}>
      <div className="modal-form-body">
        {error && <p className="form-error">{error}</p>}

        <div className="field">
          <label htmlFor="fin-acc-name">Nombre de la cuenta</label>
          <input
            id="fin-acc-name"
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setError('')
            }}
            placeholder={
              isCredit
                ? 'Ej. Visa Nu, Mastercard Bancolombia…'
                : 'Ej. Bancolombia Ahorros, Fondo de emergencia…'
            }
            required
          />
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="fin-acc-type">Tipo de cuenta</label>
            <select
              id="fin-acc-type"
              value={type}
              disabled={Boolean(editingAccount)}
              onChange={(e) => {
                setType(e.target.value as Exclude<FinanceAccountType, 'tithe'>)
                setError('')
              }}
            >
              {CREATABLE_ACCOUNT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {FINANCE_ACCOUNT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="fin-acc-inst">Banco o entidad (opcional)</label>
            <input
              id="fin-acc-inst"
              type="text"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="Ej. Bancolombia, Nu, Davivienda…"
            />
          </div>
        </div>

        {isCredit && (
          <div className="field">
            <label htmlFor="fin-acc-limit">Cupo total de la tarjeta (COP)</label>
            <input
              id="fin-acc-limit"
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              value={creditLimitRaw}
              onChange={(e) => {
                setCreditLimitRaw(e.target.value)
                setError('')
              }}
              placeholder="Ej. 5000000"
              required
            />
          </div>
        )}

        {!editingAccount && (
          <div className="field">
            <label htmlFor="fin-acc-opening">
              {isCredit ? 'Cupo utilizado inicial / deuda actual (COP)' : 'Saldo inicial disponible (COP)'}
            </label>
            <input
              id="fin-acc-opening"
              type="number"
              inputMode="numeric"
              min="0"
              step="1"
              value={openingRaw}
              onChange={(e) => {
                setOpeningRaw(e.target.value)
                setError('')
              }}
              placeholder="0"
            />
            <span className="task-meta">
              El saldo inicial queda registrado en el historial, no cuenta como ingreso del período
              ni genera diezmo.
            </span>
          </div>
        )}

        <label className="fin-checkbox-row">
          <input
            type="checkbox"
            checked={isCredit ? allowOverdraft : allowNegative}
            onChange={(e) =>
              isCredit ? setAllowOverdraft(e.target.checked) : setAllowNegative(e.target.checked)
            }
          />
          <span>
            {isCredit
              ? 'Permitir sobregiro por encima del cupo disponible'
              : 'Permitir saldo negativo explícitamente en esta cuenta'}
          </span>
        </label>
      </div>

      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="primary">
          {editingAccount ? 'Guardar cambios' : 'Crear cuenta'}
        </button>
      </div>
    </form>
  )
}

/* ============================================================================
   8. Registrar / Ajustar Saldo Inicial de Cuenta Existente
   ============================================================================ */
export function OpeningBalanceModalForm({
  account,
  defaultDate,
  onClose,
  onSubmit,
}: {
  account: FinanceAccountSnapshot
  defaultDate: string
  onClose: () => void
  onSubmit: (accountId: string, amount: number, dateKey: string, notes?: string) => void
}) {
  const [amountRaw, setAmountRaw] = useState(
    account.openingBalance > 0 ? String(account.openingBalance) : '',
  )
  const [date, setDate] = useState(defaultDate)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  const isCredit = isCreditAccountType(account.type)
  const amount = parseInputAmount(amountRaw)
  const delta = amount - account.openingBalance
  const projectedBalance = isCredit ? account.creditUsed + delta : account.currentBalance + delta

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    try {
      onSubmit(account.id, amount, date, notes.trim() || undefined)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el saldo inicial.')
    }
  }

  return (
    <form className="modal-form" onSubmit={handleSubmit}>
      <div className="modal-form-body">
        {error && <p className="form-error">{error}</p>}
        <p className="mod-helper-text">
          Registra el saldo real de apertura de <strong>{account.name}</strong>. No se contabiliza
          como ingreso del período ni genera diezmo.
        </p>

        <div className="field-row">
          <div className="field">
            <label htmlFor="fin-open-amount">
              {isCredit ? 'Deuda inicial (COP)' : 'Saldo inicial disponible (COP)'}
            </label>
            <input
              id="fin-open-amount"
              type="number"
              inputMode="numeric"
              min="0"
              step="1"
              value={amountRaw}
              onChange={(e) => {
                setAmountRaw(e.target.value)
                setError('')
              }}
              placeholder="Ej. 500000"
            />
          </div>
          <div className="field">
            <label htmlFor="fin-open-date">Fecha</label>
            <input
              id="fin-open-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="fin-preview-box" role="status">
          <div className="fin-preview-title">Impacto en {account.name}</div>
          <div className="fin-preview-row">
            <span>{isCredit ? 'Cupo utilizado' : 'Saldo actual'}</span>
            <strong>
              {formatCurrencyCOP(isCredit ? account.creditUsed : account.currentBalance)} →{' '}
              {formatCurrencyCOP(projectedBalance)}
            </strong>
          </div>
        </div>

        <div className="field">
          <label htmlFor="fin-open-notes">Nota (opcional)</label>
          <input
            id="fin-open-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ej. Saldo verificado en app al iniciar"
          />
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="primary">
          Guardar saldo inicial
        </button>
      </div>
    </form>
  )
}

/* ============================================================================
   9. Detalle de Movimiento y Reversión Explícita
   ============================================================================ */
export function MovementDetailModalContent({
  movement,
  accountsMap,
  projectsMap,
  tithePending,
  defaultDate,
  onClose,
  onReverse,
}: {
  movement: FinanceMovementItem
  accountsMap: Map<string, FinanceAccountSnapshot>
  projectsMap: Map<string, ProjectItem>
  tithePending: number
  defaultDate: string
  onClose: () => void
  onReverse: (movementId: string, dateKey: string, reason?: string) => void
}) {
  const [confirmReverse, setConfirmReverse] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')

  const sourceAcc = movement.sourceAccountId ? accountsMap.get(movement.sourceAccountId) : null
  const destAcc = movement.destinationAccountId
    ? accountsMap.get(movement.destinationAccountId)
    : null
  const cardAcc = movement.cardAccountId ? accountsMap.get(movement.cardAccountId) : null
  const project = movement.projectId ? projectsMap.get(movement.projectId) : null
  const canReverse = movement.type !== 'reversal' && !movement.reversedByMovementId
  const titheInfo =
    movement.type === 'income' && movement.subjectToTithe
      ? calculateTitheBreakdown(movement.amount)
      : null

  const reversalPreview = useMemo(() => {
    const lines: Array<{ label: string; before: number; after: number }> = []
    if (movement.type === 'income' && destAcc && isLiquidAccountType(destAcc.type)) {
      lines.push({
        label: destAcc.name,
        before: destAcc.currentBalance,
        after: destAcc.currentBalance - movement.amount,
      })
      if (titheInfo) {
        lines.push({
          label: 'Diezmo pendiente',
          before: tithePending,
          after: tithePending - titheInfo.titheAmount,
        })
      }
    } else if (movement.type === 'expense' && sourceAcc) {
      lines.push({
        label: sourceAcc.name,
        before: sourceAcc.currentBalance,
        after: sourceAcc.currentBalance + movement.amount,
      })
    } else if (movement.type === 'transfer' && sourceAcc && destAcc) {
      lines.push({
        label: sourceAcc.name,
        before: sourceAcc.currentBalance,
        after: sourceAcc.currentBalance + movement.amount,
      })
      lines.push({
        label: destAcc.name,
        before: destAcc.currentBalance,
        after: destAcc.currentBalance - movement.amount,
      })
    } else if (movement.type === 'tithe_settlement' && sourceAcc) {
      lines.push({
        label: sourceAcc.name,
        before: sourceAcc.currentBalance,
        after: sourceAcc.currentBalance + movement.amount,
      })
      lines.push({
        label: 'Diezmo pendiente',
        before: tithePending,
        after: tithePending + movement.amount,
      })
    } else if (movement.type === 'credit_purchase' && cardAcc) {
      lines.push({
        label: `Deuda ${cardAcc.name}`,
        before: cardAcc.creditUsed,
        after: Math.max(0, cardAcc.creditUsed - movement.amount),
      })
    } else if (movement.type === 'credit_payment' && sourceAcc && cardAcc) {
      lines.push({
        label: sourceAcc.name,
        before: sourceAcc.currentBalance,
        after: sourceAcc.currentBalance + movement.amount,
      })
      lines.push({
        label: `Deuda ${cardAcc.name}`,
        before: cardAcc.creditUsed,
        after: cardAcc.creditUsed + movement.amount,
      })
    } else if (movement.type === 'opening_balance') {
      if (destAcc) {
        lines.push({
          label: destAcc.name,
          before: destAcc.currentBalance,
          after: destAcc.currentBalance - movement.amount,
        })
      } else if (cardAcc) {
        lines.push({
          label: `Deuda ${cardAcc.name}`,
          before: cardAcc.creditUsed,
          after: Math.max(0, cardAcc.creditUsed - movement.amount),
        })
      }
    }
    return lines
  }, [movement, sourceAcc, destAcc, cardAcc, titheInfo, tithePending])

  const handleConfirmReverse = () => {
    try {
      onReverse(movement.id, defaultDate, reason.trim() || undefined)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo revertir el movimiento.')
    }
  }

  return (
    <div className="modal-form">
      <div className="modal-form-body">
        {error && <p className="form-error">{error}</p>}

        <div className="fin-detail-hero">
          <div className="mod-badges-row">
            <span className={`fin-type-pill fin-type-pill--${movement.type}`}>
              {FINANCE_MOVEMENT_TYPE_LABELS[movement.type]}
            </span>
            {movement.reversedByMovementId && (
              <span className="fin-type-pill fin-type-pill--reversed">Revertido</span>
            )}
            {movement.isLegacyUnassigned && (
              <span className="tag">Histórico (sin cuenta)</span>
            )}
          </div>
          <strong className="fin-detail-amount">{formatCurrencyCOP(movement.amount)}</strong>
          <p className="mod-detail-subtitle" style={{ marginTop: 2 }}>
            {movement.description}
          </p>
        </div>

        <div className="fin-detail-grid">
          <div>
            <span className="mod-kpi-label">Fecha</span>
            <p className="fin-detail-val">{formatShortDueDate(movement.date, defaultDate)}</p>
          </div>
          <div>
            <span className="mod-kpi-label">Categoría</span>
            <p className="fin-detail-val">{movement.category}</p>
          </div>
          {sourceAcc && (
            <div>
              <span className="mod-kpi-label">Cuenta origen</span>
              <p className="fin-detail-val">{sourceAcc.name}</p>
            </div>
          )}
          {destAcc && (
            <div>
              <span className="mod-kpi-label">Cuenta destino</span>
              <p className="fin-detail-val">{destAcc.name}</p>
            </div>
          )}
          {cardAcc && (
            <div>
              <span className="mod-kpi-label">Tarjeta</span>
              <p className="fin-detail-val">{cardAcc.name}</p>
            </div>
          )}
          {project && (
            <div>
              <span className="mod-kpi-label">Proyecto</span>
              <p className="fin-detail-val">{project.name}</p>
            </div>
          )}
        </div>

        {titheInfo && (
          <div className="fin-preview-box">
            <div className="fin-preview-title">Separación contable de diezmo</div>
            <div className="fin-preview-row">
              <span>Ingreso bruto</span>
              <strong>{formatCurrencyCOP(titheInfo.grossAmount)}</strong>
            </div>
            <div className="fin-preview-row">
              <span>Diezmo generado (10%)</span>
              <strong className="fin-val-tithe">{formatCurrencyCOP(titheInfo.titheAmount)}</strong>
            </div>
            <div className="fin-preview-row">
              <span>Ingreso neto disponible (90%)</span>
              <strong className="fin-val-income">
                {formatCurrencyCOP(titheInfo.netIncomeAmount)}
              </strong>
            </div>
          </div>
        )}

        {movement.notes && (
          <div className="proj-notes-block">
            <span className="mod-kpi-label">Notas</span>
            <p className="proj-notes-text">{movement.notes}</p>
          </div>
        )}

        <p className="task-meta">
          ID: {movement.id}
          {movement.relatedMovementId ? ` · Referencia: ${movement.relatedMovementId}` : ''}
        </p>

        {confirmReverse && canReverse && (
          <div className="fin-preview-box fin-preview-box--danger">
            <div className="fin-preview-title">Confirmar reversión explícita</div>
            <p className="task-meta" style={{ margin: '0 0 8px' }}>
              Se registrará un asiento de reversión conservando el historial íntegro.
            </p>
            {reversalPreview.map((line) => (
              <div className="fin-preview-row" key={line.label}>
                <span>{line.label}</span>
                <strong>
                  {formatCurrencyCOP(line.before)} → {formatCurrencyCOP(line.after)}
                </strong>
              </div>
            ))}
            <div className="field" style={{ marginTop: 10, marginBottom: 0 }}>
              <label htmlFor="fin-rev-reason">Motivo (opcional)</label>
              <input
                id="fin-rev-reason"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ej. Error de registro o devolución"
              />
            </div>
          </div>
        )}
      </div>

      <div className="modal-actions modal-actions--spread">
        {canReverse && !confirmReverse && (
          <button
            type="button"
            className="danger-btn"
            onClick={() => setConfirmReverse(true)}
          >
            Revertir movimiento
          </button>
        )}
        {confirmReverse && (
          <div className="modal-actions-group" style={{ marginLeft: 0 }}>
            <button
              type="button"
              className="secondary"
              onClick={() => setConfirmReverse(false)}
            >
              No revertir
            </button>
            <button type="button" className="danger-btn" onClick={handleConfirmReverse}>
              Sí, confirmar reversión
            </button>
          </div>
        )}
        <div className="modal-actions-group">
          <button type="button" className="secondary" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  )
}
