import type {
  FeaturedProject,
  HabitItem,
  NavItem,
  PageId,
  PageMeta,
} from '../types/agenda'

export const DRAWER_NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'HOME', icon: 'home' },
  { id: 'today', label: 'HOY', icon: 'today' },
  { id: 'inbox', label: 'INBOX', icon: 'inbox' },
  { id: 'calendar', label: 'CALENDAR', icon: 'calendar' },
  { id: 'tasks', label: 'TAREAS', icon: 'tasks' },
  { id: 'habits', label: 'HÁBITOS', icon: 'habits' },
  { id: 'notes', label: 'NOTAS', icon: 'notes' },
  { id: 'finance', label: 'FINANZAS', icon: 'finance' },
  { id: 'projects', label: 'PROYECTOS', icon: 'projects' },
  { id: 'agent', label: 'AGENTX', icon: 'agent' },
  { id: 'settings', label: 'AJUSTES', icon: 'settings' },
]

export const PRIMARY_NAV_ITEMS: NavItem[] = [
  { id: 'inbox', label: 'Inbox', icon: '↳' },
  { id: 'tasks', label: 'Tareas', icon: '☑' },
  { id: 'calendar', label: 'Calendario', icon: '▦' },
  { id: 'habits', label: 'Hábitos', icon: '◌' },
  { id: 'notes', label: 'Notas', icon: '▤' },
]

export const MORE_NAV_ITEMS: NavItem[] = [
  { id: 'today', label: 'Hoy', icon: '◷' },
  { id: 'projects', label: 'Proyectos', icon: '▧' },
  { id: 'finance', label: 'Finanzas', icon: '↗' },
  { id: 'agent', label: 'AGENTX', icon: '✳' },
  { id: 'settings', label: 'Ajustes', icon: '⚙' },
]

export const MAIN_NAV_ITEMS: NavItem[] = [
  { id: 'today', label: 'Hoy', icon: '◷' },
  { id: 'inbox', label: 'Inbox', icon: '↳' },
  { id: 'tasks', label: 'Tareas', icon: '☑' },
  { id: 'calendar', label: 'Calendario', icon: '▦' },
  { id: 'projects', label: 'Proyectos', icon: '▧' },
  { id: 'notes', label: 'Notas', icon: '▤' },
  { id: 'habits', label: 'Hábitos', icon: '◌' },
  { id: 'finance', label: 'Finanzas', icon: '↗' },
  { id: 'agent', label: 'AGENTX', icon: '✳' },
]

export const SETTINGS_NAV_ITEM: NavItem = {
  id: 'settings',
  label: 'Ajustes',
  icon: '⚙',
}

export const PAGE_META: Record<PageId, PageMeta> = {
  home: {
    title: 'Home',
    subtitle: 'Tu espacio, más simple.',
    actionLabel: '＋ Capturar',
  },
  today: {
    title: 'Hoy',
    subtitle: 'Un paso a la vez',
    actionLabel: '＋ Capturar',
  },
  inbox: {
    title: 'Inbox',
    subtitle: 'Todo empieza aquí. Captura ahora, organiza después.',
    actionLabel: '＋ Capturar',
  },
  tasks: {
    title: 'Tareas',
    subtitle: 'Lo que tienes por hacer, sin ruido.',
    actionLabel: '＋ Nueva tarea',
  },
  calendar: {
    title: 'Calendario',
    subtitle: 'Tu tiempo, organizado con claridad.',
    actionLabel: '＋ Nuevo evento',
  },
  projects: {
    title: 'Proyectos',
    subtitle: 'Tus objetivos, divididos en pasos concretos.',
    actionLabel: '＋ Nuevo proyecto',
  },
  notes: {
    title: 'Notas',
    subtitle: 'Ideas y pensamientos, siempre a mano.',
    actionLabel: '＋ Nueva nota',
  },
  habits: {
    title: 'Hábitos',
    subtitle: 'Pequeñas acciones, grandes cambios.',
    actionLabel: '＋ Nuevo hábito',
  },
  finance: {
    title: 'Finanzas',
    subtitle: 'Una mirada clara a tu dinero.',
    actionLabel: '＋ Movimiento',
  },
  agent: {
    title: 'AGENTX',
    subtitle: 'Tu asistente personal. Tú decides, él te ayuda.',
    actionLabel: '＋ Nuevo',
  },
  settings: {
    title: 'Ajustes',
    subtitle: 'Tu espacio, a tu manera.',
    actionLabel: '＋ Nuevo',
  },
}

/**
 * Datos de prueba conservados únicamente para los bloques aún fuera de fase
 * (Proyectos y Hábitos en la pantalla Hoy).
 */
export const MOCK_FEATURED_PROJECT: FeaturedProject = {
  id: 1,
  name: 'Agenda AGENTX',
  subtitle: 'Diseño de producto',
  progress: 18,
}

export const MOCK_TODAY_HABITS: HabitItem[] = [
  { id: 1, title: 'Mañana con Dios', done: false },
  { id: 2, title: 'Tomar suficiente agua', done: false },
  { id: 3, title: 'Mover el cuerpo', done: false },
]
