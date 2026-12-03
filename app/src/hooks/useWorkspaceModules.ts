import { useCallback, useState } from 'react'
import { financeRepository } from '../services/repositories/financeRepository'
import { habitsRepository } from '../services/repositories/habitsRepository'
import { notesRepository } from '../services/repositories/notesRepository'
import { projectsRepository } from '../services/repositories/projectsRepository'
import type {
  FinanceEntryInput,
  FinanceEntryItem,
  HabitDefinition,
  HabitInput,
  HabitLogItem,
  NoteInput,
  NoteItem,
  ProjectInput,
  ProjectItem,
} from '../types/agenda'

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
  const [financeEntries, setFinanceEntries] = useState<FinanceEntryItem[]>(() =>
    financeRepository.listActive(),
  )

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

  // Finanzas
  const addFinanceEntry = useCallback((input: FinanceEntryInput): FinanceEntryItem => {
    const created = financeRepository.create(input)
    setFinanceEntries(financeRepository.listActive())
    return created
  }, [])

  const updateFinanceEntry = useCallback(
    (id: string, patch: Partial<FinanceEntryInput>): FinanceEntryItem | null => {
      const updated = financeRepository.update(id, patch)
      if (updated) setFinanceEntries(financeRepository.listActive())
      return updated
    },
    [],
  )

  const deleteFinanceEntry = useCallback((id: string) => {
    setFinanceEntries(financeRepository.softDelete(id))
  }, [])

  return {
    projects,
    habits,
    habitLogs,
    notes,
    financeEntries,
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
    addFinanceEntry,
    updateFinanceEntry,
    deleteFinanceEntry,
  }
}
