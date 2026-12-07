import { useCallback, useState } from 'react'
import {
  financeAccountsRepository,
  isCreditAccountType,
  isLiquidAccountType,
  TITHE_ACCOUNT_ID,
} from '../services/repositories/financeAccountsRepository'
import {
  financeMovementsRepository,
  type RecordCreditPaymentInput,
  type RecordCreditPurchaseInput,
  type RecordExpenseInput,
  type RecordIncomeInput,
  type RecordTitheSettlementInput,
  type RecordTransferInput,
} from '../services/repositories/financeMovementsRepository'
import { habitsRepository } from '../services/repositories/habitsRepository'
import { notesRepository } from '../services/repositories/notesRepository'
import { projectsRepository } from '../services/repositories/projectsRepository'
import type {
  FinanceAccount,
  FinanceAccountInput,
  FinanceAccountSnapshot,
  FinanceDashboardOverview,
  FinanceMovementItem,
  HabitDefinition,
  HabitInput,
  HabitLogItem,
  NoteInput,
  NoteItem,
  ProjectInput,
  ProjectItem,
  TitheSummary,
} from '../types/agenda'

interface FinanceStateBundle {
  accounts: FinanceAccountSnapshot[]
  movements: FinanceMovementItem[]
  titheSummary: TitheSummary
  overview: FinanceDashboardOverview
}

/**
 * Hook centralizado para los módulos de gestión personal y empresarial
 * (Proyectos, Hábitos, Notas y Finanzas), apoyado en repositorios locales
 * preparados para conectarse posteriormente con Supabase sin cambiar la UI.
 */
