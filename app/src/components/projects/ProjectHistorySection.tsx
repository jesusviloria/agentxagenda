import { useMemo } from 'react'
import { Card } from '../ui/Card'
import type {
  ProjectDevSessionRecord,
  ProjectHistoryEvent,
  ProjectHistoryEventType,
  ProjectLogEntry,
} from '../../types/agenda'
import { formatTimestampEs } from '../../utils/dateTime'

interface ProjectHistorySectionProps {
  projectId: string
  entries: ProjectLogEntry[]
  sessions: ProjectDevSessionRecord[]
  history: ProjectHistoryEvent[]
  onMarkPendingReviewed: (entryIds: string[]) => void
}

const HISTORY_BADGES: Record<ProjectHistoryEventType, string> = {
  entry_created: 'Creado',
  entry_updated: 'Editado',
  entry_implemented: 'Implementado',
  decision_recorded: 'Decisión',
  session_prepared: 'Sesión IA',
  entries_reviewed: 'Revisión',
  entry_converted_to_task: 'Tarea',
  entry_archived: 'Archivo',
}

export function ProjectHistorySection({
  projectId,
  entries,
  sessions,
  history,
  onMarkPendingReviewed,
}: ProjectHistorySectionProps) {
  const projectEntries = useMemo(
    () => entries.filter((e) => !e.deletedAt && e.projectId === projectId),
    [entries, projectId],
  )

  const projectSessions = useMemo(
    () =>
      sessions
        .filter((s) => !s.deletedAt && s.projectId === projectId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [sessions, projectId],
  )

  const projectHistory = useMemo(
    () =>
      history
        .filter((h) => !h.deletedAt && h.projectId === projectId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [history, projectId],
  )

  const lastReviewIso = useMemo(() => {
    let latest: string | null = projectSessions[0]?.createdAt ?? null
    for (const e of projectEntries) {
      if (e.lastReviewedAt && (!latest || e.lastReviewedAt > latest)) {
        latest = e.lastReviewedAt
      }
    }
    return latest
  }, [projectEntries, projectSessions])

  const entriesById = useMemo(() => {
    const map = new Map<string, ProjectLogEntry>()
    for (const e of projectEntries) map.set(e.id, e)
    return map
  }, [projectEntries])

  const unreviewedActiveIds = useMemo(
    () =>
      projectEntries
        .filter(
          (e) =>
            !e.archivedAt &&
            e.status !== 'discarded' &&
            (!e.lastReviewedAt || e.updatedAt > e.lastReviewedAt),
        )
        .map((e) => e.id),
    [projectEntries],
  )

  return (
    <div className="stack">
      <Card
        title="Estado de revisión y sesiones"
        badge={lastReviewIso ? `Última: ${formatTimestampEs(lastReviewIso)}` : 'Sin revisiones'}
        headerAction={
          unreviewedActiveIds.length > 0 ? (
            <button
              type="button"
              className="secondary tiny"
              onClick={() => onMarkPendingReviewed(unreviewedActiveIds)}
            >
              Marcar {unreviewedActiveIds.length} como revisados
            </button>
          ) : undefined
        }
      >
        <p className="task-meta" style={{ marginTop: 0 }}>
          Marcar registros como revisados actualiza su fecha de revisión para filtrar novedades
          recientes, sin cambiarlos automáticamente a «Implementado».
        </p>

        {projectSessions.length > 0 ? (
          <div className="plog-sessions-list">
            {projectSessions.map((session) => (
              <div key={session.id} className="plog-session-row">
                <div className="plog-session-head">
                  <strong>{session.title}</strong>
                  <div className="plog-entry-badges">
                    <span className="tag">
                      {session.format === 'chatgpt' ? 'ChatGPT' : 'Antigravity'}
                    </span>
                    <span className="tag">{session.includedEntryIds.length} reg.</span>
                    {session.markedReviewed && <span className="tag">Revisado</span>}
                  </div>
                </div>
                {session.objective && (
                  <p className="plog-entry-desc" style={{ margin: '4px 0' }}>
                    Objetivo: {session.objective}
                  </p>
                )}
                <div className="task-meta">
                  Generada el {formatTimestampEs(session.createdAt)}
                  {session.includedEntryIds.length > 0 && (
                    <>
                      {' · '}
                      {session.includedEntryIds
                        .slice(0, 3)
                        .map((id) => entriesById.get(id)?.title ?? id)
                        .join(' · ')}
                      {session.includedEntryIds.length > 3
                        ? ` (+${session.includedEntryIds.length - 3})`
                        : ''}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty" style={{ padding: '18px 12px' }}>
            <strong>Sin sesiones preparadas todavía</strong>
            Usa «Preparar próxima sesión» en la Bitácora para registrar y copiar tu primer brief.
          </div>
        )}
      </Card>

      <Card title="Historial de desarrollo" badge={`${projectHistory.length} eventos`}>
        {projectHistory.length > 0 ? (
          <div className="plog-history-list">
            {projectHistory.map((evt) => (
              <div key={evt.id} className="plog-history-row">
                <span className={`tag plog-hist--${evt.type}`}>
                  {HISTORY_BADGES[evt.type]}
                </span>
                <div className="plog-history-body">
                  <span>{evt.summary}</span>
                  <span className="task-meta">{formatTimestampEs(evt.createdAt)}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty" style={{ padding: '20px 12px' }}>
            <strong>Sin movimientos en el historial</strong>
            Aquí aparecerán los registros creados, editados, implementados, decisiones y sesiones
            preparadas.
          </div>
        )}
      </Card>
    </div>
  )
}
