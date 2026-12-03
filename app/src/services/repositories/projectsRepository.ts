import type { ProjectInput, ProjectItem, ProjectStatus, TaskItem } from '../../types/agenda'

const PROJECTS_STORAGE_KEY = 'agenda_agentx_projects_v1'
const PROJECTS_SEEDED_KEY = 'agenda_agentx_projects_seeded_v1'
const PROJECT_TASKS_SEEDED_KEY = 'agenda_agentx_project_tasks_seeded_v1'
const SCHEMA_VERSION_KEY = 'agenda_agentx_projects_schema_version'
const CURRENT_SCHEMA_VERSION = '1'

const SEED_TIMESTAMP = '2026-12-03T00:00:00.000Z'

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  active: 'Activo',
  paused: 'Pausado',
  completed: 'Finalizado',
}

export const PROJECT_COLOR_PALETTE = [
  '#7D987C',
  '#4E8A7A',
  '#5D7EA8',
  '#9A7B56',
  '#A56B63',
  '#7C6FA6',
  '#B68F40',
]

export const AGENTX_BUSINESS_PROJECT_ID = 'proj_agentx_business'

export const INITIAL_PROJECTS_SEED: ProjectItem[] = [
  {
    id: 'proj_agentx_agenda',
    name: 'AGENTX Agenda',
    status: 'active',
    goal: 'Consolidar mi sistema personal y empresarial de agenda, tareas, calendario y finanzas.',
    description: 'Aplicación PWA personal con enfoque minimalista, offline-first y multidispositivo.',
    notes: '',
    color: '#7D987C',
    parentProjectId: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    deletedAt: null,
  },
  {
    id: 'proj_agentx_comercial',
    name: 'AGENTX Comercial',
    status: 'active',
    goal: 'Mantener la operación comercial y la infraestructura de IA lista para producción.',
    description: 'Gestión de clientes, automatizaciones y facturación comercial de AGENTX.',
    notes: '',
    color: '#5D7EA8',
    parentProjectId: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    deletedAt: null,
  },
  {
    id: 'proj_estudio_jv',
    name: 'Estudio Fotográfico JV',
    status: 'active',
    goal: 'Organizar contratos, entregas y sesiones fotográficas con claridad.',
    description: 'Operación creativa, contratos de clientes y producción del estudio.',
    notes: '',
    color: '#9A7B56',
    parentProjectId: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    deletedAt: null,
  },
  {
    id: 'proj_consagrados',
    name: 'Consagrados',
    status: 'active',
    goal: 'Coordinar logística, actividades y recursos del equipo.',
    description: 'Iniciativas, coordinación de grupo y seguimiento de pendientes.',
    notes: '',
    color: '#7C6FA6',
    parentProjectId: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    deletedAt: null,
  },
  {
    id: AGENTX_BUSINESS_PROJECT_ID,
    name: 'AGENTX Business',
    status: 'active',
    goal: 'Acompañar implementaciones y demostraciones para clientes de AGENTX.',
    description: 'Contenedor de proyectos de clientes activos.',
    notes: '',
    color: '#4E8A7A',
    parentProjectId: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    deletedAt: null,
  },
  {
    id: 'proj_client_beraka',
    name: 'Beraka Bites',
    status: 'active',
    goal: 'Realizar primera demostración y validar alcance.',
    description: 'Proyecto cliente dentro de AGENTX Business.',
    notes: '',
    color: '#B68F40',
    parentProjectId: AGENTX_BUSINESS_PROJECT_ID,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    deletedAt: null,
  },
  {
    id: 'proj_client_arca',
    name: 'Librería Arca De Salvación',
    status: 'active',
    goal: 'Completar etapa de pruebas para avanzar a producción.',
    description: 'Proyecto cliente dentro de AGENTX Business.',
    notes: '',
    color: '#5D7EA8',
    parentProjectId: AGENTX_BUSINESS_PROJECT_ID,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    deletedAt: null,
  },
  {
    id: 'proj_client_eliab',
    name: 'Eliab’s Coffee',
    status: 'active',
    goal: 'Definir e implementar el flujo de negocio.',
    description: 'Proyecto cliente dentro de AGENTX Business.',
    notes: '',
    color: '#A56B63',
    parentProjectId: AGENTX_BUSINESS_PROJECT_ID,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    deletedAt: null,
  },
]

