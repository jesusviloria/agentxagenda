import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Card } from '../components/ui/Card'
import { Modal } from '../components/ui/Modal'
import { PageHeader } from '../components/ui/PageHeader'
import { PAGE_META } from '../data/mockData'
import {
  computeHabitStats,
  formatHabitFrequencyLabel,
  HABIT_COLOR_PALETTE,
  WEEKDAY_OPTIONS,
} from '../services/repositories/habitsRepository'
import type { HabitDefinition, HabitFrequency, HabitInput, HabitLogItem } from '../types/agenda'
import type { BogotaNow } from '../utils/dateTime'
import { formatShortDueDate } from '../utils/dateTime'

interface HabitsPageProps {
  habits: HabitDefinition[]
  logs: HabitLogItem[]
  now: BogotaNow
  onAddHabit: (input: HabitInput) => HabitDefinition
  onUpdateHabit: (id: string, patch: Partial<HabitInput>) => HabitDefinition | null
  onDeleteHabit: (id: string) => void
  onToggleCompletion: (habitId: string, dateKey: string) => boolean
}

function HabitFormContent({
  initialHabit,
  onClose,
  onSave,
}: {
  initialHabit: HabitDefinition | null
  onClose: () => void
  onSave: (input: HabitInput) => void
}) {
  const [name, setName] = useState(initialHabit?.name ?? '')
  const [description, setDescription] = useState(initialHabit?.description ?? '')
  const [color, setColor] = useState(initialHabit?.color ?? HABIT_COLOR_PALETTE[0])
  const [frequency, setFrequency] = useState<HabitFrequency>(initialHabit?.frequency ?? 'daily')
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>(
    initialHabit?.daysOfWeek ?? [1, 2, 3, 4, 5],
  )
  const [active, setActive] = useState<boolean>(initialHabit?.active ?? true)
  const [error, setError] = useState('')

  const toggleDay = (dayVal: number) => {
    setDaysOfWeek((curr) =>
      curr.includes(dayVal) ? curr.filter((d) => d !== dayVal) : [...curr, dayVal],
    )
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) {
      setError('Escribe un nombre para el hábito.')
      return
    }
    if (frequency === 'specific_days' && daysOfWeek.length === 0) {
      setError('Selecciona al menos un día de la semana.')
      return
    }

    onSave({
      name: cleanName,
      description: description.trim() || undefined,
      color,
      frequency,
      daysOfWeek: frequency === 'specific_days' ? daysOfWeek : [0, 1, 2, 3, 4, 5, 6],
      active,
    })
    onClose()
  }

  return (
    <form className="modal-form" onSubmit={handleSubmit}>
      <div className="modal-form-body">
        {error && <p className="form-error">{error}</p>}

        <div className="field">
          <label htmlFor="habit-form-name">Nombre del hábito</label>
          <input
            id="habit-form-name"
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (error) setError('')
            }}
            placeholder="Ej. Mañana con Dios, leer 20 min, entrenar"
            required
          />
        </div>

        <div className="field">
          <label htmlFor="habit-form-desc">Descripción (opcional)</label>
          <textarea
            id="habit-form-desc"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Detalle breve o disparador diario…"
          />
        </div>

        <div className="field">
          <label>Frecuencia</label>
          <div className="segmented" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <button
              type="button"
              className={`segmented-btn${frequency === 'daily' ? ' active' : ''}`}
              onClick={() => setFrequency('daily')}
            >
              Diaria
            </button>
            <button
              type="button"
              className={`segmented-btn${frequency === 'specific_days' ? ' active' : ''}`}
              onClick={() => setFrequency('specific_days')}
            >
              Días específicos
            </button>
          </div>
        </div>

        {frequency === 'specific_days' && (
          <div className="field">
            <label>Días programados</label>
            <div className="habit-days-picker">
              {WEEKDAY_OPTIONS.map((opt) => {
                const selected = daysOfWeek.includes(opt.value)
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={`habit-day-pill${selected ? ' active' : ''}`}
                    aria-pressed={selected}
                    aria-label={opt.label}
                    onClick={() => toggleDay(opt.value)}
                  >
                    {opt.short}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div className="field">
          <label>Color</label>
          <div className="color-swatches">
            {HABIT_COLOR_PALETTE.map((swatch) => (
              <button
                key={swatch}
                type="button"
                className={`color-swatch${color === swatch ? ' active' : ''}`}
                style={{ backgroundColor: swatch }}
                aria-label={`Color ${swatch}`}
                onClick={() => setColor(swatch)}
              />
            ))}
          </div>
        </div>

        {initialHabit && (
          <div className="field" style={{ marginBottom: 4 }}>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
              />
              <span>Hábito activo</span>
            </label>
          </div>
        )}
      </div>

      <div className="modal-actions modal-actions--sticky">
        <button type="button" className="secondary" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="primary">
          {initialHabit ? 'Guardar cambios' : 'Crear hábito'}
        </button>
      </div>
    </form>
  )
}

export function HabitsPage({
  habits,
  logs,
  now,
  onAddHabit,
  onUpdateHabit,
  onDeleteHabit,
  onToggleCompletion,
}: HabitsPageProps) {
  const meta = PAGE_META.habits
  const [filterTab, setFilterTab] = useState<'active' | 'paused' | 'all'>('active')
  const [modalState, setModalState] = useState<{
    isOpen: boolean
    editing: HabitDefinition | null
  }>({ isOpen: false, editing: null })
  const [historyHabitId, setHistoryHabitId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const showFeedback = (msg: string) => {
    setFeedback(msg)
    window.setTimeout(() => {
      setFeedback((curr) => (curr === msg ? null : curr))
    }, 3000)
  }

  const statsByHabitId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeHabitStats>>()
    for (const habit of habits) {
      map.set(habit.id, computeHabitStats(habit, logs, now.dateKey))
    }
    return map
  }, [habits, logs, now.dateKey])

  const activeHabits = useMemo(() => habits.filter((h) => h.active), [habits])
  const pausedHabits = useMemo(() => habits.filter((h) => !h.active), [habits])

  const scheduledTodayActive = useMemo(
    () => activeHabits.filter((h) => statsByHabitId.get(h.id)?.scheduledToday),
    [activeHabits, statsByHabitId],
  )
  const completedTodayActive = useMemo(
    () => scheduledTodayActive.filter((h) => statsByHabitId.get(h.id)?.completedToday),
    [scheduledTodayActive, statsByHabitId],
  )
  const pendingTodayActive = useMemo(
    () => scheduledTodayActive.filter((h) => !statsByHabitId.get(h.id)?.completedToday),
    [scheduledTodayActive, statsByHabitId],
  )

  const dailyProgress =
    scheduledTodayActive.length === 0
      ? 0
      : Math.round((completedTodayActive.length / scheduledTodayActive.length) * 100)

  const bestCurrentStreak = useMemo(() => {
    let max = 0
    for (const h of activeHabits) {
      const s = statsByHabitId.get(h.id)?.currentStreak ?? 0
      if (s > max) max = s
    }
    return max
  }, [activeHabits, statsByHabitId])

  const visibleHabits =
    filterTab === 'active' ? activeHabits : filterTab === 'paused' ? pausedHabits : habits

  const historyHabit = historyHabitId ? (habits.find((h) => h.id === historyHabitId) ?? null) : null
  const historyHabitLogs = useMemo(
    () =>
      historyHabit
        ? logs
            .filter((l) => l.habitId === historyHabit.id)
            .sort((a, b) => b.date.localeCompare(a.date))
        : [],
    [historyHabit, logs],
  )

  return (
    <section className="mod-screen" aria-label="Hábitos">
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

      {/* Resumen diario */}
      <div className="mod-summary-grid">
        <div className="card mod-stat-card">
          <span className="mod-kpi-label">Progreso de hoy</span>
          <strong className="mod-stat-value">{dailyProgress}%</strong>
          <div className="progress" style={{ marginTop: 8 }}>
            <span style={{ width: `${dailyProgress}%` }} />
          </div>
          <span className="task-meta">
            {completedTodayActive.length} de {scheduledTodayActive.length} programados hoy
          </span>
        </div>

        <div className="card mod-stat-card">
          <span className="mod-kpi-label">Pendientes hoy</span>
          <strong className="mod-stat-value">{pendingTodayActive.length}</strong>
          <span className="task-meta">
            {completedTodayActive.length} completados hoy
          </span>
        </div>

        <div className="card mod-stat-card">
          <span className="mod-kpi-label">Hábitos activos</span>
          <strong className="mod-stat-value">{activeHabits.length}</strong>
          <span className="task-meta">{pausedHabits.length} pausados</span>
        </div>

        <div className="card mod-stat-card">
          <span className="mod-kpi-label">Mejor racha actual</span>
          <strong className="mod-stat-value">{bestCurrentStreak} d</strong>
          <span className="task-meta">Días consecutivos</span>
        </div>
      </div>

      <div className="tabs" role="tablist" aria-label="Filtrar hábitos">
        <button
          type="button"
          role="tab"
          aria-selected={filterTab === 'active'}
          className={filterTab === 'active' ? 'active' : undefined}
          onClick={() => setFilterTab('active')}
        >
          Activos ({activeHabits.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filterTab === 'paused'}
          className={filterTab === 'paused' ? 'active' : undefined}
          onClick={() => setFilterTab('paused')}
        >
          Pausados ({pausedHabits.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filterTab === 'all'}
          className={filterTab === 'all' ? 'active' : undefined}
          onClick={() => setFilterTab('all')}
        >
          Todos ({habits.length})
        </button>
      </div>

      {visibleHabits.length > 0 ? (
        <div className="habit-list">
          {visibleHabits.map((habit) => {
            const stats = statsByHabitId.get(habit.id)!
            return (
              <div
                key={habit.id}
                className={`card habit-card${!habit.active ? ' habit-card--paused' : ''}`}
              >
                <div className="habit-card-main">
                  <button
                    type="button"
                    className={`habit-check-btn${stats.completedToday ? ' done' : ''}`}
                    style={{ borderColor: habit.color, backgroundColor: stats.completedToday ? habit.color : undefined }}
                    aria-pressed={stats.completedToday}
                    aria-label={
                      stats.completedToday
                        ? `Deshacer cumplimiento de hoy: ${habit.name}`
                        : `Registrar cumplimiento de hoy: ${habit.name}`
                    }
                    disabled={!habit.active}
                    onClick={() => {
                      const doneNow = onToggleCompletion(habit.id, now.dateKey)
                      showFeedback(
                        doneNow
                          ? `Cumplimiento registrado: ${habit.name}`
                          : `Registro de hoy deshecho: ${habit.name}`,
                      )
                    }}
                  >
                    {stats.completedToday ? '✓' : ''}
                  </button>

                  <div className="habit-card-body">
                    <div className="habit-card-header">
                      <div className="habit-title-group">
                        <h3 className="habit-title">{habit.name}</h3>
                        <span className="tag">
                          {formatHabitFrequencyLabel(habit.frequency, habit.daysOfWeek)}
                        </span>
                        {!habit.active && <span className="tag">Pausado</span>}
                        {habit.active && !stats.scheduledToday && (
                          <span className="tag">Descanso hoy</span>
                        )}
                      </div>

                      <div className="habit-metrics-pills">
                        <span className="habit-metric-pill">
                          🔥 {stats.currentStreak} d
                        </span>
                        <span className="habit-metric-pill">
                          {stats.completionRate30d}% (30d)
                        </span>
                      </div>
                    </div>

                    {habit.description && <p className="habit-desc">{habit.description}</p>}

                    {/* Historial rápido de últimos 14 días */}
                    <div className="habit-heat-row" aria-label="Últimos 14 días">
                      {stats.recent14Days.map((day) => (
                        <button
                          key={day.dateKey}
                          type="button"
                          className={[
                            'habit-heat-cell',
                            day.completed ? 'is-done' : '',
                            !day.scheduled ? 'is-off' : '',
                            day.dateKey === now.dateKey ? 'is-today' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          style={day.completed ? { backgroundColor: habit.color } : undefined}
                          title={`${formatShortDueDate(day.dateKey, now.dateKey)}: ${day.completed ? 'Cumplido' : 'Sin registro'}`}
                          disabled={!habit.active}
                          onClick={() => onToggleCompletion(habit.id, day.dateKey)}
                        />
                      ))}
                    </div>

                    <div className="habit-card-footer">
                      <span className="task-meta">
                        Mejor racha: {stats.bestStreak} d · Total: {stats.totalCompletions}{' '}
                        {stats.totalCompletions === 1 ? 'registro' : 'registros'}
                      </span>

                      <div className="row-actions">
                        <button
                          type="button"
                          className="ghost-btn"
                          onClick={() => setHistoryHabitId(habit.id)}
                        >
                          Historial
                        </button>
                        <button
                          type="button"
                          className="ghost-btn"
                          onClick={() => {
                            onUpdateHabit(habit.id, { active: !habit.active })
                            showFeedback(
                              habit.active ? `Hábito pausado: ${habit.name}` : `Hábito reactivado: ${habit.name}`,
                            )
                          }}
                        >
                          {habit.active ? 'Pausar' : 'Activar'}
                        </button>
                        <button
                          type="button"
                          className="ghost-btn"
                          onClick={() => setModalState({ isOpen: true, editing: habit })}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          className="ghost-btn ghost-btn--danger"
                          onClick={() => setConfirmDeleteId(habit.id)}
                        >
                          Eliminar
                        </button>
                      </div>
                    </div>

                    {confirmDeleteId === habit.id && (
                      <div className="cal-delete-confirm" role="alert" style={{ marginTop: 10 }}>
                        <p>¿Eliminar el hábito «{habit.name}»?</p>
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
                              onDeleteHabit(habit.id)
                              showFeedback('Hábito eliminado.')
                            }}
                          >
                            Sí, eliminar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <Card>
          <div className="empty">
            <strong>
              {filterTab === 'paused'
                ? 'No tienes hábitos pausados'
                : 'Aún no has creado hábitos'}
            </strong>
            {filterTab === 'paused'
              ? 'Tus hábitos pausados aparecerán aquí.'
              : 'Crea tu primer hábito diario o por días específicos para comenzar a construir rachas reales.'}
            {filterTab !== 'paused' && (
              <div style={{ marginTop: 14 }}>
                <button
                  type="button"
                  className="primary"
                  onClick={() => setModalState({ isOpen: true, editing: null })}
                >
                  ＋ Crear primer hábito
                </button>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* Modal crear / editar hábito */}
      <Modal
        isOpen={modalState.isOpen}
        title={modalState.editing ? 'Editar hábito' : 'Nuevo hábito'}
        onClose={() => setModalState({ isOpen: false, editing: null })}
      >
        {modalState.isOpen && (
          <HabitFormContent
            initialHabit={modalState.editing}
            onClose={() => setModalState({ isOpen: false, editing: null })}
            onSave={(input) => {
              if (modalState.editing) {
                onUpdateHabit(modalState.editing.id, input)
                showFeedback('Hábito actualizado.')
              } else {
                const created = onAddHabit(input)
                showFeedback(`Hábito «${created.name}» creado.`)
              }
            }}
          />
        )}
      </Modal>

      {/* Modal historial de cumplimiento */}
      <Modal
        isOpen={Boolean(historyHabit)}
        title={historyHabit ? `Historial · ${historyHabit.name}` : 'Historial'}
        onClose={() => setHistoryHabitId(null)}
      >
        {historyHabit && (
          <div className="habit-history-modal">
            {(() => {
              const st = statsByHabitId.get(historyHabit.id)!
              return (
                <div className="mod-kpi-row" style={{ marginBottom: 14 }}>
                  <div className="mod-kpi-box">
                    <span className="mod-kpi-label">Racha actual</span>
                    <strong>{st.currentStreak} d</strong>
                  </div>
                  <div className="mod-kpi-box">
                    <span className="mod-kpi-label">Mejor racha</span>
                    <strong>{st.bestStreak} d</strong>
                  </div>
                  <div className="mod-kpi-box">
                    <span className="mod-kpi-label">Cumplimiento 30d</span>
                    <strong>{st.completionRate30d}%</strong>
                  </div>
                </div>
              )
            })()}

            {historyHabitLogs.length > 0 ? (
              <div className="habit-history-list">
                {historyHabitLogs.slice(0, 60).map((log) => (
                  <div key={log.id} className="list-row">
                    <div>
                      <div className="task-title">{formatShortDueDate(log.date, now.dateKey)}</div>
                      <div className="task-meta">{log.date}</div>
                    </div>
                    <button
                      type="button"
                      className="ghost-btn ghost-btn--danger"
                      onClick={() => onToggleCompletion(historyHabit.id, log.date)}
                    >
                      Deshacer
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty" style={{ padding: '24px 12px' }}>
                <strong>Sin registros aún</strong>
                Marca este hábito desde su tarjeta para empezar a construir el historial.
              </div>
            )}
          </div>
        )}
      </Modal>
    </section>
  )
}
