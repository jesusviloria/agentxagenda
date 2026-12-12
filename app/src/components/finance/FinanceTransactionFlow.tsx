import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import {
  calculateGmfForOperation,
  FINANCE_GMF_STATUS_LABELS,
  formatGmfRateLabel,
} from '../../services/repositories/financeAccountsRepository'
import {
  EXPENSE_CATEGORIES,
  formatCurrencyCOP,
  INCOME_CATEGORIES,
  type RecordExpenseInput,
  type RecordIncomeInput,
} from '../../services/repositories/financeMovementsRepository'
import { calculateTitheBreakdown } from '../../services/repositories/titheRepository'
import type { FinanceAccountSnapshot, ProjectItem } from '../../types/agenda'

interface FinanceTransactionFlowProps {
  kind: 'income' | 'expense'
  liquidAccounts: FinanceAccountSnapshot[]
  projects: ProjectItem[]
  defaultDate: string
  defaultAccountId?: string
  tithePending: number
  onClose: () => void
  onSubmitIncome: (input: RecordIncomeInput) => void
  onSubmitExpense: (input: RecordExpenseInput) => void
}

interface ViewportBox {
  height: number
  offsetTop: number
}

const QUICK_AMOUNTS_COP = [10000, 20000, 50000, 100000, 200000]
const MAX_AMOUNT_DIGITS = 11 // Hasta $99.999.999.999 COP sin pérdida de precisión entera

const EXPENSE_CATEGORY_ICONS: Record<string, string> = {
  Alimentación: '🍽',
  Transporte: '🚌',
  'Suscripciones e IA': '⚡',
  'Equipos y operación': '🛠',
  'Vivienda y servicios': '🏠',
  'Salud y bienestar': '✚',
  Educación: '📘',
  'Otros gastos': '•',
}

const INCOME_CATEGORY_ICONS: Record<string, string> = {
  'Honorarios / Clientes': '💼',
  AGENTX: '◈',
  'Estudio Fotográfico': '📷',
  'Salario / Fijo': '🏛',
  Reembolso: '↩',
  'Otros ingresos': '✦',
}

