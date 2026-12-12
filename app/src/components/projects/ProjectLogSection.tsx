import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { Card } from '../ui/Card'
import { Modal } from '../ui/Modal'
import {
  copyMarkdownToClipboard,
  downloadMarkdownDocument,
  generateProjectAIDocument,
} from '../../services/projectLogExporter'
import {
  MAX_IMAGES_PER_ENTRY,
  projectEvidenceStore,
} from '../../services/repositories/projectEvidenceStore'
import {
  filterProjectLogEntries,
  PROJECT_LOG_CATEGORIES,
  PROJECT_LOG_CATEGORY_HINTS,
  PROJECT_LOG_CATEGORY_LABELS,
  PROJECT_LOG_PRIORITIES,
  PROJECT_LOG_PRIORITY_LABELS,
  PROJECT_LOG_STATUS_LABELS,
  PROJECT_LOG_STATUSES,
  type ProjectLogRecentWindow,
} from '../../services/repositories/projectLogRepository'
import type {
  ProjectDevSessionFormat,
  ProjectDevSessionRecord,
  ProjectDevSessionScope,
  ProjectEvidenceBackupBlob,
  ProjectHistoryEvent,
  ProjectItem,
  ProjectLogAttachmentMeta,
  ProjectLogCategory,
  ProjectLogEntry,
  ProjectLogInput,
  ProjectLogPriority,
  ProjectLogStatus,
  TaskDisplayItem,
  TaskItem,
} from '../../types/agenda'
import { formatTimestampEs } from '../../utils/dateTime'

interface ProjectLogSectionProps {
  project: ProjectItem
  entries: ProjectLogEntry[]
  tasks: TaskItem[]
  sessions: ProjectDevSessionRecord[]
  history: ProjectHistoryEvent[]
  openNextSessionToken?: number
  onAddEntry: (input: ProjectLogInput) => ProjectLogEntry
  onUpdateEntry: (id: string, patch: Partial<Omit<ProjectLogInput, 'projectId'>>) => ProjectLogEntry | null
  onDeleteEntry: (id: string) => void
  onAddAttachment: (entryId: string, attachment: ProjectLogAttachmentMeta) => ProjectLogEntry | null
  onRemoveAttachment: (entryId: string, attachmentId: string) => ProjectLogEntry | null
  onConvertEntryToTask: (entry: ProjectLogEntry) => TaskItem
  onOpenTaskDetail: (task: TaskDisplayItem) => void
  onRecordDevSession: (params: {
    projectId: string
    title: string
    format: ProjectDevSessionFormat
    scope: ProjectDevSessionScope
    objective?: string
    includedEntryIds: string[]
    markAsReviewed?: boolean
  }) => ProjectDevSessionRecord
  onNotify: (msg: string) => void
}

const RECENT_OPTIONS: Array<{ value: ProjectLogRecentWindow; label: string }> = [
  { value: '24h', label: 'Últimas 24 horas' },
  { value: '7d', label: 'Últimos 7 días' },
  { value: '30d', label: 'Últimos 30 días' },
  { value: 'since_last_session', label: 'Desde la última sesión' },
]

interface EntryDetailFormProps {
  entry: ProjectLogEntry
  evidenceMap: Record<string, ProjectEvidenceBackupBlob>
  onClose: () => void
  onSave: (patch: Partial<Omit<ProjectLogInput, 'projectId'>>) => void
  onUploadImage: (file: File, caption: string) => Promise<void>
  onDeleteImage: (attachmentId: string) => Promise<void>
}

