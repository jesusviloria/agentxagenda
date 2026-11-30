import type { CalendarCategory } from '../types/agenda'

export const DEFAULT_CALENDAR_ID = 'cal_jesus'

export const INITIAL_CALENDARS: CalendarCategory[] = [
  { id: 'cal_jesus', name: 'JESÚS', color: '#7D987C', visible: true, isDefault: true },
  { id: 'cal_birthdays', name: 'Birthdays', color: '#EC4899', visible: true },
  { id: 'cal_consagrados', name: 'CONSAGRADOS', color: '#8B5CF6', visible: true },
  { id: 'cal_driving', name: 'DRIVING', color: '#64748B', visible: true },
  { id: 'cal_family', name: 'FAMILY', color: '#F59E0B', visible: true },
  { id: 'cal_god_church', name: 'GOD & CHURCH', color: '#38BDF8', visible: true },
  { id: 'cal_health', name: 'HEALTH', color: '#22C55E', visible: true },
  { id: 'cal_ing_sistemas', name: 'ING. SISTEMAS UNICOLO...', color: '#3B82F6', visible: true },
  { id: 'cal_local_presence', name: 'LOCAL PRESENCE SYSTEM', color: '#F97316', visible: true },
  { id: 'cal_organize', name: 'ORGANIZE', color: '#A855F7', visible: true },
  { id: 'cal_portafolio', name: 'PORTAFOLIO JESUS V.', color: '#6366F1', visible: true },
  { id: 'cal_samantha', name: 'SAMANTHA', color: '#F43F5E', visible: true },
  { id: 'cal_sleep', name: 'SLEEP', color: '#4F46E5', visible: true },
  { id: 'cal_tasks', name: 'Tasks', color: '#EAB308', visible: true },
  { id: 'cal_work', name: 'WORK', color: '#D97706', visible: true },
]

export const CALENDAR_COLOR_PALETTE: Array<{ hex: string; label: string }> = [
  { hex: '#7D987C', label: 'Salvia' },
  { hex: '#38BDF8', label: 'Azul cielo' },
  { hex: '#3B82F6', label: 'Azul' },
  { hex: '#6366F1', label: 'Índigo' },
  { hex: '#4F46E5', label: 'Índigo oscuro' },
  { hex: '#8B5CF6', label: 'Violeta' },
  { hex: '#A855F7', label: 'Púrpura' },
  { hex: '#EC4899', label: 'Rosa' },
  { hex: '#F43F5E', label: 'Coral' },
  { hex: '#F97316', label: 'Naranja' },
  { hex: '#F59E0B', label: 'Ámbar' },
  { hex: '#D97706', label: 'Ocre' },
  { hex: '#EAB308', label: 'Dorado' },
  { hex: '#22C55E', label: 'Verde' },
  { hex: '#64748B', label: 'Pizarra' },
]

export const REMINDER_LEAD_OPTIONS: Array<{ value: number | null; label: string }> = [
  { value: null, label: 'Sin recordatorio' },
  { value: 0, label: 'A la hora exacta' },
  { value: 5, label: '5 min antes' },
  { value: 10, label: '10 min antes' },
  { value: 15, label: '15 min antes' },
  { value: 30, label: '30 min antes' },
  { value: 60, label: '1 hora antes' },
]