function createFlowIdempotencyKey(kind: 'income' | 'expense'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `fin_flow_${kind}_${crypto.randomUUID()}`
  }
  return `fin_flow_${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

export function FinanceTransactionFlow({
  kind,
  liquidAccounts,
  projects,
  defaultDate,
  defaultAccountId,
  tithePending,
  onClose,
  onSubmitIncome,
  onSubmitExpense,
}: FinanceTransactionFlowProps) {
  const isIncome = kind === 'income'
  const categories = isIncome ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
  const categoryIcons = isIncome ? INCOME_CATEGORY_ICONS : EXPENSE_CATEGORY_ICONS

  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [digits, setDigits] = useState<string>('')
  const [description, setDescription] = useState<string>('')
  const [category, setCategory] = useState<string>(categories[0])
  const [accountId, setAccountId] = useState<string>(() => {
    if (defaultAccountId && liquidAccounts.some((a) => a.id === defaultAccountId)) {
      return defaultAccountId
    }
    if (!isIncome) {
      return (
        liquidAccounts.find((a) => a.currentBalance > 0)?.id ??
        liquidAccounts[0]?.id ??
        ''
      )
    }
    return liquidAccounts[0]?.id ?? ''
  })
  const [date, setDate] = useState<string>(defaultDate)
  const [projectId, setProjectId] = useState<string>('')
  const [notes, setNotes] = useState<string>('')
  const [subjectToTithe, setSubjectToTithe] = useState<boolean>(false)
  const [error, setError] = useState<string>('')
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
  const [viewport, setViewport] = useState<ViewportBox | null>(null)

  const isSubmittingRef = useRef<boolean>(false)
  const idempotencyKeyRef = useRef<string>(createFlowIdempotencyKey(kind))

  const amount = digits ? Number.parseInt(digits, 10) : 0
  const selectedAccount = liquidAccounts.find((a) => a.id === accountId) ?? null
  const effectiveDescription = description.trim() || category
  const titheCalc = calculateTitheBreakdown(amount)
  const expenseGmf =
    !isIncome && selectedAccount
      ? calculateGmfForOperation(selectedAccount, 'expense', amount)
      : null
  const expenseTotalDebited = expenseGmf ? expenseGmf.totalDebited : amount
  const expenseAfterBalance = selectedAccount
    ? selectedAccount.currentBalance - expenseTotalDebited
    : 0
  const expenseBlockedByBalance =
    !isIncome &&
    selectedAccount !== null &&
    !selectedAccount.allowNegative &&
    expenseTotalDebited > selectedAccount.currentBalance

  const appendDigits = useCallback((chunk: string) => {
    setError('')
    setDigits((prev) => {
      const next = (prev + chunk).replace(/^0+/, '')
      if (next.length > MAX_AMOUNT_DIGITS) {
        return prev
      }
      return next
    })
  }, [])

  const deleteLastDigit = useCallback(() => {
    setError('')
    setDigits((prev) => prev.slice(0, -1))
  }, [])

  const clearDigits = useCallback(() => {
    setError('')
    setDigits('')
  }, [])

  const setQuickAmount = useCallback((value: number) => {
    setError('')
    setDigits(String(Math.max(0, Math.round(value))))
  }, [])

  const handleGoStep2 = () => {
    if (amount <= 0) {
      setError('Ingresa un importe mayor que cero para continuar.')
      return
    }
    setError('')
    setStep(2)
  }

  const handleGoStep3 = () => {
    setError('')
    setStep(3)
  }

  // Bloqueo de scroll de fondo + visualViewport + soporte de teclado físico en escritorio (Paso 1)
  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
        return
      }
      // En Paso 1 permitimos escribir cifras con teclado físico sin abrir ningún input móvil
      if (step === 1) {
        if (/^[0-9]$/.test(event.key)) {
          event.preventDefault()
          appendDigits(event.key)
        } else if (event.key === 'Backspace') {
          event.preventDefault()
          deleteLastDigit()
        } else if (event.key === 'Enter' && amount > 0) {
          event.preventDefault()
          setError('')
          setStep(2)
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    const vv = window.visualViewport
    const syncViewport = () => {
      if (!vv) return
      setViewport({
        height: Math.round(vv.height),
        offsetTop: Math.round(vv.offsetTop),
      })
    }
    if (vv) {
      syncViewport()
      vv.addEventListener('resize', syncViewport)
      vv.addEventListener('scroll', syncViewport)
    }

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
      if (vv) {
        vv.removeEventListener('resize', syncViewport)
        vv.removeEventListener('scroll', syncViewport)
      }
    }
  }, [step, amount, onClose, appendDigits, deleteLastDigit])

  const handleSave = () => {
    if (isSubmittingRef.current) return
    if (amount <= 0) {
      setError('El importe debe ser mayor que cero.')
      return
    }
    if (!accountId) {
      setError('Selecciona una cuenta para continuar.')
      return
    }
    if (!date) {
      setError('Selecciona la fecha del movimiento.')
      return
    }

    isSubmittingRef.current = true
    setIsSubmitting(true)
    setError('')

    try {
      if (isIncome) {
        onSubmitIncome({
          destinationAccountId: accountId,
          description: effectiveDescription,
          amount,
          category,
          date,
          subjectToTithe,
          projectId: projectId || null,
          notes: notes.trim() || undefined,
          idempotencyKey: idempotencyKeyRef.current,
        })
      } else {
        onSubmitExpense({
          sourceAccountId: accountId,
          description: effectiveDescription,
          amount,
          category,
          date,
          projectId: projectId || null,
          notes: notes.trim() || undefined,
          idempotencyKey: idempotencyKeyRef.current,
        })
      }
      onClose()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isIncome
            ? 'No se pudo guardar el ingreso.'
            : 'No se pudo guardar el gasto.',
      )
      isSubmittingRef.current = false
      setIsSubmitting(false)
    }
  }

  const overlayStyle = viewport
    ? ({
        '--vv-height': `${viewport.height}px`,
        '--vv-offset-top': `${viewport.offsetTop}px`,
      } as CSSProperties)
    : undefined

  return (
    <div
      className="fin-flow-overlay"
      style={overlayStyle}
      role="dialog"
      aria-modal="true"
      aria-label={isIncome ? 'Nuevo ingreso' : 'Nuevo gasto'}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div className="fin-flow-sheet">
        {/* Cabecera fija del flujo */}
        <div className="fin-flow-header">
          <div className="fin-flow-header-left">
            {step > 1 ? (
              <button
                type="button"
                className="iconbtn"
                aria-label="Paso anterior"
                onClick={() => {
                  setError('')
                  setStep((prev) => (prev === 3 ? 2 : 1))
                }}
              >
                ←
              </button>
            ) : (
              <span
                className={`fin-flow-kind-dot ${
                  isIncome ? 'fin-flow-kind-dot--income' : 'fin-flow-kind-dot--expense'
                }`}
                aria-hidden="true"
              />
            )}
            <div className="fin-flow-header-titles">
              <h2>{isIncome ? 'Nuevo ingreso' : 'Nuevo gasto'}</h2>
              <span className="fin-flow-step-caption">Paso {step} de 3</span>
            </div>
          </div>

          <button
            type="button"
            className="iconbtn"
            aria-label="Cancelar y cerrar"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        {/* Barra de progreso de 3 pasos */}
        <div className="fin-flow-steps-bar" aria-hidden="true">
          <span className={step >= 1 ? 'is-active' : ''} />
          <span className={step >= 2 ? 'is-active' : ''} />
          <span className={step >= 3 ? 'is-active' : ''} />
        </div>

        {/* ================================================================
            PASO 1: IMPORTE + TECLADO NUMÉRICO PERSONALIZADO
            ================================================================ */}
        {step === 1 && (
          <div className="fin-flow-body fin-flow-body--step1">
            {error && <p className="form-error">{error}</p>}

            <div className="fin-amount-stage">
              <span className="fin-amount-label">
                {isIncome ? '¿Cuánto dinero recibiste?' : '¿Cuánto gastaste?'}
              </span>
              <div
                className={`fin-amount-display${amount === 0 ? ' is-empty' : ''}${
                  isIncome ? ' is-income' : ' is-expense'
                }`}
                aria-live="polite"
                data-testid="fin-flow-amount-display"
              >
                {formatCurrencyCOP(amount)}
              </div>
              <div className="fin-amount-subrow">
                <span className="tag">COP</span>
                {amount > 0 && (
                  <button
                    type="button"
                    className="fin-amount-clear"
                    onClick={clearDigits}
                  >
                    Limpiar
                  </button>
                )}
              </div>
            </div>

            {/* Botones rápidos de cantidades COP */}
            <div className="fin-quick-chips" role="group" aria-label="Cantidades rápidas">
              {QUICK_AMOUNTS_COP.map((quickVal) => (
                <button
                  key={quickVal}
                  type="button"
                  className={`fin-quick-chip${amount === quickVal ? ' active' : ''}`}
                  onClick={() => setQuickAmount(quickVal)}
                >
                  {formatCurrencyCOP(quickVal)}
                </button>
              ))}
            </div>

            {/* Teclado numérico personalizado de 3 columnas (nunca abre teclado nativo) */}
            <div className="fin-keypad" role="group" aria-label="Teclado numérico">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                <button
                  key={num}
                  type="button"
                  className="fin-keypad-key"
                  onClick={() => appendDigits(num)}
                >
                  {num}
                </button>
              ))}
              <button
                type="button"
                className="fin-keypad-key fin-keypad-key--aux"
                aria-label="Agregar tres ceros"
                onClick={() => {
                  if (digits.length > 0) appendDigits('000')
                }}
              >
                000
              </button>
              <button
                type="button"
                className="fin-keypad-key"
                onClick={() => appendDigits('0')}
              >
                0
              </button>
              <button
                type="button"
                className="fin-keypad-key fin-keypad-key--aux"
                aria-label="Borrar último dígito"
                onClick={deleteLastDigit}
              >
                ⌫
              </button>
            </div>

            <div className="fin-flow-footer">
              <button
                type="button"
                className="primary fin-flow-primary-btn"
                disabled={amount <= 0}
                onClick={handleGoStep2}
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ================================================================
            PASO 2: DESCRIPCIÓN Y CATEGORÍA
            ================================================================ */}
        {step === 2 && (
          <div className="fin-flow-body fin-flow-body--scroll">
            <div className="fin-flow-scroll-inner">
              {error && <p className="form-error">{error}</p>}

              <button
                type="button"
                className="fin-flow-amount-pill"
                onClick={() => setStep(1)}
                title="Cambiar importe"
              >
                <span>{isIncome ? 'Ingreso' : 'Gasto'}</span>
                <strong className={isIncome ? 'fin-val-income' : 'fin-val-expense'}>
                  {formatCurrencyCOP(amount)}
                </strong>
                <span className="task-meta">Editar</span>
              </button>

              <h3 className="fin-flow-question">
                {isIncome ? '¿De dónde vino este dinero?' : '¿En qué gastaste?'}
              </h3>

              {/* Campo de descripción SIN autoFocus para no disparar teclado nativo automáticamente */}
              <div className="field">
                <label htmlFor="fin-flow-desc">Descripción (opcional)</label>
                <input
                  id="fin-flow-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={
                    isIncome
                      ? 'Ej. Anticipo cliente, sesión fotográfica…'
                      : 'Ej. Almuerzo, gasolina, recarga API…'
                  }
                />
                <span className="task-meta">
                  Si lo dejas vacío, se guardará con el nombre de la categoría elegida.
                </span>
              </div>

              <div className="field">
                <label>Categoría</label>
                <div className="fin-category-grid" role="radiogroup" aria-label="Categoría">
                  {categories.map((cat) => {
                    const isSelected = category === cat
                    return (
                      <button
                        key={cat}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        className={`fin-category-tile${isSelected ? ' active' : ''}`}
                        onClick={() => setCategory(cat)}
                      >
                        <span className="fin-category-ico" aria-hidden="true">
                          {categoryIcons[cat] ?? '•'}
                        </span>
                        <span className="fin-category-label">{cat}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            <div className="fin-flow-footer fin-flow-footer--split">
              <button
                type="button"
                className="secondary fin-flow-back-btn"
                onClick={() => setStep(1)}
              >
                Atrás
              </button>
              <button
                type="button"
                className="primary fin-flow-primary-btn"
                onClick={handleGoStep3}
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ================================================================
            PASO 3: DETALLES, DIEZMO SELECTIVO Y CONFIRMACIÓN
            ================================================================ */}
        {step === 3 && (
          <div className="fin-flow-body fin-flow-body--scroll">
            <div className="fin-flow-scroll-inner">
              {error && <p className="form-error">{error}</p>}

              {/* Resumen revisable antes de guardar */}
              <div className="fin-flow-review-card">
                <div className="fin-flow-review-top">
                  <span className="fin-type-pill">
                    {isIncome ? 'Ingreso' : 'Gasto'} · {category}
                  </span>
                  <button
                    type="button"
                    className="fin-amount-clear"
                    onClick={() => setStep(1)}
                  >
                    Editar importe
                  </button>
                </div>
                <strong
                  className={`fin-flow-review-amount ${
                    isIncome ? 'fin-val-income' : 'fin-val-expense'
                  }`}
                >
                  {isIncome ? '+' : '−'}
                  {formatCurrencyCOP(amount)}
                </strong>
                <div className="fin-flow-review-desc">{effectiveDescription}</div>
              </div>

              {/* Selección visual de cuenta */}
              <div className="field">
                <label>{isIncome ? 'Cuenta receptora' : 'Cuenta de origen'}</label>
                <div className="fin-account-picker" role="radiogroup" aria-label="Cuenta">
                  {liquidAccounts.map((acc) => {
                    const active = acc.id === accountId
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`fin-account-pill${active ? ' active' : ''}`}
                        onClick={() => {
                          setAccountId(acc.id)
                          setError('')
                        }}
                      >
                        <strong>{acc.name}</strong>
                        <span>{formatCurrencyCOP(acc.currentBalance)}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Diezmo selectivo (solo ingresos, desactivado por defecto) */}
              {isIncome && (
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
              )}

              {/* Vista previa contable antes de guardar */}
              {selectedAccount && (
                <div className="fin-preview-box" role="status">
                  <div className="fin-preview-title">
                    {isIncome && subjectToTithe
                      ? 'Vista previa con diezmo (10% / 90%)'
                      : !isIncome && expenseGmf?.applies
                        ? 'Vista previa con GMF (4 × 1.000)'
                        : 'Impacto en la cuenta'}
                  </div>

                  {!isIncome && expenseGmf && (
                    <>
                      <div className="fin-preview-row">
                        <span>Configuración GMF ({selectedAccount.name})</span>
                        <strong>{FINANCE_GMF_STATUS_LABELS[expenseGmf.gmfStatus]}</strong>
                      </div>
                      <div className="fin-preview-row">
                        <span>Valor del movimiento</span>
                        <strong>{formatCurrencyCOP(expenseGmf.baseAmount)}</strong>
                      </div>
                      {expenseGmf.applies ? (
                        <>
                          <div className="fin-preview-row">
                            <span>GMF ({formatGmfRateLabel(expenseGmf.rate)})</span>
                            <strong className="fin-val-expense">
                              +{formatCurrencyCOP(expenseGmf.gmfAmount)}
                            </strong>
                          </div>
                          <div className="fin-preview-row">
                            <span>Total debitado</span>
                            <strong className="fin-val-expense">
                              {formatCurrencyCOP(expenseGmf.totalDebited)}
                            </strong>
                          </div>
                        </>
                      ) : (
                        <div className="fin-preview-row">
                          <span>GMF aplicado</span>
                          <strong>$0 (no aplica según configuración)</strong>
                        </div>
                      )}
                    </>
                  )}

                  {isIncome && subjectToTithe && (
                    <>
                      <div className="fin-preview-row">
                        <span>Ingreso bruto</span>
                        <strong>{formatCurrencyCOP(titheCalc.grossAmount)}</strong>
                      </div>
                      <div className="fin-preview-row">
                        <span>Diezmo (10%)</span>
                        <strong className="fin-val-tithe">
                          +{formatCurrencyCOP(titheCalc.titheAmount)}
                        </strong>
                      </div>
                      <div className="fin-preview-row">
                        <span>Disponible neto (90%)</span>
                        <strong className="fin-val-income">
                          {formatCurrencyCOP(titheCalc.netIncomeAmount)}
                        </strong>
                      </div>
                    </>
                  )}

                  <div className="fin-preview-row">
                    <span>
                      {isIncome ? `Recibe en ${selectedAccount.name}` : `Sale de ${selectedAccount.name}`}
                    </span>
                    <strong className={expenseBlockedByBalance ? 'fin-val-expense' : undefined}>
                      {formatCurrencyCOP(selectedAccount.currentBalance)} →{' '}
                      {formatCurrencyCOP(
                        isIncome
                          ? selectedAccount.currentBalance + amount
                          : expenseAfterBalance,
                      )}
                    </strong>
                  </div>

                  {isIncome && subjectToTithe && (
                    <div className="fin-preview-row">
                      <span>Obligación pendiente en Diezmo</span>
                      <strong className="fin-val-tithe">
                        {formatCurrencyCOP(tithePending)} →{' '}
                        {formatCurrencyCOP(tithePending + titheCalc.titheAmount)}
                      </strong>
                    </div>
                  )}

                  {expenseBlockedByBalance && (
                    <p className="fin-preview-warn">
                      Saldo insuficiente en {selectedAccount.name} (disponible:{' '}
                      {formatCurrencyCOP(selectedAccount.currentBalance)}).
                    </p>
                  )}
                </div>
              )}

              {/* Fecha, Proyecto y Notas */}
              <div className="field-row">
                <div className="field">
                  <label htmlFor="fin-flow-date">Fecha</label>
                  <input
                    id="fin-flow-date"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="fin-flow-project">Proyecto (opcional)</label>
                  <select
                    id="fin-flow-project"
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
                <label htmlFor="fin-flow-notes">Notas (opcional)</label>
                <textarea
                  id="fin-flow-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Comprobante, factura o referencia…"
                />
              </div>
            </div>

            <div className="fin-flow-footer fin-flow-footer--split">
              <button
                type="button"
                className="secondary fin-flow-back-btn"
                disabled={isSubmitting}
                onClick={() => setStep(2)}
              >
                Atrás
              </button>
              <button
                type="button"
                className="primary fin-flow-primary-btn"
                disabled={isSubmitting || expenseBlockedByBalance}
                onClick={handleSave}
              >
                {isSubmitting
                  ? 'Guardando…'
                  : isIncome
                    ? 'Guardar ingreso'
                    : 'Guardar gasto'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
