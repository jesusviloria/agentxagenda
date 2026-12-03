import type { NoteInput, NoteItem } from '../../types/agenda'

const NOTES_STORAGE_KEY = 'agenda_agentx_notes_v1'
const SCHEMA_VERSION_KEY = 'agenda_agentx_notes_schema_version'
const CURRENT_SCHEMA_VERSION = '1'

export const NOTE_COLOR_PALETTE: Array<{ value: string; label: string }> = [
  { value: 'default', label: 'Neutro' },
  { value: '#7D987C', label: 'Salvia' },
  { value: '#5D7EA8', label: 'Azul' },
  { value: '#9A7B56', label: 'Arena' },
  { value: '#7C6FA6', label: 'Lavanda' },
  { value: '#A56B63', label: 'Terracota' },
]

function createNoteId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `note_${crypto.randomUUID()}`
  }
  return `note_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isValidNote(value: unknown): value is NoteItem {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.content === 'string' &&
    typeof value.color === 'string' &&
    Array.isArray(value.tags) &&
    value.tags.every((t) => typeof t === 'string') &&
    typeof value.isFavorite === 'boolean' &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    (value.deletedAt === undefined ||
      value.deletedAt === null ||
      typeof value.deletedAt === 'string')
  )
}

export function normalizeNoteTags(rawTags: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const tag of rawTags) {
    const clean = tag.trim().replace(/^#+/, '').toLowerCase()
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
  }
  return out
}

export function parseTagsInput(raw: string): string[] {
  return normalizeNoteTags(raw.split(/[,;]+/))
}

export function filterNotes(
  notes: NoteItem[],
  options: { query?: string; onlyFavorites?: boolean; tag?: string | null },
): NoteItem[] {
  const q = (options.query ?? '').trim().toLowerCase()
  const activeTag = options.tag?.trim().toLowerCase() || null

  return notes
    .filter((note) => {
      if (note.deletedAt) return false
      if (options.onlyFavorites && !note.isFavorite) return false
      if (activeTag && !note.tags.includes(activeTag)) return false
      if (!q) return true
      return (
        note.title.toLowerCase().includes(q) ||
        note.content.toLowerCase().includes(q) ||
        note.tags.some((t) => t.toLowerCase().includes(q))
      )
    })
    .sort((a, b) => {
      if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1
      return b.updatedAt.localeCompare(a.updatedAt)
    })
}

function readNotesRaw(): NoteItem[] {
  try {
    const raw = window.localStorage.getItem(NOTES_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    return parsed.filter((item): item is NoteItem => {
      if (!isValidNote(item) || seen.has(item.id)) return false
      seen.add(item.id)
      return true
    })
  } catch {
    return []
  }
}

function writeNotesRaw(notes: NoteItem[]): void {
  try {
    window.localStorage.setItem(SCHEMA_VERSION_KEY, CURRENT_SCHEMA_VERSION)
    window.localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes))
  } catch {
    // Ignorar errores de cuota
  }
}

export const notesRepository = {
  listAll(): NoteItem[] {
    return readNotesRaw()
  },

  listActive(): NoteItem[] {
    return readNotesRaw()
      .filter((n) => !n.deletedAt)
      .sort((a, b) => {
        if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1
        return b.updatedAt.localeCompare(a.updatedAt)
      })
  },

  create(input: NoteInput): NoteItem {
    const nowIso = new Date().toISOString()
    const all = readNotesRaw()
    const created: NoteItem = {
      id: createNoteId(),
      title: input.title.trim() || 'Nota sin título',
      content: input.content,
      color: input.color || 'default',
      tags: normalizeNoteTags(input.tags),
      isFavorite: Boolean(input.isFavorite),
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    }
    writeNotesRaw([created, ...all])
    return created
  },

  update(id: string, patch: Partial<NoteInput>): NoteItem | null {
    const nowIso = new Date().toISOString()
    const all = readNotesRaw()
    let updated: NoteItem | null = null
    const next = all.map((note) => {
      if (note.id !== id) return note
      updated = {
        ...note,
        title: patch.title !== undefined ? patch.title.trim() || 'Nota sin título' : note.title,
        content: patch.content !== undefined ? patch.content : note.content,
        color: patch.color !== undefined ? patch.color : note.color,
        tags: patch.tags !== undefined ? normalizeNoteTags(patch.tags) : note.tags,
        isFavorite: patch.isFavorite !== undefined ? patch.isFavorite : note.isFavorite,
        updatedAt: nowIso,
      }
      return updated
    })
    if (updated) {
      writeNotesRaw(next)
    }
    return updated
  },

  softDelete(id: string): NoteItem[] {
    const nowIso = new Date().toISOString()
    const all = readNotesRaw()
    const next = all.map((note) =>
      note.id === id ? { ...note, deletedAt: nowIso, updatedAt: nowIso } : note,
    )
    writeNotesRaw(next)
    return next.filter((n) => !n.deletedAt)
  },
}