export function useWorkspaceModules() {
  const [projects, setProjects] = useState<ProjectItem[]>(() => projectsRepository.listActive())
  const [habits, setHabits] = useState<HabitDefinition[]>(() => habitsRepository.listActiveHabits())
  const [habitLogs, setHabitLogs] = useState<HabitLogItem[]>(() => habitsRepository.listLogs())
  const [notes, setNotes] = useState<NoteItem[]>(() => notesRepository.listActive())
  const [financeState, setFinanceState] = useState<FinanceStateBundle>(() =>
    financeMovementsRepository.getSnapshotBundle(),
  )

  const refreshFinance = useCallback(() => {
    setFinanceState(financeMovementsRepository.getSnapshotBundle())
  }, [])

  const reloadWorkspaceFromStorage = useCallback(() => {
    setProjects(projectsRepository.listActive())
    setHabits(habitsRepository.listActiveHabits())
    setHabitLogs(habitsRepository.listLogs())
    setNotes(notesRepository.listActive())
    setFinanceState(financeMovementsRepository.getSnapshotBundle())
  }, [])

  // Proyectos
  const addProject = useCallback((input: ProjectInput): ProjectItem => {
    const created = projectsRepository.create(input)
    setProjects(projectsRepository.listActive())
    return created
  }, [])

  const updateProject = useCallback((id: string, patch: Partial<ProjectInput>): ProjectItem | null => {
    const updated = projectsRepository.update(id, patch)
    if (updated) setProjects(projectsRepository.listActive())
    return updated
  }, [])

  const deleteProject = useCallback((id: string) => {
    setProjects(projectsRepository.softDelete(id))
  }, [])

  // Hábitos y registros diarios
  const addHabit = useCallback((input: HabitInput): HabitDefinition => {
    const created = habitsRepository.createHabit(input)
    setHabits(habitsRepository.listActiveHabits())
    return created
  }, [])

  const updateHabit = useCallback((id: string, patch: Partial<HabitInput>): HabitDefinition | null => {
    const updated = habitsRepository.updateHabit(id, patch)
    if (updated) setHabits(habitsRepository.listActiveHabits())
    return updated
  }, [])

  const deleteHabit = useCallback((id: string) => {
    setHabits(habitsRepository.softDeleteHabit(id))
  }, [])

  const toggleHabitCompletion = useCallback((habitId: string, dateKey: string): boolean => {
    const result = habitsRepository.toggleCompletion(habitId, dateKey)
    setHabitLogs(result.logs)
    return result.completed
  }, [])

  // Notas
  const addNote = useCallback((input: NoteInput): NoteItem => {
    const created = notesRepository.create(input)
    setNotes(notesRepository.listActive())
    return created
  }, [])

  const updateNote = useCallback((id: string, patch: Partial<NoteInput>): NoteItem | null => {
    const updated = notesRepository.update(id, patch)
    if (updated) setNotes(notesRepository.listActive())
    return updated
  }, [])

  const deleteNote = useCallback((id: string) => {
    setNotes(notesRepository.softDelete(id))
  }, [])

  // Finanzas: cuentas, saldos iniciales, diezmo, transferencias, tarjetas y reversiones
  const createFinanceAccount = useCallback(
    (input: FinanceAccountInput, dateKey: string) => {
      const result = financeMovementsRepository.createAccountWithOpeningBalance(input, dateKey)
      refreshFinance()
      return result
    },
    [refreshFinance],
  )

  const updateFinanceAccount = useCallback(
    (
      id: string,
      patch: Partial<
        Pick<
          FinanceAccount,
          'name' | 'institution' | 'creditLimit' | 'allowNegative' | 'allowOverdraft'
        >
      >,
    ) => {
      const updated = financeAccountsRepository.update(id, patch)
      refreshFinance()
      return updated
    },
    [refreshFinance],
  )

  const setFinanceAccountOpeningBalance = useCallback(
    (accountId: string, amount: number, dateKey: string, notes?: string) => {
      const res = financeMovementsRepository.setAccountOpeningBalance(
        accountId,
        amount,
        dateKey,
        notes,
      )
      refreshFinance()
      return res
    },
    [refreshFinance],
  )

  const deleteFinanceAccount = useCallback(
    (accountId: string) => {
      if (accountId === TITHE_ACCOUNT_ID) {
        throw new Error('La cuenta especial Diezmo no se puede eliminar.')
      }
      const bundle = financeMovementsRepository.getSnapshotBundle()
      const target = bundle.accounts.find((a) => a.id === accountId)
      if (!target) {
        throw new Error('No se encontró la cuenta seleccionada.')
      }
      if (isLiquidAccountType(target.type) && target.currentBalance !== 0) {
        throw new Error(
          `Transfiere o ajusta el saldo de ${target.name} a $0 antes de eliminarla.`,
        )
      }
      if (isCreditAccountType(target.type) && target.creditUsed > 0) {
        throw new Error(
          `Liquida la deuda pendiente de ${target.name} antes de eliminarla.`,
        )
      }
      financeAccountsRepository.softDelete(accountId)
      refreshFinance()
    },
    [refreshFinance],
  )

  const recordFinanceIncome = useCallback(
    (input: RecordIncomeInput) => {
      const result = financeMovementsRepository.recordIncome(input)
      refreshFinance()
      return result
    },
    [refreshFinance],
  )

  const recordFinanceExpense = useCallback(
    (input: RecordExpenseInput) => {
      const result = financeMovementsRepository.recordExpense(input)
      refreshFinance()
      return result
    },
    [refreshFinance],
  )

  const recordFinanceTransfer = useCallback(
    (input: RecordTransferInput) => {
      const result = financeMovementsRepository.recordTransfer(input)
      refreshFinance()
      return result
    },
    [refreshFinance],
  )

  const recordTitheSettlement = useCallback(
    (input: RecordTitheSettlementInput) => {
      const result = financeMovementsRepository.recordTitheSettlement(input)
      refreshFinance()
      return result
    },
    [refreshFinance],
  )

  const recordCreditPurchase = useCallback(
    (input: RecordCreditPurchaseInput) => {
      const result = financeMovementsRepository.recordCreditPurchase(input)
      refreshFinance()
      return result
    },
    [refreshFinance],
  )

  const recordCreditPayment = useCallback(
    (input: RecordCreditPaymentInput) => {
      const result = financeMovementsRepository.recordCreditPayment(input)
      refreshFinance()
      return result
    },
    [refreshFinance],
  )

  const reverseFinanceMovement = useCallback(
    (movementId: string, dateKey: string, reason?: string) => {
      const result = financeMovementsRepository.reverseMovement(movementId, dateKey, reason)
      refreshFinance()
      return result
    },
    [refreshFinance],
  )

  return {
    projects,
    habits,
    habitLogs,
    notes,
    financeAccounts: financeState.accounts,
    financeMovements: financeState.movements,
    titheSummary: financeState.titheSummary,
    financeOverview: financeState.overview,
    addProject,
    updateProject,
    deleteProject,
    addHabit,
    updateHabit,
    deleteHabit,
    toggleHabitCompletion,
    addNote,
    updateNote,
    deleteNote,
    createFinanceAccount,
    updateFinanceAccount,
    setFinanceAccountOpeningBalance,
    deleteFinanceAccount,
    recordFinanceIncome,
    recordFinanceExpense,
    recordFinanceTransfer,
    recordTitheSettlement,
    recordCreditPurchase,
    recordCreditPayment,
    reverseFinanceMovement,
    reloadWorkspaceFromStorage,
  }
}