function EntryDetailForm({
  entry,
  evidenceMap,
  onClose,
  onSave,
  onUploadImage,
  onDeleteImage,
}: EntryDetailFormProps) {
  const [title, setTitle] = useState(entry.title)
  const [description, setDescription] = useState(entry.description)
  const [category, setCategory] = useState<ProjectLogCategory>(entry.category)
  const [status, setStatus] = useState<ProjectLogStatus>(entry.status)
  const [priority, setPriority] = useState<ProjectLogPriority>(entry.priority)
  const [affectedSection, setAffectedSection] = useState(entry.affectedSection ?? '')
  const [tagsText, setTagsText] = useState(entry.tags.join(', '))
  const [notes, setNotes] = useState(entry.notes ?? '')
  const [captionInput, setCaptionInput] = useState('')
  const [imgBusy, setImgBusy] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement | null>(null)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setError('El título es obligatorio.')
      return
    }
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
    try {
      onSave({
        title: cleanTitle,
        description: description.trim(),
        category,
        status,
        priority,
        affectedSection: affectedSection.trim() || undefined,
        tags,
        notes: notes.trim() || undefined,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los cambios.')
    }
  }

  const handleFilePick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError('')
    setImgBusy(true)
    try {
      await onUploadImage(file, captionInput.trim())
      setCaptionInput('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo adjuntar la imagen.')
    } finally {
      setImgBusy(false)
    }
  }

  return (
    <form className="modal-form" onSubmit={handleSubmit}>
      <div className="modal-form-body">
        {error && <p className="form-error">{error}</p>}

        <div className="field">
          <label htmlFor="plog-edit-title">Título</label>
          <input
            id="plog-edit-title"
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value)
              if (error) setError('')
            }}
            required
          />
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="plog-edit-cat">Categoría</label>
            <select
              id="plog-edit-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as ProjectLogCategory)}
            >
              {PROJECT_LOG_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {PROJECT_LOG_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="plog-edit-status">Estado</label>
            <select
              id="plog-edit-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as ProjectLogStatus)}
            >
              {PROJECT_LOG_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {PROJECT_LOG_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="plog-edit-prio">Prioridad</label>
            <select
              id="plog-edit-prio"
              value={priority}
              onChange={(e) => setPriority(e.target.value as ProjectLogPriority)}
            >
              {PROJECT_LOG_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PROJECT_LOG_PRIORITY_LABELS[p]}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="plog-edit-section">Módulo o sección afectada</label>
            <input
              id="plog-edit-section"
              type="text"
              value={affectedSection}
              onChange={(e) => setAffectedSection(e.target.value)}
              placeholder="Ej. CalendarPage, Menú lateral, Finanzas"
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="plog-edit-desc">Descripción</label>
          <textarea
            id="plog-edit-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe el comportamiento, contexto, idea o criterio esperado…"
          />
        </div>

        <div className="field">
          <label htmlFor="plog-edit-tags">Etiquetas (separadas por coma)</label>
          <input
            id="plog-edit-tags"
            type="text"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="mobile, ux, sync, pwa"
          />
        </div>

        <div className="field">
          <label htmlFor="plog-edit-notes">Notas adicionales</label>
          <textarea
            id="plog-edit-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Enlaces, hipótesis o referencias…"
          />
        </div>

        {/* Evidencias / imágenes en IndexedDB dedicada */}
        <div className="field">
          <label>
            Evidencias e imágenes ({entry.attachments.length}/{MAX_IMAGES_PER_ENTRY})
          </label>
          <span className="task-meta" style={{ display: 'block', marginBottom: 8 }}>
            Se comprimen automáticamente y se guardan en IndexedDB (nunca en localStorage). Se
            incluyen en respaldos JSON.
          </span>

          <div className="plog-evidence-upload-row">
            <input
              type="text"
              value={captionInput}
              onChange={(e) => setCaptionInput(e.target.value)}
              placeholder="Pie de foto opcional…"
              disabled={imgBusy || entry.attachments.length >= MAX_IMAGES_PER_ENTRY}
            />
            <button
              type="button"
              className="secondary"
              disabled={imgBusy || entry.attachments.length >= MAX_IMAGES_PER_ENTRY}
              onClick={() => fileRef.current?.click()}
            >
              {imgBusy ? 'Procesando…' : '＋ Adjuntar imagen'}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="sr-only-input"
              aria-label="Seleccionar imagen de evidencia"
              onChange={(e) => void handleFilePick(e)}
            />
          </div>

          {entry.attachments.length > 0 && (
            <div className="plog-evidence-grid">
              {entry.attachments.map((att) => {
                const blob = evidenceMap[att.id]
                return (
                  <div key={att.id} className="plog-evidence-card">
                    {blob ? (
                      <img src={blob.dataUrl} alt={att.caption || att.fileName} />
                    ) : (
                      <div className="plog-evidence-missing">Sin vista previa</div>
                    )}
                    <div className="plog-evidence-meta">
                      <span title={att.fileName}>{att.caption || att.fileName}</span>
                      <button
                        type="button"
                        className="ghost-btn danger"
                        onClick={() => void onDeleteImage(att.id)}
                      >
                        Quitar
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <div className="modal-actions modal-actions--sticky">
        <button type="button" className="secondary" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="primary">
          Guardar cambios
        </button>
      </div>
    </form>
  )
}

export function ProjectLogSection({
  project,
  entries,
  tasks,
  sessions,
  history,
  openNextSessionToken = 0,
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
  onAddAttachment,
  onRemoveAttachment,
  onConvertEntryToTask,
  onOpenTaskDetail,
  onRecordDevSession,
  onNotify,
}: ProjectLogSectionProps) {
  // Captura rápida (< 5 segundos)
  const [quickTitle, setQuickTitle] = useState('')
  const [quickCategory, setQuickCategory] = useState<ProjectLogCategory>('idea')
  const [quickPriority, setQuickPriority] = useState<ProjectLogPriority>('media')
  const [quickError, setQuickError] = useState('')

  // Filtros y búsqueda
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<ProjectLogCategory | 'all'>('all')
  const [statusFilter, setStatusFilter] = useState<ProjectLogStatus | 'all'>('all')
  const [priorityFilter, setPriorityFilter] = useState<ProjectLogPriority | 'all'>('all')
  const [showArchived, setShowArchived] = useState(false)

  // Modal de edición / evidencias
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null)
  const [previewImage, setPreviewImage] = useState<{ src: string; title: string } | null>(null)
  const [evidenceMap, setEvidenceMap] = useState<Record<string, ProjectEvidenceBackupBlob>>({})

  // Centro de generación de instrucciones para IA ("Preparar sesión de desarrollo")
  const [sessionModalOpen, setSessionModalOpen] = useState(false)
  const [handledOpenToken, setHandledOpenToken] = useState(openNextSessionToken)
  const [docScope, setDocScope] = useState<ProjectDevSessionScope>('next_session')
  const [docFormat, setDocFormat] = useState<ProjectDevSessionFormat>('chatgpt')
  const [docCategory, setDocCategory] = useState<ProjectLogCategory>('error')
  const [docRecentWindow, setDocRecentWindow] = useState<ProjectLogRecentWindow>('7d')
  const [sessionObjective, setSessionObjective] = useState('')
  const [markReviewedOnSave, setMarkReviewedOnSave] = useState(true)

  if (openNextSessionToken !== handledOpenToken) {
    setHandledOpenToken(openNextSessionToken)
    if (openNextSessionToken > 0) {
      setDocScope('next_session')
      setDocFormat('chatgpt')
      setSessionModalOpen(true)
    }
  }

  const projectEntries = useMemo(
    () => entries.filter((e) => !e.deletedAt && e.projectId === project.id),
    [entries, project.id],
  )

  const tasksById = useMemo(() => {
    const map = new Map<string, TaskItem>()
    for (const t of tasks) {
      if (!t.deletedAt) map.set(t.id, t)
    }
    return map
  }, [tasks])

  const allAttachmentIdsKey = useMemo(
    () =>
      projectEntries
        .flatMap((e) => e.attachments.map((a) => a.id))
        .sort()
        .join('|'),
    [projectEntries],
  )

  useEffect(() => {
    const ids = allAttachmentIdsKey ? allAttachmentIdsKey.split('|') : []
    let cancelled = false
    const loader =
      ids.length === 0
        ? Promise.resolve<Record<string, ProjectEvidenceBackupBlob>>({})
        : projectEvidenceStore.getImagesByIds(ids)
    void loader.then((loaded) => {
      if (!cancelled) setEvidenceMap(loaded)
    })
    return () => {
      cancelled = true
    }
  }, [allAttachmentIdsKey])

  const filteredEntries = useMemo(
    () =>
      filterProjectLogEntries(projectEntries, {
        projectId: project.id,
        category: categoryFilter,
        status: statusFilter,
        priority: priorityFilter,
        search,
        includeArchived: showArchived,
      }),
    [projectEntries, project.id, categoryFilter, statusFilter, priorityFilter, search, showArchived],
  )

  const editingEntry = useMemo(
    () => (editingEntryId ? (projectEntries.find((e) => e.id === editingEntryId) ?? null) : null),
    [editingEntryId, projectEntries],
  )

  const generatedDoc = useMemo(
    () =>
      generateProjectAIDocument({
        project,
        entries: projectEntries,
        tasks,
        sessions,
        history,
        scope: docScope,
        format: docFormat,
        categoryFilter: docCategory,
        recentWindow: docRecentWindow,
        sessionObjective,
      }),
    [
      project,
      projectEntries,
      tasks,
      sessions,
      history,
      docScope,
      docFormat,
      docCategory,
      docRecentWindow,
      sessionObjective,
    ],
  )

  const handleQuickAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const clean = quickTitle.trim()
    if (!clean) {
      setQuickError('Escribe el título de la idea, error o mejora.')
      return
    }
    try {
      const created = onAddEntry({
        projectId: project.id,
        title: clean,
        category: quickCategory,
        priority: quickPriority,
      })
      setQuickTitle('')
      setQuickError('')
      onNotify(`${PROJECT_LOG_CATEGORY_LABELS[created.category]} guardado en Bitácora.`)
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : 'No se pudo guardar el registro.')
    }
  }

  const openGenerator = (
    scope: ProjectDevSessionScope,
    format: ProjectDevSessionFormat = 'chatgpt',
  ) => {
    setDocScope(scope)
    setDocFormat(format)
    setSessionModalOpen(true)
  }

  const handleCopyDoc = async () => {
    const ok = await copyMarkdownToClipboard(generatedDoc.markdown)
    onNotify(
      ok
        ? `Documento copiado al portapapeles (${generatedDoc.includedCount} registros · ${docFormat === 'chatgpt' ? 'ChatGPT' : 'Antigravity'}).`
        : 'No se pudo acceder al portapapeles. Puedes descargarlo como .md.',
    )
  }

  const handleDownloadDoc = () => {
    downloadMarkdownDocument(generatedDoc.fileName, generatedDoc.markdown)
    onNotify(`Descargado: ${generatedDoc.fileName}`)
  }

  const handleSaveSession = async () => {
    try {
      const saved = onRecordDevSession({
        projectId: project.id,
        title: generatedDoc.title,
        format: docFormat,
        scope: docScope,
        objective: sessionObjective.trim() || undefined,
        includedEntryIds: generatedDoc.includedEntryIds,
        markAsReviewed: markReviewedOnSave,
      })
      await copyMarkdownToClipboard(generatedDoc.markdown)
      setSessionModalOpen(false)
      onNotify(
        `Sesión registrada y copiada (${saved.includedEntryIds.length} registros${
          markReviewedOnSave ? ' marcados como revisados sin cambiar su estado' : ''
        }).`,
      )
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo guardar la sesión.')
    }
  }

  const handleUploadImage = async (entry: ProjectLogEntry, file: File, caption: string) => {
    const { meta, record } = await projectEvidenceStore.attachImageFileWithRollback({
      file,
      entryId: entry.id,
      projectId: project.id,
      caption,
      existingCountForEntry: entry.attachments.length,
      onAttach: (attachmentMeta) => onAddAttachment(entry.id, attachmentMeta),
    })
    setEvidenceMap((prev) => ({ ...prev, [record.id]: record }))
    onNotify(`Evidencia "${meta.fileName}" adjuntada.`)
  }

  const handleDeleteImage = async (entry: ProjectLogEntry, attachmentId: string) => {
    onRemoveAttachment(entry.id, attachmentId)
    await projectEvidenceStore.deleteImage(attachmentId)
    setEvidenceMap((prev) => {
      const copy = { ...prev }
      delete copy[attachmentId]
      return copy
    })
    onNotify('Evidencia eliminada.')
  }

  return (
    <div className="stack">
      {/* 1. Captura rápida */}
      <Card title="Captura rápida en Bitácora" badge={`${projectEntries.length} reg.`}>
        <form className="plog-quick-form" onSubmit={handleQuickAdd}>
          <div className="plog-cat-pills" role="radiogroup" aria-label="Categoría del registro">
            {PROJECT_LOG_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`plog-cat-pill plog-cat--${cat}${quickCategory === cat ? ' active' : ''}`}
                aria-pressed={quickCategory === cat}
                onClick={() => setQuickCategory(cat)}
              >
                {PROJECT_LOG_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>
          <span className="task-meta">{PROJECT_LOG_CATEGORY_HINTS[quickCategory]}</span>

          <div className="plog-quick-input-row">
            <input
              type="text"
              value={quickTitle}
              onChange={(e) => {
                setQuickTitle(e.target.value)
                if (quickError) setQuickError('')
              }}
              placeholder={`Registrar ${PROJECT_LOG_CATEGORY_LABELS[quickCategory].toLowerCase()} en segundos…`}
              aria-label="Título rápido del registro"
            />
            <select
              aria-label="Prioridad del registro"
              value={quickPriority}
              onChange={(e) => setQuickPriority(e.target.value as ProjectLogPriority)}
            >
              {PROJECT_LOG_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PROJECT_LOG_PRIORITY_LABELS[p]}
                </option>
              ))}
            </select>
            <button type="submit" className="primary">
              Guardar
            </button>
          </div>
          {quickError && <p className="form-error">{quickError}</p>}
        </form>
      </Card>

      {/* 2. Centro de generación de instrucciones para IA */}
      <Card title="Preparar sesión de desarrollo" badge="ChatGPT · Antigravity">
        <div className="plog-ai-hero">
          <div className="plog-ai-hero-text">
            <strong>Memoria lista para IA sin copiar notas dispersas</strong>
            <p className="task-meta" style={{ margin: '4px 0 0' }}>
              Genera documentos técnicos fieles a tus registros, diferenciando decisiones
              aprobadas, errores, implementaciones e ideas aún sin aprobar.
            </p>
          </div>
          <button
            type="button"
            className="primary"
            onClick={() => openGenerator('next_session', 'chatgpt')}
          >
            Preparar próxima sesión
          </button>
        </div>

        <div className="plog-ai-actions-row">
          <button
            type="button"
            className="secondary tiny"
            onClick={() => openGenerator('full_project', 'chatgpt')}
          >
            Copiar todo el proyecto
          </button>
          <button
            type="button"
            className="secondary tiny"
            onClick={() => openGenerator('category', 'chatgpt')}
          >
            Copiar por categoría
          </button>
          <button
            type="button"
            className="secondary tiny"
            onClick={() => openGenerator('recent', 'chatgpt')}
          >
            Copiar novedades recientes
          </button>
          <button
            type="button"
            className="secondary tiny"
            onClick={() => openGenerator('next_session', 'antigravity')}
          >
            Borrador Antigravity
          </button>
        </div>
      </Card>

      {/* 3. Filtros, búsqueda y listado de registros */}
      <Card
        title="Registros de la Bitácora"
        badge={`${filteredEntries.length} mostrados`}
        headerAction={
          <label className="plog-archive-toggle">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            <span>Ver archivados</span>
          </label>
        }
      >
        <div className="plog-filters">
          <input
            type="search"
            className="notes-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por título, descripción, módulo o etiqueta…"
            aria-label="Buscar registros en Bitácora"
          />

          <div className="plog-filter-selects">
            <select
              aria-label="Filtrar por categoría"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as ProjectLogCategory | 'all')}
            >
              <option value="all">Todas las categorías</option>
              {PROJECT_LOG_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {PROJECT_LOG_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por estado"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as ProjectLogStatus | 'all')}
            >
              <option value="all">Todos los estados</option>
              {PROJECT_LOG_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {PROJECT_LOG_STATUS_LABELS[s]}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por prioridad"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as ProjectLogPriority | 'all')}
            >
              <option value="all">Todas las prioridades</option>
              {PROJECT_LOG_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PROJECT_LOG_PRIORITY_LABELS[p]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredEntries.length > 0 ? (
          <div className="plog-entries-list">
            {filteredEntries.map((entry) => {
              const linkedTask = entry.linkedTaskId
                ? (tasksById.get(entry.linkedTaskId) ?? null)
                : null

              return (
                <article
                  key={entry.id}
                  className={`plog-entry-card${entry.archivedAt ? ' is-archived' : ''}`}
                >
                  <div className="plog-entry-top">
                    <div className="plog-entry-badges">
                      <span className={`plog-badge plog-cat--${entry.category}`}>
                        {PROJECT_LOG_CATEGORY_LABELS[entry.category]}
                      </span>
                      <span className={`plog-prio plog-prio--${entry.priority}`}>
                        {PROJECT_LOG_PRIORITY_LABELS[entry.priority]}
                      </span>
                      {entry.affectedSection && (
                        <span className="tag">{entry.affectedSection}</span>
                      )}
                      {entry.archivedAt && <span className="tag">Archivado</span>}
                    </div>

                    <select
                      aria-label={`Estado de ${entry.title}`}
                      className={`plog-status-select plog-status--${entry.status}`}
                      value={entry.status}
                      onChange={(e) => {
                        const next = e.target.value as ProjectLogStatus
                        onUpdateEntry(entry.id, { status: next })
                        onNotify(`Estado actualizado a ${PROJECT_LOG_STATUS_LABELS[next]}.`)
                      }}
                    >
                      {PROJECT_LOG_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {PROJECT_LOG_STATUS_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <h3 className="plog-entry-title">{entry.title}</h3>
                  {entry.description && (
                    <p className="plog-entry-desc">{entry.description}</p>
                  )}

                  {entry.tags.length > 0 && (
                    <div className="plog-tags-row">
                      {entry.tags.map((tag) => (
                        <span key={tag} className="tag">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}

                  {entry.attachments.length > 0 && (
                    <div className="plog-thumbs-row">
                      {entry.attachments.map((att) => {
                        const blob = evidenceMap[att.id]
                        return blob ? (
                          <button
                            key={att.id}
                            type="button"
                            className="plog-thumb-btn"
                            title={att.caption || att.fileName}
                            onClick={() =>
                              setPreviewImage({
                                src: blob.dataUrl,
                                title: att.caption || att.fileName,
                              })
                            }
                          >
                            <img src={blob.dataUrl} alt={att.caption || att.fileName} />
                          </button>
                        ) : (
                          <span key={att.id} className="tag">
                            📎 {att.fileName}
                          </span>
                        )
                      })}
                    </div>
                  )}

                  <div className="plog-entry-footer">
                    <span className="task-meta">
                      Actualizado {formatTimestampEs(entry.updatedAt)}
                      {entry.lastReviewedAt
                        ? ` · Revisado ${formatTimestampEs(entry.lastReviewedAt)}`
                        : ''}
                      {entry.implementedAt
                        ? ` · Implementado ${formatTimestampEs(entry.implementedAt)}`
                        : ''}
                    </span>

                    <div className="plog-entry-actions">
                      {linkedTask ? (
                        <button
                          type="button"
                          className="secondary tiny"
                          onClick={() => onOpenTaskDetail(linkedTask)}
                        >
                          Tarea: {linkedTask.completed ? '✓ Completada' : 'Pendiente'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="secondary tiny"
                          onClick={() => {
                            const created = onConvertEntryToTask(entry)
                            onNotify(
                              `Tarea operativa creada y vinculada: "${created.title}". Completarla no marcará automáticamente este registro como implementado.`,
                            )
                          }}
                        >
                          Convertir en tarea
                        </button>
                      )}
                      <button
                        type="button"
                        className="secondary tiny"
                        onClick={() => setEditingEntryId(entry.id)}
                      >
                        Editar / Evidencias
                      </button>
                      <button
                        type="button"
                        className="ghost-btn"
                        onClick={() => {
                          onUpdateEntry(entry.id, {
                            archivedAt: entry.archivedAt ? null : new Date().toISOString(),
                          })
                          onNotify(entry.archivedAt ? 'Registro desarchivado.' : 'Registro archivado.')
                        }}
                      >
                        {entry.archivedAt ? 'Restaurar' : 'Archivar'}
                      </button>
                      <button
                        type="button"
                        className="ghost-btn danger"
                        onClick={() => {
                          onDeleteEntry(entry.id)
                          onNotify('Registro eliminado lógicamente.')
                        }}
                      >
                        Eliminar
                      </button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <div className="empty" style={{ padding: '26px 12px' }}>
            <strong>Sin registros en esta vista</strong>
            Usa la barra superior para capturar una idea, error, mejora, implementación, decisión o
            investigación en segundos.
          </div>
        )}
      </Card>

      {/* Modal de edición y evidencias */}
      <Modal
        isOpen={Boolean(editingEntry)}
        title="Detalle del registro de Bitácora"
        onClose={() => setEditingEntryId(null)}
      >
        {editingEntry && (
          <EntryDetailForm
            key={editingEntry.id}
            entry={editingEntry}
            evidenceMap={evidenceMap}
            onClose={() => setEditingEntryId(null)}
            onSave={(patch) => {
              onUpdateEntry(editingEntry.id, patch)
              onNotify('Registro actualizado.')
            }}
            onUploadImage={(file, caption) => handleUploadImage(editingEntry, file, caption)}
            onDeleteImage={(attId) => handleDeleteImage(editingEntry, attId)}
          />
        )}
      </Modal>

      {/* Modal de Preparar Sesión de Desarrollo / Exportación IA */}
      <Modal
        isOpen={sessionModalOpen}
        title="Preparar sesión de desarrollo"
        onClose={() => setSessionModalOpen(false)}
      >
        <div className="modal-form">
          <div className="modal-form-body">
            <div className="field">
              <label>Formato del documento</label>
              <div className="segmented" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <button
                  type="button"
                  className={`segmented-btn${docFormat === 'chatgpt' ? ' active' : ''}`}
                  onClick={() => setDocFormat('chatgpt')}
                >
                  ChatGPT (análisis)
                </button>
                <button
                  type="button"
                  className={`segmented-btn${docFormat === 'antigravity' ? ' active' : ''}`}
                  onClick={() => setDocFormat('antigravity')}
                >
                  Antigravity (técnico)
                </button>
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="plog-doc-scope">Qué incluir</label>
                <select
                  id="plog-doc-scope"
                  value={docScope}
                  onChange={(e) => setDocScope(e.target.value as ProjectDevSessionScope)}
                >
                  <option value="next_session">Preparar próxima sesión (11 secciones)</option>
                  <option value="full_project">Todo el proyecto</option>
                  <option value="category">Solo una categoría</option>
                  <option value="recent">Novedades recientes</option>
                </select>
              </div>

              {docScope === 'category' && (
                <div className="field">
                  <label htmlFor="plog-doc-cat">Categoría</label>
                  <select
                    id="plog-doc-cat"
                    value={docCategory}
                    onChange={(e) => setDocCategory(e.target.value as ProjectLogCategory)}
                  >
                    {PROJECT_LOG_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        Solo {PROJECT_LOG_CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {docScope === 'recent' && (
                <div className="field">
                  <label htmlFor="plog-doc-window">Período</label>
                  <select
                    id="plog-doc-window"
                    value={docRecentWindow}
                    onChange={(e) => setDocRecentWindow(e.target.value as ProjectLogRecentWindow)}
                  >
                    {RECENT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {docScope === 'next_session' && (
              <div className="field">
                <label htmlFor="plog-doc-obj">Objetivo de la próxima sesión (opcional)</label>
                <input
                  id="plog-doc-obj"
                  type="text"
                  value={sessionObjective}
                  onChange={(e) => setSessionObjective(e.target.value)}
                  placeholder="Ej. Resolver errores prioritarios y acordar el plan técnico"
                />
              </div>
            )}

            <div className="field">
              <label>
                Vista previa Markdown ({generatedDoc.includedCount} registros · {generatedDoc.fileName})
              </label>
              <pre className="plog-md-preview">{generatedDoc.markdown}</pre>
            </div>

            <label className="fin-checkbox-row">
              <input
                type="checkbox"
                checked={markReviewedOnSave}
                onChange={(e) => setMarkReviewedOnSave(e.target.checked)}
              />
              <span>
                Marcar los registros incluidos como revisados al guardar la sesión (no cambia su
                estado a Implementado).
              </span>
            </label>
          </div>

          <div className="modal-actions modal-actions--spread modal-actions--sticky">
            <button type="button" className="secondary" onClick={handleDownloadDoc}>
              Descargar .md
            </button>
            <div className="modal-actions-group">
              <button type="button" className="secondary" onClick={() => void handleCopyDoc()}>
                Solo copiar
              </button>
              <button type="button" className="primary" onClick={() => void handleSaveSession()}>
                Guardar sesión y copiar
              </button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Lightbox simple para ver una evidencia en grande */}
      <Modal
        isOpen={Boolean(previewImage)}
        title={previewImage?.title ?? 'Evidencia'}
        onClose={() => setPreviewImage(null)}
      >
        {previewImage && (
          <div className="plog-lightbox-body">
            <img src={previewImage.src} alt={previewImage.title} />
          </div>
        )}
      </Modal>
    </div>
  )
}
