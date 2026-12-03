import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Card } from '../components/ui/Card'
import { Modal } from '../components/ui/Modal'
import { PageHeader } from '../components/ui/PageHeader'
import { PAGE_META } from '../data/mockData'
import {
  computeFinanceSummary,
  EXPENSE_CATEGORIES,
  filterFinanceEntries,
  FINANCE_PERIOD_LABELS,
  formatCurrencyCOP,
  INCOME_CATEGORIES,
} from '../services/repositories/financeRepository'
import type {
  FinanceEntryInput,
  FinanceEntryItem,
  FinanceEntryType,
  FinancePeriod,
  ProjectItem,
} from '../types/agenda'
import type { BogotaNow } from '../utils/dateTime'
import { formatShortDueDate } from '../utils/dateTime'

interface FinancePageProps {
  entries: FinanceEntryItem[]
  projects: ProjectItem[]
  now: BogotaNow
  onAddEntry: (input: FinanceEntryInput) => FinanceEntryItem
  onUpdateEntry: (id: string, patch: Partial<FinanceEntryInput>) => FinanceEntryItem | null
  onDeleteEntry: (id: string) => void
}

const PERIOD_OPTIONS: FinancePeriod[] = ['this_month', 'last_30_days', 'this_year', 'all']

function FinanceFormContent({
  initialEntry,
  defaultDate,
  projects,
  onClose,
  onSave,
}: {
  initialEntry: FinanceEntryItem | null
  defaultDate: string
  projects: ProjectItem[]
  onClose: () => void
  onSave: (input: FinanceEntryInput) => void
}) {
  const [type, setType] = useState<FinanceEntryType>(initialEntry?.type ?? 'expense')
  const [description, setDescription] = useState(initialEntry?.description ?? '')
  const [amountRaw, setAmountRaw] = useState(
    initialEntry ? String(initialEntry.amount) : '',
  )
  const [category, setCategory] = useState(
    initialEntry?.category ??
      (initialEntry?.type === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0]),
  )
  const [date, setDate] = useState(initialEntry?.date ?? defaultDate)
  const [projectId, setProjectId] = useState<string>(initialEntry?.projectId ?? '')
  const [notes, setNotes] = useState(initialEntry?.notes ?? '')
  const [error, setError] = useState('')

  const categoryChoices = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES

  const handleTypeSwitch = (nextType: FinanceEntryType) => {
    setType(nextType)
    const nextList = nextType === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
    if (!nextList.includes(category)) {
      setCategory(nextList[0])
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const cleanDesc = description.trim()
    const parsedAmount = Number(amountRaw.replace(/[^\d.]/g, ''))
    if (!cleanDesc) {
      setError('Escribe una descripción para el movimiento.')
      return
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Ingresa un valor mayor que cero.')
      return
    }
    if (!date) {
      setError('Selecciona la fecha del movimiento.')
      return
    }

    onSave({
      type,
      description: cleanDesc,
      amount: parsedAmount,
      category: category.trim() || categoryChoices[0],
      date,
      projectId: projectId || null,
      notes: notes.trim() || undefined,
    })
    onClose()
  }

  return (
    <form className="modal-form" onSubmit={handleSubmit}>
      <div className="modal-form-body">
        {error && <p className="form-error">{error}</p>}

        <div className="field">
          <label>Tipo de movimiento</label>
          <div className="segmented" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <button
              type="button"
              className={`segmented-btn${type === 'expense' ? ' active' : ''}`}
              onClick={() => handleTypeSwitch('expense')}
            >
              Gasto
            </button>
            <button
              type="button"
              className={`segmented-btn${type === 'income' ? ' active' : ''}`}
              onClick={() => handleTypeSwitch('income')}
            >
              Ingreso
            </button>
          </div>
        </div>

        <div className="field">
          <label htmlFor="fin-form-desc">Descripción</label>
          <input
            id="fin-form-desc"
            type="text"
            value={description}
            onChange={(e) => {
              setDescription(e.target.value)
              if (error) setError('')
            }}
            placeholder={
              type === 'income'
                ? 'Ej. Anticipo cliente, sesión fotográfica…'
                : 'Ej. Recarga API Gemini, almuerzo, transporte…'
            }
            required
          />
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="fin-form-amount">Valor (COP)</label>
            <input
              id="fin-form-amount"
              type="number"
              inputMode="decimal"
              min="1"
              step="any"
              value={amountRaw}
              onChange={(e) => {
                setAmountRaw(e.target.value)
                if (error) setError('')
              }}
              placeholder="Ej. 150000"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="fin-form-date">Fecha</label>
            <input
              id="fin-form-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="fin-form-category">Categoría</label>
            <select
              id="fin-form-category"
              value={categoryChoices.includes(category) ? category : categoryChoices[0]}
              onChange={(e) => setCategory(e.target.value)}
            >
              {categoryChoices.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="fin-form-project">Proyecto (opcional)</label>
            <select
              id="fin-form-project"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">Personal (sin proyecto)</option>
              {projects.map((proj) => {
                const parent = proj.parentProjectId
                  ? projects.find((p) => p.id === proj.parentProjectId)
                  : null
                return (
                  <option key={proj.id} value={proj.id}>
                    {parent ? `${parent.name} / ${proj.name}` : proj.name}
                  </option>
                )
              })}
            </select>
          </div>
        </div>

        <div className="field" style={{ marginBottom: 4 }}>
          <label htmlFor="fin-form-notes">Notas (opcional)</label>
          <textarea
            id="fin-form-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Referencia de factura, medio de pago o detalle…"
          />
        </div>
      </div>

      <div className="modal-actions modal-actions--sticky">
        <button type="button" className="secondary" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="primary">
          {initialEntry ? 'Guardar cambios' : 'Registrar movimiento'}
        </button>
      </div>
    </form>
  )
}

export function FinancePage({
  entries,
  projects,
  now,
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
}: FinancePageProps) {
  const meta = PAGE_META.finance
  const [period, setPeriod] = useState<FinancePeriod>('this_month')
  const [typeFilter, setTypeFilter] = useState<'all' | FinanceEntryType>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [projectFilter, setProjectFilter] = useState<string>('all')
  const [dateFilter, setDateFilter] = useState<string>('')
  const [modalState, setModalState] = useState<{
    isOpen: boolean
    editing: FinanceEntryItem | null
  }>({ isOpen: false, editing: null })
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const showFeedback = (msg: string) => {
    setFeedback(msg)
    window.setTimeout(() => {
      setFeedback((curr) => (curr === msg ? null : curr))
    }, 3000)
  }

  const projectMap = useMemo(() => {
    const map = new Map<string, ProjectItem>()
    for (const p of projects) map.set(p.id, p)
    return map
  }, [projects])

  const availableCategories = useMemo(() => {
    const set = new Set<string>([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES])
    for (const e of entries) set.add(e.category)
    return Array.from(set)
  }, [entries])

  const filteredEntries = useMemo(
    () =>
      filterFinanceEntries(entries, {
        period,
        todayKey: now.dateKey,
        type: typeFilter,
        category: categoryFilter,
        projectId: projectFilter,
        dateFilter,
      }),
    [entries, period, now.dateKey, typeFilter, categoryFilter, projectFilter, dateFilter],
  )

  const summary = useMemo(() => computeFinanceSummary(filteredEntries), [filteredEntries])

  const hasActiveFilters =
    typeFilter !== 'all' || categoryFilter !== 'all' || projectFilter !== 'all' || Boolean(dateFilter)

  return (
    <section className="mod-screen" aria-label="Finanzas">
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        actionLabel={meta.actionLabel}
        onAction={() => setModalState({ isOpen: true, editing: null })}
      />

      {feedback && (
        <div className="notice-bar" role="status">
          <span>{feedback}</span>
        </div>
      )}

      {/* Selector de período */}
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

      {/* KPIs calculados exclusivamente desde movimientos */}
      <div className="fin-kpi-grid">
        <div className="card mod-stat-card">
          <span className="mod-kpi-label">Ingresos</span>
          <strong className="mod-stat-value fin-val-income">
            {formatCurrencyCOP(summary.totalIncome)}
          </strong>
          <span className="task-meta">
            {summary.incomeCount} {summary.incomeCount === 1 ? 'movimiento' : 'movimientos'}
          </span>
        </div>

        <div className="card mod-stat-card">
          <span className="mod-kpi-label">Gastos</span>
          <strong className="mod-stat-value fin-val-expense">
            {formatCurrencyCOP(summary.totalExpense)}
          </strong>
          <span className="task-meta">
            {summary.expenseCount} {summary.expenseCount === 1 ? 'movimiento' : 'movimientos'}
          </span>
        </div>

        <div className="card mod-stat-card">
          <span className="mod-kpi-label">Balance</span>
          <strong
            className={`mod-stat-value${
              summary.balance > 0
                ? ' fin-val-income'
                : summary.balance < 0
                  ? ' fin-val-expense'
                  : ''
            }`}
          >
            {formatCurrencyCOP(summary.balance)}
          </strong>
          <span className="task-meta">
            {dateFilter ? `Fecha: ${dateFilter}` : FINANCE_PERIOD_LABELS[period]}
          </span>
        </div>
      </div>

      {/* Filtros */}
      <div className="card fin-filters-card">
        <div className="fin-filters-grid">
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="fin-filter-type">Tipo</label>
            <select
              id="fin-filter-type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | FinanceEntryType)}
            >
              <option value="all">Todos</option>
              <option value="income">Solo ingresos</option>
              <option value="expense">Solo gastos</option>
            </select>
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="fin-filter-cat">Categoría</label>
            <select
              id="fin-filter-cat"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="all">Todas las categorías</option>
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="fin-filter-project">Proyecto</label>
            <select
              id="fin-filter-project"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
            >
              <option value="all">Todos</option>
              <option value="none">Personal (sin proyecto)</option>
              {projects.map((proj) => (
                <option key={proj.id} value={proj.id}>
                  {proj.name}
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
              className="ghost-btn"
              style={{ paddingLeft: 0 }}
              onClick={() => {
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

      <div className="grid">
        {/* Lista de movimientos */}
        <Card
          title="Movimientos"
          badge={`${filteredEntries.length}`}
          headerAction={
            <button
              type="button"
              className="secondary today-add-event-btn"
              onClick={() => setModalState({ isOpen: true, editing: null })}
            >
              ＋ Registrar
            </button>
          }
        >
          {filteredEntries.length > 0 ? (
            <div>
              {filteredEntries.map((entry) => {
                const linkedProj = entry.projectId ? projectMap.get(entry.projectId) : null
                return (
                  <div key={entry.id} className="fin-entry-block">
                    <div className="list-row">
                      <div className="task-text">
                        <div className="fin-entry-title-row">
                          <span
                            className={`fin-type-dot fin-type-dot--${entry.type}`}
                            aria-hidden="true"
                          />
                          <strong className="task-title">{entry.description}</strong>
                        </div>
                        <div className="task-meta">
                          {formatShortDueDate(entry.date, now.dateKey)} · {entry.category}
                          {linkedProj ? ` · ${linkedProj.name}` : ''}
                        </div>
                        {entry.notes && <div className="task-meta">{entry.notes}</div>}
                      </div>

                      <div className="fin-entry-right">
                        <strong
                          className={`fin-entry-amount ${
                            entry.type === 'income' ? 'fin-val-income' : 'fin-val-expense'
                          }`}
                        >
                          {entry.type === 'income' ? '+' : '-'}
                          {formatCurrencyCOP(entry.amount)}
                        </strong>

                        <div className="row-actions">
                          <button
                            type="button"
                            className="ghost-btn"
                            onClick={() => setModalState({ isOpen: true, editing: entry })}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            className="ghost-btn ghost-btn--danger"
                            onClick={() => setConfirmDeleteId(entry.id)}
                          >
                            Eliminar
                          </button>
                        </div>
                      </div>
                    </div>

                    {confirmDeleteId === entry.id && (
                      <div className="cal-delete-confirm" role="alert" style={{ marginBottom: 10 }}>
                        <p>¿Eliminar el movimiento «{entry.description}»?</p>
                        <div className="cal-manager-form-actions">
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            className="danger-btn"
                            onClick={() => {
                              setConfirmDeleteId(null)
                              onDeleteEntry(entry.id)
                              showFeedback('Movimiento eliminado.')
                            }}
                          >
                            Sí, eliminar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="empty">
              <strong>
                {entries.length === 0
                  ? 'Aún no hay movimientos registrados'
                  : 'Sin movimientos para estos filtros'}
              </strong>
              {entries.length === 0
                ? 'Registra tu primer ingreso o gasto personal o de proyecto para ver totales reales aquí.'
                : 'Prueba cambiando el período o limpiando los filtros.'}
              {entries.length === 0 && (
                <div style={{ marginTop: 14 }}>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => setModalState({ isOpen: true, editing: null })}
                  >
                    ＋ Registrar primer movimiento
                  </button>
                </div>
              )}
            </div>
          )}
        </Card>

        {/* Distribución de gastos por categoría */}
        <Card title="Gastos por categoría" badge={formatCurrencyCOP(summary.totalExpense)}>
          {summary.expensesByCategory.length > 0 ? (
            <div className="fin-breakdown-list">
              {summary.expensesByCategory.map((item) => (
                <div key={item.category} className="fin-breakdown-item">
                  <div className="fin-breakdown-head">
                    <span>{item.category}</span>
                    <strong>
                      {formatCurrencyCOP(item.total)} ({item.percent}%)
                    </strong>
                  </div>
                  <div className="progress">
                    <span style={{ width: `${item.percent}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty" style={{ padding: '28px 12px' }}>
              <strong>Sin gastos en este período</strong>
              Cuando registres gastos verás aquí su distribución porcentual por categoría.
            </div>
          )}
        </Card>
      </div>

      <Modal
        isOpen={modalState.isOpen}
        title={modalState.editing ? 'Editar movimiento' : 'Nuevo movimiento'}
        onClose={() => setModalState({ isOpen: false, editing: null })}
      >
        {modalState.isOpen && (
          <FinanceFormContent
            initialEntry={modalState.editing}
            defaultDate={now.dateKey}
            projects={projects}
            onClose={() => setModalState({ isOpen: false, editing: null })}
            onSave={(input) => {
              if (modalState.editing) {
                onUpdateEntry(modalState.editing.id, input)
                showFeedback('Movimiento actualizado.')
              } else {
                onAddEntry(input)
                showFeedback(
                  input.type === 'income' ? 'Ingreso registrado.' : 'Gasto registrado.',
                )
              }
            }}
          />
        )}
      </Modal>
    </section>
  )
}
