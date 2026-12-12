import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import {
  BACKUP_MODULES_CATALOG,
  getModuleLabel,
  type BackupImportPreview,
  type BackupImportStrategy,
  type BackupLastDates,
  type BackupModuleId,
} from '../../services/backup/backupSchema'
import {
  applyBackupImportWithEvidence,
  buildFullBackupWithEvidence,
  buildModuleBackupWithEvidence,
  checkPendingImportRecovery,
  downloadBackupFile,
  getLiveModuleRecordCounts,
  loadBackupLastDates,
  parseAndPreviewBackupWithEvidence,
  recoverPendingImport,
} from '../../services/backup/moduleBackupService'
import type { ThemeMode } from '../../services/theme'
import { formatTimestampEs } from '../../utils/dateTime'
import { Card } from '../ui/Card'
import { Modal } from '../ui/Modal'

interface BackupCenterSectionProps {
  onImportApplied: (appliedModules: BackupModuleId[], appliedTheme?: ThemeMode) => void
}

interface PendingImportSession {
  fileName: string
  rawJson: string
  expectedTarget: BackupModuleId | 'full'
  strategy: BackupImportStrategy
  preview: BackupImportPreview
}

export function BackupCenterSection({ onImportApplied }: BackupCenterSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const importTargetRef = useRef<BackupModuleId | 'full'>('full')

  const [lastDates, setLastDates] = useState<BackupLastDates>(() => loadBackupLastDates())
  const [counts, setCounts] = useState<Record<BackupModuleId, number>>(() =>
    getLiveModuleRecordCounts(),
  )
  const [pendingSession, setPendingSession] = useState<PendingImportSession | null>(null)
  const [confirmReplaceChecked, setConfirmReplaceChecked] = useState(false)
  const [recoveryPending, setRecoveryPending] = useState(false)
  const [isRecovering, setIsRecovering] = useState(false)
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error'
    text: string
    details?: string[]
  } | null>(null)

  const refreshCounts = () => {
    setCounts(getLiveModuleRecordCounts())
  }

  useEffect(() => {
    let active = true
    void checkPendingImportRecovery().then((status) => {
      if (active) setRecoveryPending(status.pending)
    })
    return () => {
      active = false
    }
  }, [])

  const handleRunPendingRecovery = async () => {
    setIsRecovering(true)
    setFeedback(null)
    try {
      const res = await recoverPendingImport()
      if (!res.ok) {
        setRecoveryPending(true)
        setFeedback({
          tone: 'error',
          text:
            res.error ||
            'No se pudo completar la recuperación del estado anterior. Libera espacio e inténtalo de nuevo.',
        })
        return
      }
      setRecoveryPending(false)
      onImportApplied(
        BACKUP_MODULES_CATALOG.map((m) => m.id),
      )
      refreshCounts()
      setFeedback({
        tone: 'success',
        text: res.committedCleanupCompleted
          ? 'Limpieza final de una importación ya confirmada completada correctamente (sin revertir datos).'
          : `Recuperación completada: se restauraron ${res.restoredLocalKeys} claves locales y ${res.restoredEvidenceCount} evidencias previas.`,
      })
    } finally {
      setIsRecovering(false)
    }
  }

  const handleExportFull = async () => {
    try {
      const backup = await buildFullBackupWithEvidence()
      const { fileName, lastDates: nextDates } = downloadBackupFile(backup)
      setLastDates(nextDates)
      refreshCounts()
      setFeedback({
        tone: 'success',
        text: `Respaldo completo exportado (${fileName}): ${backup.manifest.modules.length} módulos y ${backup.manifest.totalRecords} registros.`,
      })
    } catch {
      setFeedback({
        tone: 'error',
        text: 'No se pudo generar el archivo de respaldo completo.',
      })
    }
  }

  const handleExportModule = async (moduleId: BackupModuleId) => {
    try {
      const backup = await buildModuleBackupWithEvidence(moduleId)
      const { fileName, lastDates: nextDates } = downloadBackupFile(backup)
      setLastDates(nextDates)
      refreshCounts()
      setFeedback({
        tone: 'success',
        text: `Respaldo de ${getModuleLabel(moduleId)} exportado (${fileName}, ${backup.metadata.recordCount} registros).`,
      })
    } catch {
      setFeedback({
        tone: 'error',
        text: `No se pudo exportar el respaldo de ${getModuleLabel(moduleId)}.`,
      })
    }
  }

  const handleTriggerImport = (target: BackupModuleId | 'full') => {
    if (recoveryPending) {
      setFeedback({
        tone: 'error',
        text: 'Primero debes completar la recuperación de la importación anterior interrumpida antes de importar un nuevo respaldo.',
      })
      return
    }
    importTargetRef.current = target
    setFeedback(null)
    setConfirmReplaceChecked(false)
    fileInputRef.current?.click()
  }

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    try {
      const rawJson = await file.text()
      const expectedTarget = importTargetRef.current
      const result = await parseAndPreviewBackupWithEvidence(rawJson, expectedTarget, 'merge')
      if (!result.ok) {
        setPendingSession(null)
        setFeedback({
          tone: 'error',
          text: result.error,
          details: result.details,
        })
        return
      }

      setConfirmReplaceChecked(false)
      setPendingSession({
        fileName: file.name,
        rawJson,
        expectedTarget,
        strategy: 'merge',
        preview: result.preview,
      })
    } catch {
      setPendingSession(null)
      setFeedback({
        tone: 'error',
        text: 'No se pudo leer el archivo seleccionado.',
      })
    }
  }

  const handleStrategyChange = async (nextStrategy: BackupImportStrategy) => {
    if (!pendingSession || pendingSession.strategy === nextStrategy) return
    const recalculated = await parseAndPreviewBackupWithEvidence(
      pendingSession.rawJson,
      pendingSession.expectedTarget,
      nextStrategy,
    )
    if (!recalculated.ok) {
      setFeedback({
        tone: 'error',
        text: recalculated.error,
        details: recalculated.details,
      })
      return
    }
    setConfirmReplaceChecked(false)
    setPendingSession({
      ...pendingSession,
      strategy: nextStrategy,
      preview: recalculated.preview,
    })
  }

  const handleConfirmImport = async () => {
    if (!pendingSession) return
    if (pendingSession.strategy === 'replace' && !confirmReplaceChecked) return

    const result = await applyBackupImportWithEvidence(pendingSession.preview)
    if (!result.ok) {
      setPendingSession(null)
      if (result.recoveryRequired) {
        setRecoveryPending(true)
      }
      setFeedback({
        tone: 'error',
        text: result.error || 'La importación falló y se restauró el estado anterior.',
      })
      return
    }

    const { totals, strategy } = pendingSession.preview
    const scopeLabel =
      pendingSession.preview.kind === 'full_backup'
        ? `respaldo completo (${result.appliedModules.length} módulos)`
        : getModuleLabel(pendingSession.preview.targetModule as BackupModuleId)

    setPendingSession(null)
    setConfirmReplaceChecked(false)
    onImportApplied(result.appliedModules, result.appliedTheme)
    refreshCounts()

    setFeedback({
      tone: 'success',
      text: `Importación aplicada (${strategy === 'merge' ? 'Fusión' : 'Reemplazo'}) en ${scopeLabel}: ${totals.newRecords} nuevos, ${totals.updatedFromImport} actualizados, ${totals.keptLocalConflicts} conflictos conservando local${
        result.evidenceImportedCount > 0
          ? `, ${result.evidenceImportedCount} evidencias restauradas`
          : ''
      }${result.preImportBackupSaved ? '. Se guardó respaldo automático previo.' : '.'}`,
    })
  }

  const allConflicts = pendingSession
    ? pendingSession.preview.moduleSummaries.flatMap((s) => s.conflicts)
    : []

  return (
    <Card title="Copias de seguridad y restauración" badge="JSON v2" narrow>
      <p className="settings-desc">
        Exporta o importa tus datos por módulo o en un respaldo completo. Las sesiones,
        contraseñas, tokens y claves privadas nunca se incluyen en los archivos JSON.
      </p>

      {recoveryPending && (
        <div
          className="form-error backup-status"
          role="alert"
          style={{ marginTop: 12, marginBottom: 14, flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}
        >
          <strong>Recuperación pendiente detectada</strong>
          <span>
            Una importación anterior fue interrumpida o no pudo revertirse por completo. Restaura el
            estado anterior antes de iniciar otra importación.
          </span>
          <button
            type="button"
            className="primary tiny"
            disabled={isRecovering}
            onClick={() => void handleRunPendingRecovery()}
          >
            {isRecovering ? 'Recuperando...' : 'Recuperar estado anterior'}
          </button>
        </div>
      )}

      {/* Acción destacada: Respaldo completo */}
      <div className="backup-full-banner">
        <div className="backup-full-info">
          <strong>Respaldo completo de AGENTX Agenda</strong>
          <span className="task-meta">
            Incluye los 9 módulos, colas pendientes de sincronización y validación integral.
            {lastDates.full
              ? ` Último respaldo: ${formatTimestampEs(lastDates.full)}`
              : ' Aún sin respaldo completo.'}
          </span>
        </div>
        <div className="backup-row-actions">
          <button type="button" className="primary" onClick={() => void handleExportFull()}>
            Exportar todo
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => handleTriggerImport('full')}
          >
            Importar todo
          </button>
        </div>
      </div>

      {/* Input de archivo oculto compartido */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="sr-only-input"
        aria-label="Seleccionar archivo JSON de respaldo"
        onChange={(event) => void handleFileChange(event)}
      />

      {feedback && (
        <div
          className={feedback.tone === 'error' ? 'form-error backup-status' : 'notice-bar'}
          role="status"
          style={{ marginTop: 14, marginBottom: 14, flexDirection: 'column', alignItems: 'flex-start' }}
        >
          <span>{feedback.text}</span>
          {feedback.details &&
            feedback.details.length > 0 &&
            (feedback.details.length > 1 || feedback.details[0] !== feedback.text) && (
              <ul className="backup-error-list">
                {feedback.details.map((detail, idx) => (
                  <li key={idx}>{detail}</li>
                ))}
              </ul>
            )}
        </div>
      )}

      {/* Lista de los 9 módulos individuales */}
      <div className="backup-modules-list" role="list" aria-label="Respaldos por módulo">
        {BACKUP_MODULES_CATALOG.map((mod) => {
          const lastAt = lastDates.modules[mod.id]
          const count = counts[mod.id] ?? 0
          return (
            <div key={mod.id} className="backup-module-row" role="listitem">
              <div className="backup-module-info">
                <div className="backup-module-title-row">
                  <strong>{mod.label}</strong>
                  <span className="tag">{count} reg.</span>
                </div>
                <p className="backup-module-desc">{mod.description}</p>
                <span className="backup-module-date">
                  {lastAt ? `Último respaldo: ${formatTimestampEs(lastAt)}` : 'Sin respaldo previo'}
                </span>
              </div>
              <div className="backup-row-actions">
                <button
                  type="button"
                  className="secondary tiny"
                  onClick={() => void handleExportModule(mod.id)}
                  aria-label={`Exportar respaldo de ${mod.label}`}
                >
                  Exportar
                </button>
                <button
                  type="button"
                  className="secondary tiny"
                  onClick={() => handleTriggerImport(mod.id)}
                  aria-label={`Importar respaldo de ${mod.label}`}
                >
                  Importar
                </button>
              </div>
            </div>
          )
        })}
      </div>

      {/* Modal de vista previa y confirmación segura */}
      <Modal
        isOpen={Boolean(pendingSession)}
        title={
          pendingSession?.preview.kind === 'full_backup'
            ? 'Vista previa · Respaldo completo'
            : `Vista previa · ${
                pendingSession
                  ? getModuleLabel(pendingSession.preview.targetModule as BackupModuleId)
                  : ''
              }`
        }
        onClose={() => {
          setPendingSession(null)
          setConfirmReplaceChecked(false)
        }}
      >
        {pendingSession && (
          <div className="modal-form">
            <div className="modal-form-body">
              <div className="backup-preview-meta">
                <div>
                  <span className="mod-kpi-label">Archivo</span>
                  <strong>{pendingSession.fileName}</strong>
                </div>
                <div>
                  <span className="mod-kpi-label">Exportado</span>
                  <strong>{formatTimestampEs(pendingSession.preview.exportedAt)}</strong>
                </div>
                <div>
                  <span className="mod-kpi-label">Versión</span>
                  <strong>v{pendingSession.preview.sourceSchemaVersion}</strong>
                </div>
              </div>

              {/* Estrategia de importación */}
              <div className="field">
                <label>Estrategia de importación</label>
                <div className="segmented" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <button
                    type="button"
                    className={`segmented-btn${pendingSession.strategy === 'merge' ? ' active' : ''}`}
                    onClick={() => void handleStrategyChange('merge')}
                  >
                    Fusionar (seguro)
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn${
                      pendingSession.strategy === 'replace' ? ' active' : ''
                    }`}
                    onClick={() => void handleStrategyChange('replace')}
                  >
                    Reemplazar (avanzado)
                  </button>
                </div>
                <span className="task-meta">
                  {pendingSession.strategy === 'merge'
                    ? 'Conserva tus registros locales, agrega los nuevos por ID estable y resuelve conflictos conservando el updatedAt más reciente.'
                    : 'Reemplaza el contenido del módulo o respaldo con los registros del archivo tras crear un respaldo automático previo.'}
                </span>
              </div>

              {/* Resumen numérico */}
              <div className="backup-stats-grid">
                <div className="mod-kpi-box">
                  <span className="mod-kpi-label">Nuevos</span>
                  <strong className="fin-val-income">
                    {pendingSession.preview.totals.newRecords}
                  </strong>
                </div>
                <div className="mod-kpi-box">
                  <span className="mod-kpi-label">Existentes / dup.</span>
                  <strong>{pendingSession.preview.totals.duplicates}</strong>
                </div>
                <div className="mod-kpi-box">
                  <span className="mod-kpi-label">Actualizados</span>
                  <strong>{pendingSession.preview.totals.updatedFromImport}</strong>
                </div>
                <div className="mod-kpi-box">
                  <span className="mod-kpi-label">Conflictos</span>
                  <strong
                    className={
                      pendingSession.preview.totals.totalConflicts > 0
                        ? 'fin-val-tithe'
                        : undefined
                    }
                  >
                    {pendingSession.preview.totals.totalConflicts}
                  </strong>
                </div>
              </div>

              {/* Desglose por módulo */}
              <div className="backup-preview-modules">
                {pendingSession.preview.moduleSummaries.map((s) => (
                  <div key={s.module} className="backup-preview-mod-row">
                    <strong>{s.label}</strong>
                    <span className="task-meta">
                      {s.incomingCount} leídos · +{s.newCount} nuevos · {s.updatedFromImportCount}{' '}
                      act. · {s.conflicts.length} conf.
                    </span>
                  </div>
                ))}
                {pendingSession.preview.syncStateSummary &&
                  (pendingSession.preview.syncStateSummary.incomingOperations > 0 ||
                    pendingSession.preview.syncStateSummary.hasPreSyncBackup) && (
                    <div className="backup-preview-mod-row">
                      <strong>Colas y estado de sincronización</strong>
                      <span className="task-meta">
                        {pendingSession.preview.syncStateSummary.incomingOperations} op. · +
                        {pendingSession.preview.syncStateSummary.newOperations} nuevas ·{' '}
                        {pendingSession.preview.syncStateSummary.duplicateOperations} dup.
                        {pendingSession.preview.syncStateSummary.hasPreSyncBackup
                          ? ' · respaldo pre-sync'
                          : ''}
                      </span>
                    </div>
                  )}
              </div>

              {/* Informe de conflictos detectados */}
              {allConflicts.length > 0 && (
                <div className="fin-preview-box">
                  <div className="fin-preview-title">
                    Conflictos detectados ({allConflicts.length}) — política por updatedAt
                  </div>
                  <div className="backup-conflicts-list">
                    {allConflicts.slice(0, 8).map((c) => (
                      <div key={`${c.module}:${c.recordId}`} className="backup-conflict-item">
                        <div>
                          <strong>{c.label}</strong>
                          <span className="task-meta">
                            Local: {formatTimestampEs(c.localUpdatedAt)} · Importado:{' '}
                            {formatTimestampEs(c.importedUpdatedAt)}
                          </span>
                        </div>
                        <span className="tag">
                          {c.resolution === 'kept_local' ? 'Conserva local' : 'Aplica importado'}
                        </span>
                      </div>
                    ))}
                    {allConflicts.length > 8 && (
                      <span className="task-meta">
                        …y {allConflicts.length - 8} conflictos adicionales.
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Advertencias no bloqueantes */}
              {pendingSession.preview.warnings.length > 0 && (
                <div className="fin-preview-box">
                  <div className="fin-preview-title">Avisos de revisión</div>
                  <ul className="backup-error-list">
                    {pendingSession.preview.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Confirmación explícita obligatoria para Reemplazar */}
              {pendingSession.strategy === 'replace' && (
                <div className="fin-preview-box fin-preview-box--danger">
                  <div className="fin-preview-title">Confirmación requerida para reemplazo</div>
                  <p className="task-meta" style={{ margin: '0 0 8px' }}>
                    Antes de aplicar se guardará automáticamente un respaldo de seguridad del estado
                    actual. Si ocurre algún fallo, se revertirán los cambios.
                  </p>
                  <label className="fin-checkbox-row">
                    <input
                      type="checkbox"
                      checked={confirmReplaceChecked}
                      onChange={(e) => setConfirmReplaceChecked(e.target.checked)}
                    />
                    <span>Confirmo que deseo reemplazar los datos actuales por este respaldo.</span>
                  </label>
                </div>
              )}
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setPendingSession(null)
                  setConfirmReplaceChecked(false)
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                className={pendingSession.strategy === 'replace' ? 'danger-btn' : 'primary'}
                disabled={pendingSession.strategy === 'replace' && !confirmReplaceChecked}
                onClick={() => void handleConfirmImport()}
              >
                {pendingSession.strategy === 'replace'
                  ? 'Confirmar reemplazo'
                  : 'Aplicar fusión segura'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </Card>
  )
}