/**
 * Tareas iniciales reales del sistema existente, vinculadas por projectId.
 * Todas inician pendientes, sin dueDate asignada y con máximo una siguiente acción por proyecto.
 */
export const INITIAL_PROJECT_TASKS_SEED: TaskItem[] = [
  {
    id: 'task_seed_agenda_cal_colors',
    title: 'Revisar tipos de calendario y asignar un color a cada uno.',
    priority: 'media',
    completed: false,
    projectId: 'proj_agentx_agenda',
    isNextAction: true,
    recurrenceRule: null,
    recurrenceEndDate: null,
    parentTaskId: null,
    occurrenceDate: null,
    reminderMinutesBefore: null,
    deletedAt: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'task_seed_agenda_push_10m',
    title:
      'Revisar las notificaciones para que se envíen al teléfono al llegar la hora de un evento o 10 minutos antes.',
    priority: 'alta',
    completed: false,
    projectId: 'proj_agentx_agenda',
    isNextAction: false,
    recurrenceRule: null,
    recurrenceEndDate: null,
    parentTaskId: null,
    occurrenceDate: null,
    reminderMinutesBefore: null,
    deletedAt: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'task_seed_comercial_gemini',
    title: 'Ingresar saldo a Gemini para la facturación.',
    priority: 'alta',
    completed: false,
    projectId: 'proj_agentx_comercial',
    isNextAction: true,
    recurrenceRule: null,
    recurrenceEndDate: null,
    parentTaskId: null,
    occurrenceDate: null,
    reminderMinutesBefore: null,
    deletedAt: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'task_seed_estudio_ali',
    title: 'Preparar contrato de ALI.',
    priority: 'alta',
    completed: false,
    projectId: 'proj_estudio_jv',
    isNextAction: true,
    recurrenceRule: null,
    recurrenceEndDate: null,
    parentTaskId: null,
    occurrenceDate: null,
    reminderMinutesBefore: null,
    deletedAt: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'task_seed_consagrados_yonathan',
    title: 'Escribir a Yonathan para solicitar el dinero de las camisetas.',
    priority: 'media',
    completed: false,
    projectId: 'proj_consagrados',
    isNextAction: true,
    recurrenceRule: null,
    recurrenceEndDate: null,
    parentTaskId: null,
    occurrenceDate: null,
    reminderMinutesBefore: null,
    deletedAt: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'task_seed_beraka_demo',
    title: 'Esperar respuesta para hacer primera demostración.',
    priority: 'media',
    completed: false,
    projectId: 'proj_client_beraka',
    isNextAction: true,
    recurrenceRule: null,
    recurrenceEndDate: null,
    parentTaskId: null,
    occurrenceDate: null,
    reminderMinutesBefore: null,
    deletedAt: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'task_seed_arca_pruebas',
    title: 'Esperar pruebas para continuar.',
    priority: 'media',
    completed: false,
    projectId: 'proj_client_arca',
    isNextAction: true,
    recurrenceRule: null,
    recurrenceEndDate: null,
    parentTaskId: null,
    occurrenceDate: null,
    reminderMinutesBefore: null,
    deletedAt: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'task_seed_eliab_flujo',
    title: 'Esperar flujo de negocio para poder implementarlo.',
    priority: 'media',
    completed: false,
    projectId: 'proj_client_eliab',
    isNextAction: true,
    recurrenceRule: null,
    recurrenceEndDate: null,
    parentTaskId: null,
    occurrenceDate: null,
    reminderMinutesBefore: null,
    deletedAt: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
]

function createProjectId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `proj_${crypto.randomUUID()}`
  }
  return `proj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isValidProject(value: unknown): value is ProjectItem {
  if (!isRecord(value)) return false
  const statusValid =
    value.status === 'active' || value.status === 'paused' || value.status === 'completed'
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    statusValid &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    (value.goal === undefined || typeof value.goal === 'string') &&
    (value.description === undefined || typeof value.description === 'string') &&
    (value.notes === undefined || typeof value.notes === 'string') &&
    (value.color === undefined || typeof value.color === 'string') &&
    (value.parentProjectId === undefined ||
      value.parentProjectId === null ||
      typeof value.parentProjectId === 'string') &&
    (value.deletedAt === undefined ||
      value.deletedAt === null ||
      typeof value.deletedAt === 'string')
  )
}

function readProjectsRaw(): ProjectItem[] | null {
  try {
    const raw = window.localStorage.getItem(PROJECTS_STORAGE_KEY)
    if (raw === null) return null
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    const seen = new Set<string>()
    return parsed.filter((item): item is ProjectItem => {
      if (!isValidProject(item) || seen.has(item.id)) return false
      seen.add(item.id)
      return true
    })
  } catch {
    return null
  }
}

function writeProjectsRaw(projects: ProjectItem[]): void {
  try {
    window.localStorage.setItem(SCHEMA_VERSION_KEY, CURRENT_SCHEMA_VERSION)
    window.localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects))
  } catch {
    // Ignorar errores de cuota sin bloquear la interfaz
  }
}

export interface ProjectMetrics {
  totalTasks: number
  pendingTasks: number
  completedTasks: number
  priorityPendingTasks: number
  progressPercent: number
  nextAction: TaskItem | null
}

/**
 * Calcula métricas derivadas de un proyecto a partir de las tareas reales del sistema.
 * Si incluye subproyectos (ej. AGENTX Business), permite agregar también el avance global.
 */
export function computeProjectMetrics(
  projectId: string,
  allTasks: TaskItem[],
  childProjectIds: string[] = [],
): ProjectMetrics {
  const scopeIds = new Set<string>([projectId, ...childProjectIds])
  const directTasks = allTasks.filter((t) => !t.deletedAt && t.projectId === projectId)
  const scopedTasks = allTasks.filter(
    (t) => !t.deletedAt && Boolean(t.projectId && scopeIds.has(t.projectId)),
  )

  const pendingScoped = scopedTasks.filter((t) => !t.completed)
  const completedScoped = scopedTasks.filter((t) => t.completed)
  const priorityPending = pendingScoped.filter((t) => t.priority === 'alta')
  const nextAction =
    directTasks.find((t) => !t.completed && t.isNextAction) ??
    pendingScoped.find((t) => t.isNextAction) ??
    null

  const progressPercent =
    scopedTasks.length === 0
      ? 0
      : Math.round((completedScoped.length / scopedTasks.length) * 100)

  return {
    totalTasks: scopedTasks.length,
    pendingTasks: pendingScoped.length,
    completedTasks: completedScoped.length,
    priorityPendingTasks: priorityPending.length,
    progressPercent,
    nextAction,
  }
}

/**
 * Aplica la regla de negocio: cada proyecto tiene como máximo UNA siguiente acción.
 * Al marcar `targetTaskId` como siguiente acción en `projectId`, desmarca cualquier otra
 * del mismo proyecto sin tocar tareas de otros proyectos.
 */
export function applyNextActionSelection(
  allTasks: TaskItem[],
  projectId: string,
  targetTaskId: string | null,
  nowIso: string = new Date().toISOString(),
): { nextTasks: TaskItem[]; changedTaskIds: string[] } {
  const changedTaskIds: string[] = []
  const nextTasks = allTasks.map((task) => {
    if (task.deletedAt || task.projectId !== projectId) return task
    const shouldBeNext = targetTaskId !== null && task.id === targetTaskId && !task.completed
    if (Boolean(task.isNextAction) === shouldBeNext) return task
    changedTaskIds.push(task.id)
    return {
      ...task,
      isNextAction: shouldBeNext,
      updatedAt: nowIso,
    }
  })
  return { nextTasks, changedTaskIds }
}

/**
 * Siembra las tareas iniciales de proyectos exactamente UNA vez, sin duplicar registros
 * ni sobrescribir tareas existentes del usuario.
 */
export function seedInitialProjectTasksIfNeeded(existingTasks: TaskItem[]): {
  tasks: TaskItem[]
  addedTasks: TaskItem[]
} {
  try {
    if (window.localStorage.getItem(PROJECT_TASKS_SEEDED_KEY) === '1') {
      return { tasks: existingTasks, addedTasks: [] }
    }
  } catch {
    return { tasks: existingTasks, addedTasks: [] }
  }

  const existingIds = new Set(existingTasks.map((t) => t.id))
  const addedTasks = INITIAL_PROJECT_TASKS_SEED.filter((seed) => !existingIds.has(seed.id)).map(
    (seed) => ({ ...seed }),
  )

  try {
    window.localStorage.setItem(PROJECT_TASKS_SEEDED_KEY, '1')
  } catch {
    // Ignorar errores de cuota
  }

  if (addedTasks.length === 0) {
    return { tasks: existingTasks, addedTasks: [] }
  }

  return {
    tasks: [...existingTasks, ...addedTasks],
    addedTasks,
  }
}

export const projectsRepository = {
  listAll(): ProjectItem[] {
    const existing = readProjectsRaw()
    const alreadySeeded = (() => {
      try {
        return window.localStorage.getItem(PROJECTS_SEEDED_KEY) === '1'
      } catch {
        return false
      }
    })()

    if (existing !== null) {
      if (!alreadySeeded) {
        const existingIds = new Set(existing.map((p) => p.id))
        const missingSeeds = INITIAL_PROJECTS_SEED.filter((p) => !existingIds.has(p.id))
        const merged = missingSeeds.length > 0 ? [...existing, ...missingSeeds] : existing
        writeProjectsRaw(merged)
        try {
          window.localStorage.setItem(PROJECTS_SEEDED_KEY, '1')
        } catch {
          // Ignorar errores de almacenamiento
        }
        return merged
      }
      return existing
    }

    if (!alreadySeeded) {
      const seeded = INITIAL_PROJECTS_SEED.map((p) => ({ ...p }))
      writeProjectsRaw(seeded)
      try {
        window.localStorage.setItem(PROJECTS_SEEDED_KEY, '1')
      } catch {
        // Ignorar errores de almacenamiento
      }
      return seeded
    }

    return []
  },

  listActive(): ProjectItem[] {
    return this.listAll().filter((p) => !p.deletedAt)
  },

  getById(id: string): ProjectItem | null {
    return this.listActive().find((p) => p.id === id) ?? null
  },

  create(input: ProjectInput): ProjectItem {
    const nowIso = new Date().toISOString()
    const all = this.listAll()
    const next: ProjectItem = {
      id: createProjectId(),
      name: input.name.trim(),
      status: input.status,
      goal: input.goal?.trim() || undefined,
      description: input.description?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      color: input.color || PROJECT_COLOR_PALETTE[all.length % PROJECT_COLOR_PALETTE.length],
      parentProjectId: input.parentProjectId ?? null,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }
    writeProjectsRaw([...all, next])
    return next
  },

  update(id: string, patch: Partial<ProjectInput>): ProjectItem | null {
    const nowIso = new Date().toISOString()
    const all = this.listAll()
    let updated: ProjectItem | null = null
    const nextList = all.map((project) => {
      if (project.id !== id) return project
      updated = {
        ...project,
        name: patch.name !== undefined ? patch.name.trim() : project.name,
        status: patch.status !== undefined ? patch.status : project.status,
        goal: patch.goal !== undefined ? patch.goal.trim() || undefined : project.goal,
        description:
          patch.description !== undefined
            ? patch.description.trim() || undefined
            : project.description,
        notes: patch.notes !== undefined ? patch.notes.trim() || undefined : project.notes,
        color: patch.color !== undefined ? patch.color : project.color,
        parentProjectId:
          patch.parentProjectId !== undefined ? patch.parentProjectId : project.parentProjectId,
        updatedAt: nowIso,
      }
      return updated
    })
    if (updated) {
      writeProjectsRaw(nextList)
    }
    return updated
  },

  softDelete(id: string): ProjectItem[] {
    const nowIso = new Date().toISOString()
    const all = this.listAll()
    const nextList = all.map((project) =>
      project.id === id || project.parentProjectId === id
        ? { ...project, deletedAt: nowIso, updatedAt: nowIso }
        : project,
    )
    writeProjectsRaw(nextList)
    return nextList.filter((p) => !p.deletedAt)
  },
}
