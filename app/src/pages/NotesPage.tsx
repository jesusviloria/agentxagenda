import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { PAGE_META } from '../data/mockData'
import {
  filterNotes,
  NOTE_COLOR_PALETTE,
  parseTagsInput,
} from '../services/repositories/notesRepository'
import type { NoteInput, NoteItem } from '../types/agenda'
import { formatTimestampEs } from '../utils/dateTime'

interface NotesPageProps {
  notes: NoteItem[]
  searchQuery: string
  onAddNote: (input: NoteInput) => NoteItem
  onUpdateNote: (id: string, patch: Partial<NoteInput>) => NoteItem | null
  onDeleteNote: (id: string) => void
}

interface NoteEditorPanelProps {
  note: NoteItem
  onSavePatch: (id: string, patch: Partial<NoteInput>) => void
  onDelete: (id: string) => void
  onBackToList: () => void
}

function NoteEditorPanel({
  note,
  onSavePatch,
  onDelete,
  onBackToList,
}: NoteEditorPanelProps) {
  const [title, setTitle] = useState(note.title === 'Nota sin título' ? '' : note.title)
  const [content, setContent] = useState(note.content)
  const [color, setColor] = useState(note.color)
  const [tagsRaw, setTagsRaw] = useState(note.tags.join(', '))
  const [isFavorite, setIsFavorite] = useState(note.isFavorite)
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const dirtyRef = useRef(false)
  const latestPayloadRef = useRef<NoteInput>({
    title: note.title,
    content: note.content,
    color: note.color,
    tags: note.tags,
    isFavorite: note.isFavorite,
  })
  const timerRef = useRef<number | null>(null)
  const noteIdRef = useRef(note.id)

  const flushSave = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (!dirtyRef.current) return
    dirtyRef.current = false
    onSavePatch(noteIdRef.current, latestPayloadRef.current)
    setSaveStatus('saved')
  }, [onSavePatch])

  const scheduleSave = (next: NoteInput) => {
    latestPayloadRef.current = next
    dirtyRef.current = true
    setSaveStatus('saving')
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
    }
    timerRef.current = window.setTimeout(() => {
      flushSave()
    }, 320)
  }

  // Garantizar guardado inmediato al cambiar de nota o salir de la sección
  useEffect(() => {
    const targetId = note.id
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
      if (dirtyRef.current) {
        dirtyRef.current = false
        onSavePatch(targetId, latestPayloadRef.current)
      }
    }
  }, [note.id, onSavePatch])

  const parsedTags = useMemo(() => parseTagsInput(tagsRaw), [tagsRaw])
  const accentStyle =
    color !== 'default' ? { borderTop: `3px solid ${color}` } : undefined

  return (
    <div className="card note-editor-card" style={accentStyle}>
      <div className="note-editor-topbar">
        <button
          type="button"
          className="secondary note-mobile-back"
          onClick={() => {
            flushSave()
            onBackToList()
          }}
        >
          ← Notas
        </button>

        <span className="note-save-status" role="status" aria-live="polite">
          {saveStatus === 'saving' ? 'Guardando…' : 'Guardado'}
        </span>

        <div className="row-actions">
          <button
            type="button"
            className={`iconbtn note-fav-btn${isFavorite ? ' is-fav' : ''}`}
            aria-pressed={isFavorite}
            aria-label={isFavorite ? 'Quitar de favoritas' : 'Marcar como favorita'}
            title={isFavorite ? 'Quitar de favoritas' : 'Marcar como favorita'}
            onClick={() => {
              const nextFav = !isFavorite
              setIsFavorite(nextFav)
              const payload: NoteInput = {
                title,
                content,
                color,
                tags: parsedTags,
                isFavorite: nextFav,
              }
              latestPayloadRef.current = payload
              dirtyRef.current = false
              onSavePatch(note.id, payload)
              setSaveStatus('saved')
            }}
          >
            {isFavorite ? '★' : '☆'}
          </button>

          <button
            type="button"
            className="secondary"
            onClick={() => {
              dirtyRef.current = true
              latestPayloadRef.current = {
                title,
                content,
                color,
                tags: parsedTags,
                isFavorite,
              }
              flushSave()
            }}
          >
            Guardar
          </button>

          <button
            type="button"
            className="ghost-btn ghost-btn--danger"
            onClick={() => setConfirmDelete((v) => !v)}
          >
            Eliminar
          </button>
        </div>
      </div>

      {confirmDelete && (
        <div className="cal-delete-confirm" role="alert" style={{ marginBottom: 14 }}>
          <p>¿Eliminar esta nota definitivamente?</p>
          <div className="cal-manager-form-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setConfirmDelete(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="danger-btn"
              onClick={() => {
                dirtyRef.current = false
                onDelete(note.id)
              }}
            >
              Sí, eliminar
            </button>
          </div>
        </div>
      )}

      <div className="field">
        <label htmlFor="note-editor-title">Título</label>
        <input
          id="note-editor-title"
          type="text"
          className="task-title-input"
          value={title}
          placeholder="Título de la nota…"
          onChange={(e) => {
            const val = e.target.value
            setTitle(val)
            scheduleSave({ title: val, content, color, tags: parsedTags, isFavorite })
          }}
        />
      </div>

      <div className="field">
        <label htmlFor="note-editor-content">Contenido</label>
        <textarea
          id="note-editor-content"
          rows={10}
          className="note-content-textarea"
          value={content}
          placeholder="Escribe tus ideas, apuntes, acuerdos o listas…"
          onChange={(e) => {
            const val = e.target.value
            setContent(val)
            scheduleSave({ title, content: val, color, tags: parsedTags, isFavorite })
          }}
        />
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="note-editor-tags">Etiquetas (separadas por coma)</label>
          <input
            id="note-editor-tags"
            type="text"
            value={tagsRaw}
            placeholder="Ej. ideas, agenda, clientes"
            onChange={(e) => {
              const val = e.target.value
              setTagsRaw(val)
              scheduleSave({
                title,
                content,
                color,
                tags: parseTagsInput(val),
                isFavorite,
              })
            }}
          />
          {parsedTags.length > 0 && (
            <div className="pill-row">
              {parsedTags.map((tag) => (
                <span key={tag} className="tag">
                  #{tag}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="field">
          <label>Color</label>
          <div className="color-swatches" style={{ paddingTop: 6 }}>
            {NOTE_COLOR_PALETTE.map((swatch) => {
              const bg = swatch.value === 'default' ? 'var(--soft)' : swatch.value
              return (
                <button
                  key={swatch.value}
                  type="button"
                  className={`color-swatch${color === swatch.value ? ' active' : ''}`}
                  style={{ background: bg }}
                  title={swatch.label}
                  aria-label={`Color ${swatch.label}`}
                  onClick={() => {
                    setColor(swatch.value)
                    const payload: NoteInput = {
                      title,
                      content,
                      color: swatch.value,
                      tags: parsedTags,
                      isFavorite,
                    }
                    latestPayloadRef.current = payload
                    dirtyRef.current = false
                    onSavePatch(note.id, payload)
                    setSaveStatus('saved')
                  }}
                />
              )
            })}
          </div>
        </div>
      </div>

      <div className="note-editor-meta">
        <span>Creada: {formatTimestampEs(note.createdAt)}</span>
        <span>Última edición: {formatTimestampEs(note.updatedAt)}</span>
      </div>
    </div>
  )
}

export function NotesPage({
  notes,
  searchQuery,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
}: NotesPageProps) {
  const meta = PAGE_META.notes
  const [localQuery, setLocalQuery] = useState('')
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const showFeedback = (msg: string) => {
    setFeedback(msg)
    window.setTimeout(() => {
      setFeedback((curr) => (curr === msg ? null : curr))
    }, 2600)
  }

  const combinedQuery = localQuery.trim() || searchQuery.trim()

  const allTags = useMemo(() => {
    const set = new Set<string>()
    for (const note of notes) {
      for (const tag of note.tags) set.add(tag)
    }
    return Array.from(set).sort()
  }, [notes])

  const visibleNotes = useMemo(
    () =>
      filterNotes(notes, {
        query: combinedQuery,
        onlyFavorites,
        tag: activeTag,
      }),
    [notes, combinedQuery, onlyFavorites, activeTag],
  )

  const selectedNote = useMemo(
    () => (selectedNoteId ? (notes.find((n) => n.id === selectedNoteId) ?? null) : null),
    [selectedNoteId, notes],
  )

  const handleCreateNote = () => {
    const created = onAddNote({
      title: '',
      content: '',
      color: 'default',
      tags: activeTag ? [activeTag] : [],
      isFavorite: onlyFavorites,
    })
    setSelectedNoteId(created.id)
    showFeedback('Nueva nota creada.')
  }

  return (
    <section className="mod-screen" aria-label="Notas">
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        actionLabel={meta.actionLabel}
        onAction={handleCreateNote}
      />

      {feedback && (
        <div className="notice-bar" role="status">
          <span>{feedback}</span>
        </div>
      )}

      <div className={`notes-layout${selectedNote ? ' has-selection' : ''}`}>
        <div className="notes-sidebar-col">
          <div className="notes-toolbar">
            <input
              type="search"
              className="notes-search-input"
              value={localQuery}
              onChange={(e) => setLocalQuery(e.target.value)}
              placeholder="Buscar por título, contenido o etiqueta…"
              aria-label="Buscar notas"
            />

            <div className="notes-filter-row">
              <button
                type="button"
                className={`pill-btn${!onlyFavorites && !activeTag ? ' active' : ''}`}
                onClick={() => {
                  setOnlyFavorites(false)
                  setActiveTag(null)
                }}
              >
                Todas ({notes.length})
              </button>
              <button
                type="button"
                className={`pill-btn${onlyFavorites ? ' active' : ''}`}
                onClick={() => setOnlyFavorites((v) => !v)}
              >
                ★ Favoritas ({notes.filter((n) => n.isFavorite).length})
              </button>
              {allTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`pill-btn${activeTag === tag ? ' active' : ''}`}
                  onClick={() => setActiveTag((curr) => (curr === tag ? null : tag))}
                >
                  #{tag}
                </button>
              ))}
            </div>
          </div>

          {visibleNotes.length > 0 ? (
            <div className="notes-list">
              {visibleNotes.map((note) => {
                const isSelected = selectedNote?.id === note.id
                const borderStyle =
                  note.color !== 'default' ? { borderLeft: `4px solid ${note.color}` } : undefined
                return (
                  <button
                    key={note.id}
                    type="button"
                    className={`note-list-item${isSelected ? ' active' : ''}`}
                    style={borderStyle}
                    onClick={() => setSelectedNoteId(note.id)}
                  >
                    <div className="note-list-item-head">
                      <strong className="note-list-title">{note.title}</strong>
                      {note.isFavorite && (
                        <span className="note-star-indicator" aria-label="Favorita">
                          ★
                        </span>
                      )}
                    </div>
                    <p className="note-list-excerpt">
                      {note.content.trim() || 'Nota vacía — toca para escribir…'}
                    </p>
                    <div className="note-list-foot">
                      <span>{formatTimestampEs(note.updatedAt)}</span>
                      {note.tags.length > 0 && (
                        <span className="note-list-tags">
                          {note.tags.slice(0, 3).map((t) => `#${t}`).join(' ')}
                        </span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          ) : (
            <Card>
              <div className="empty">
                <strong>
                  {combinedQuery || onlyFavorites || activeTag
                    ? 'Sin notas que coincidan'
                    : 'Aún no tienes notas'}
                </strong>
                {combinedQuery || onlyFavorites || activeTag
                  ? 'Prueba limpiando la búsqueda o el filtro activo.'
                  : 'Crea tu primera nota para guardar ideas, acuerdos o apuntes sin conexión.'}
                {!combinedQuery && !onlyFavorites && !activeTag && (
                  <div style={{ marginTop: 14 }}>
                    <button type="button" className="primary" onClick={handleCreateNote}>
                      ＋ Crear primera nota
                    </button>
                  </div>
                )}
              </div>
            </Card>
          )}
        </div>

        <div className="notes-editor-col">
          {selectedNote ? (
            <NoteEditorPanel
              key={selectedNote.id}
              note={selectedNote}
              onSavePatch={onUpdateNote}
              onDelete={(id) => {
                onDeleteNote(id)
                setSelectedNoteId(null)
                showFeedback('Nota eliminada.')
              }}
              onBackToList={() => setSelectedNoteId(null)}
            />
          ) : (
            <Card>
              <div className="empty" style={{ padding: '54px 20px' }}>
                <strong>Selecciona o crea una nota</strong>
                Todas tus notas se guardan automáticamente en tu dispositivo.
              </div>
            </Card>
          )}
        </div>
      </div>
    </section>
  )
}
