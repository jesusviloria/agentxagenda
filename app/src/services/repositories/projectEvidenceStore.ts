import type { ProjectEvidenceBackupBlob, ProjectLogAttachmentMeta } from '../../types/agenda'

export const EVIDENCE_IDB_NAME = 'agentx_project_evidence_v1'
export const EVIDENCE_IDB_VERSION = 2
export const EVIDENCE_IDB_STORE = 'images'
export const EVIDENCE_RECOVERY_STORE = 'import_recovery'
export const ACTIVE_IMPORT_RECOVERY_ID = 'active_import_recovery'

const PROJECT_LOGS_KEY_REF = 'agenda_agentx_project_logs_v1'
const PRE_IMPORT_BACKUP_KEY_REF = 'agenda_agentx_pre_import_backup_v1'

export const MAX_IMAGES_PER_ENTRY = 4
export const MAX_INPUT_IMAGE_BYTES = 8 * 1024 * 1024 // 8 MB antes de comprimir
export const MAX_COMPRESSED_IMAGE_BYTES = 450 * 1024 // 450 KB comprimido
export const MAX_TOTAL_EVIDENCE_IMAGES = 100
export const MAX_TOTAL_EVIDENCE_BYTES = 25 * 1024 * 1024 // 25 MB acumulados en IndexedDB

export type ImportRecoveryPhase =
  | 'preparing'
  | 'applying_local'
  | 'applying_images'
  | 'pruning_images'
  | 'committed'
  | 'rolling_back'
  | 'recovery_failed'

export interface ImportRecoverySnapshot {
  id: string
  operationId: string
  startedAt: string
  updatedAt: string
  phase: ImportRecoveryPhase
  kind: 'module_backup' | 'full_backup'
  targetModule: string
  strategy: 'merge' | 'replace'
  /** Estado previo exacto de cada clave de localStorage afectada (null si no existía) */
  localStorageSnapshot: Record<string, string | null>
  /** Instantánea completa de las evidencias previas en IndexedDB */
  previousEvidenceBlobs: ProjectEvidenceBackupBlob[]
  /** Último error registrado si la operación falló o quedó pendiente de recuperación */
  lastError?: string | null
}

export interface EvidenceStorageDriver {
  put: (record: ProjectEvidenceBackupBlob) => Promise<void>
  get: (id: string) => Promise<ProjectEvidenceBackupBlob | null>
  getAll: () => Promise<ProjectEvidenceBackupBlob[]>
  delete: (id: string) => Promise<void>
  clear: () => Promise<void>
  putRecoverySnapshot?: (record: ImportRecoverySnapshot) => Promise<void>
  getRecoverySnapshot?: (id: string) => Promise<ImportRecoverySnapshot | null>
  deleteRecoverySnapshot?: (id: string) => Promise<void>
}

let customDriver: EvidenceStorageDriver | null = null
const fallbackRecoveryMaps = new WeakMap<EvidenceStorageDriver, Map<string, ImportRecoverySnapshot>>()

function getFallbackRecoveryMap(driver: EvidenceStorageDriver): Map<string, ImportRecoverySnapshot> {
  let map = fallbackRecoveryMaps.get(driver)
  if (!map) {
    map = new Map<string, ImportRecoverySnapshot>()
    fallbackRecoveryMaps.set(driver, map)
  }
  return map
}

/**
 * Permite inyectar un adaptador en memoria o simulador de cuota para pruebas automatizadas.
 */
export function setProjectEvidenceStorageDriver(driver: EvidenceStorageDriver | null): void {
  customDriver = driver
}

function createEvidenceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `evid_${crypto.randomUUID()}`
  }
  return `evid_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const rec = err as { name?: string; message?: string }
  return /quota|storage|espacio|full/i.test(`${rec.name ?? ''} ${rec.message ?? ''}`)
}

function openEvidenceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no está disponible en este navegador.'))
      return
    }
    const req = indexedDB.open(EVIDENCE_IDB_NAME, EVIDENCE_IDB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      // Evolución no destructiva: nunca eliminar ni vaciar stores existentes
      if (!db.objectStoreNames.contains(EVIDENCE_IDB_STORE)) {
        const store = db.createObjectStore(EVIDENCE_IDB_STORE, { keyPath: 'id' })
        store.createIndex('by_entry', 'entryId', { unique: false })
        store.createIndex('by_project', 'projectId', { unique: false })
      }
      if (!db.objectStoreNames.contains(EVIDENCE_RECOVERY_STORE)) {
        db.createObjectStore(EVIDENCE_RECOVERY_STORE, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('No se pudo abrir la base de evidencias.'))
  })
}

const indexedDbDriver: EvidenceStorageDriver = {
  async put(record) {
    const db = await openEvidenceDb()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EVIDENCE_IDB_STORE, 'readwrite')
      tx.objectStore(EVIDENCE_IDB_STORE).put(record)
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        const err = tx.error
        db.close()
        reject(err ?? new Error('No se pudo guardar la imagen en IndexedDB.'))
      }
      tx.onabort = () => {
        const err = tx.error
        db.close()
        reject(err ?? new Error('Se canceló el guardado de la imagen por almacenamiento insuficiente.'))
      }
    })
  },

  async get(id) {
    const db = await openEvidenceDb()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EVIDENCE_IDB_STORE, 'readonly')
      const req = tx.objectStore(EVIDENCE_IDB_STORE).get(id)
      req.onsuccess = () => {
        const res = (req.result as ProjectEvidenceBackupBlob | undefined) ?? null
        db.close()
        resolve(res)
      }
      req.onerror = () => {
        db.close()
        reject(req.error ?? new Error('No se pudo leer la imagen.'))
      }
    })
  },

  async getAll() {
    const db = await openEvidenceDb()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EVIDENCE_IDB_STORE, 'readonly')
      const req = tx.objectStore(EVIDENCE_IDB_STORE).getAll()
      req.onsuccess = () => {
        const res = Array.isArray(req.result) ? (req.result as ProjectEvidenceBackupBlob[]) : []
        db.close()
        resolve(res)
      }
      req.onerror = () => {
        db.close()
        reject(req.error ?? new Error('No se pudieron listar las evidencias.'))
      }
    })
  },

  async delete(id) {
    const db = await openEvidenceDb()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EVIDENCE_IDB_STORE, 'readwrite')
      tx.objectStore(EVIDENCE_IDB_STORE).delete(id)
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        reject(tx.error ?? new Error('No se pudo eliminar la imagen.'))
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error ?? new Error('Se canceló la eliminación de la imagen.'))
      }
    })
  },

  async clear() {
    const db = await openEvidenceDb()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EVIDENCE_IDB_STORE, 'readwrite')
      tx.objectStore(EVIDENCE_IDB_STORE).clear()
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        reject(tx.error ?? new Error('No se pudo limpiar la base de evidencias.'))
      }
    })
  },

  async putRecoverySnapshot(record) {
    const db = await openEvidenceDb()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EVIDENCE_RECOVERY_STORE, 'readwrite')
      tx.objectStore(EVIDENCE_RECOVERY_STORE).put(record)
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        const err = tx.error
        db.close()
        reject(err ?? new Error('No se pudo guardar la instantánea temporal de recuperación en IndexedDB.'))
      }
      tx.onabort = () => {
        const err = tx.error
        db.close()
        reject(
          err ??
            new Error(
              'Se canceló el guardado de la instantánea temporal de recuperación por almacenamiento insuficiente.',
            ),
        )
      }
    })
  },

  async getRecoverySnapshot(id) {
    const db = await openEvidenceDb()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EVIDENCE_RECOVERY_STORE, 'readonly')
      const req = tx.objectStore(EVIDENCE_RECOVERY_STORE).get(id)
      req.onsuccess = () => {
        const res = (req.result as ImportRecoverySnapshot | undefined) ?? null
        db.close()
        resolve(res)
      }
      req.onerror = () => {
        db.close()
        reject(req.error ?? new Error('No se pudo leer la instantánea temporal de recuperación.'))
      }
    })
  },

  async deleteRecoverySnapshot(id) {
    const db = await openEvidenceDb()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EVIDENCE_RECOVERY_STORE, 'readwrite')
      tx.objectStore(EVIDENCE_RECOVERY_STORE).delete(id)
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        reject(tx.error ?? new Error('No se pudo eliminar la instantánea temporal de recuperación.'))
      }
    })
  },
}

function getDriver(): EvidenceStorageDriver {
  return customDriver ?? indexedDbDriver
}

async function driverPutRecovery(record: ImportRecoverySnapshot): Promise<void> {
  const driver = getDriver()
  if (driver.putRecoverySnapshot) {
    await driver.putRecoverySnapshot(record)
    return
  }
  getFallbackRecoveryMap(driver).set(record.id, structuredClone(record))
}

async function driverGetRecovery(id: string): Promise<ImportRecoverySnapshot | null> {
  const driver = getDriver()
  if (driver.getRecoverySnapshot) {
    return driver.getRecoverySnapshot(id)
  }
  const found = getFallbackRecoveryMap(driver).get(id)
  return found ? structuredClone(found) : null
}

async function driverDeleteRecovery(id: string): Promise<void> {
  const driver = getDriver()
  if (driver.deleteRecoverySnapshot) {
    await driver.deleteRecoverySnapshot(id)
    return
  }
  getFallbackRecoveryMap(driver).delete(id)
}

function extractAttachmentIdsFromLogsArray(raw: unknown, into: Set<string>): void {
  if (!Array.isArray(raw)) return
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const attachments = (item as { attachments?: unknown }).attachments
    if (!Array.isArray(attachments)) continue
    for (const att of attachments) {
      if (att && typeof att === 'object' && typeof (att as { id?: unknown }).id === 'string') {
        const id = (att as { id: string }).id.trim()
        if (id) into.add(id)
      }
    }
  }
}

function extractEvidenceIdsFromPreImportBackupRaw(raw: string | null, into: Set<string>): void {
  if (!raw) return
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return
    const obj = parsed as Record<string, unknown>

    // Respaldo individual de projects
    if (obj.kind === 'module_backup' && obj.module === 'projects' && obj.records && typeof obj.records === 'object') {
      const rec = obj.records as Record<string, unknown>
      extractAttachmentIdsFromLogsArray(rec.projectLogs, into)
      if (Array.isArray(rec.evidenceImages)) {
        for (const img of rec.evidenceImages) {
          if (img && typeof img === 'object' && typeof (img as { id?: unknown }).id === 'string') {
            into.add((img as { id: string }).id)
          }
        }
      }
    }

    // Respaldo completo
    if (obj.kind === 'full_backup' && obj.modules && typeof obj.modules === 'object') {
      const projects = (obj.modules as Record<string, unknown>).projects
      if (projects && typeof projects === 'object') {
        const rec = projects as Record<string, unknown>
        extractAttachmentIdsFromLogsArray(rec.projectLogs, into)
        if (Array.isArray(rec.evidenceImages)) {
          for (const img of rec.evidenceImages) {
            if (img && typeof img === 'object' && typeof (img as { id?: unknown }).id === 'string') {
              into.add((img as { id: string }).id)
            }
          }
        }
      }
    }
  } catch {
    // Si el respaldo previo no es parseable, no interrumpir la recolección
  }
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',')
  if (commaIdx < 0) return dataUrl.length
  const base64 = dataUrl.slice(commaIdx + 1)
  return Math.floor((base64.length * 3) / 4)
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('No se pudo leer el archivo de imagen.'))
      }
    }
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'))
    reader.readAsDataURL(file)
  })
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('La imagen seleccionada no es válida o está dañada.'))
    img.src = src
  })
}

/**
 * Comprime una imagen en cliente usando <canvas> para mantener liviana la base IndexedDB
 * y los respaldos JSON (máximo 1280px en su lado mayor y <= 450 KB).
 */
export async function compressImageFile(file: File): Promise<{
  dataUrl: string
  mimeType: string
  sizeBytes: number
  width: number
  height: number
}> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Solo se permiten archivos de imagen (PNG, JPG, WebP).')
  }
  if (file.size > MAX_INPUT_IMAGE_BYTES) {
    throw new Error('La imagen supera el límite de 8 MB antes de comprimir.')
  }

  const rawDataUrl = await readFileAsDataUrl(file)
  const img = await loadImageElement(rawDataUrl)

  const maxSide = 1280
  let targetW = img.naturalWidth || img.width
  let targetH = img.naturalHeight || img.height
  if (targetW > maxSide || targetH > maxSide) {
    const scale = maxSide / Math.max(targetW, targetH)
    targetW = Math.max(1, Math.round(targetW * scale))
    targetH = Math.max(1, Math.round(targetH * scale))
  }

  const canvas = document.createElement('canvas')
  canvas.width = targetW
  canvas.height = targetH
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('No se pudo inicializar el compresor de imágenes en este navegador.')
  }
  ctx.drawImage(img, 0, 0, targetW, targetH)

  const mimeType = 'image/jpeg'
  let dataUrl = canvas.toDataURL(mimeType, 0.78)
  let sizeBytes = estimateDataUrlBytes(dataUrl)

  if (sizeBytes > MAX_COMPRESSED_IMAGE_BYTES) {
    dataUrl = canvas.toDataURL(mimeType, 0.58)
    sizeBytes = estimateDataUrlBytes(dataUrl)
  }

  if (sizeBytes > MAX_COMPRESSED_IMAGE_BYTES) {
    // Último ajuste reduciendo dimensiones a 900px
    const scale = 900 / Math.max(targetW, targetH)
    if (scale < 1) {
      targetW = Math.max(1, Math.round(targetW * scale))
      targetH = Math.max(1, Math.round(targetH * scale))
      canvas.width = targetW
      canvas.height = targetH
      ctx.drawImage(img, 0, 0, targetW, targetH)
      dataUrl = canvas.toDataURL(mimeType, 0.6)
      sizeBytes = estimateDataUrlBytes(dataUrl)
    }
  }

  if (sizeBytes > MAX_COMPRESSED_IMAGE_BYTES) {
    throw new Error(
      'La imagen sigue superando el límite de 450 KB tras comprimir. Usa una captura más liviana.',
    )
  }

  return { dataUrl, mimeType, sizeBytes, width: targetW, height: targetH }
}

export const projectEvidenceStore = {
  /**
   * Guarda una imagen ya preparada (comprimida o sintética) en IndexedDB dedicada,
   * validando límites de cantidad, tamaño individual y cuota total.
   */
  async savePreparedImage(params: {
    id?: string
    entryId: string
    projectId: string
    fileName: string
    mimeType: string
    dataUrl: string
    width?: number
    height?: number
    caption?: string
    existingCountForEntry?: number
  }): Promise<{ meta: ProjectLogAttachmentMeta; record: ProjectEvidenceBackupBlob }> {
    const sizeBytes = estimateDataUrlBytes(params.dataUrl)
    if (!params.dataUrl.startsWith('data:image/')) {
      throw new Error('La evidencia debe ser una imagen válida.')
    }
    if (sizeBytes > MAX_COMPRESSED_IMAGE_BYTES) {
      throw new Error('La imagen excede el tamaño máximo permitido (450 KB).')
    }
    if ((params.existingCountForEntry ?? 0) >= MAX_IMAGES_PER_ENTRY) {
      throw new Error(`Máximo ${MAX_IMAGES_PER_ENTRY} imágenes por registro de Bitácora.`)
    }

    const driver = getDriver()
    let existingAll: ProjectEvidenceBackupBlob[] = []
    try {
      existingAll = await driver.getAll()
    } catch (err) {
      if (isQuotaError(err)) {
        throw new Error(
          'Almacenamiento insuficiente en el dispositivo para guardar la evidencia.',
        )
      }
      throw new Error('No se pudo acceder al almacenamiento de evidencias (IndexedDB).')
    }

    const totalBytes = existingAll.reduce((acc, item) => acc + (item.sizeBytes || 0), 0)
    if (existingAll.length >= MAX_TOTAL_EVIDENCE_IMAGES) {
      throw new Error(
        `Se alcanzó el límite máximo de ${MAX_TOTAL_EVIDENCE_IMAGES} imágenes almacenadas. Elimina evidencias antiguas antes de agregar más.`,
      )
    }
    if (totalBytes + sizeBytes > MAX_TOTAL_EVIDENCE_BYTES) {
      throw new Error(
        'Se alcanzó el límite de 25 MB para evidencias. Libera espacio eliminando capturas antiguas.',
      )
    }

    const nowIso = new Date().toISOString()
    const id = params.id ?? createEvidenceId()
    const record: ProjectEvidenceBackupBlob = {
      id,
      entryId: params.entryId,
      projectId: params.projectId,
      fileName: params.fileName.trim() || 'evidencia.jpg',
      mimeType: params.mimeType,
      sizeBytes,
      width: params.width,
      height: params.height,
      dataUrl: params.dataUrl,
      createdAt: nowIso,
    }

    try {
      await driver.put(record)
    } catch (err) {
      if (isQuotaError(err)) {
        throw new Error(
          'Espacio insuficiente en el dispositivo (cuota de IndexedDB agotada). El texto del registro se conserva intacto.',
        )
      }
      throw new Error('No se pudo guardar la imagen de evidencia en este dispositivo.')
    }

    const meta: ProjectLogAttachmentMeta = {
      id,
      kind: 'image',
      fileName: record.fileName,
      mimeType: record.mimeType,
      sizeBytes: record.sizeBytes,
      width: record.width,
      height: record.height,
      caption: params.caption?.trim() || undefined,
      createdAt: nowIso,
    }

    return { meta, record }
  },

  async saveImageFile(params: {
    file: File
    entryId: string
    projectId: string
    caption?: string
    existingCountForEntry?: number
  }): Promise<{ meta: ProjectLogAttachmentMeta; record: ProjectEvidenceBackupBlob }> {
    const compressed = await compressImageFile(params.file)
    return this.savePreparedImage({
      entryId: params.entryId,
      projectId: params.projectId,
      fileName: params.file.name,
      mimeType: compressed.mimeType,
      dataUrl: compressed.dataUrl,
      width: compressed.width,
      height: compressed.height,
      caption: params.caption,
      existingCountForEntry: params.existingCountForEntry,
    })
  },

  async getImage(id: string): Promise<ProjectEvidenceBackupBlob | null> {
    try {
      return await getDriver().get(id)
    } catch {
      return null
    }
  },

  async getImagesByIds(ids: string[]): Promise<Record<string, ProjectEvidenceBackupBlob>> {
    const out: Record<string, ProjectEvidenceBackupBlob> = {}
    if (ids.length === 0) return out
    const driver = getDriver()
    for (const id of ids) {
      try {
        const rec = await driver.get(id)
        if (rec) out[id] = rec
      } catch {
        // Ignorar fallos individuales de lectura
      }
    }
    return out
  },

  async deleteImage(id: string): Promise<void> {
    try {
      await getDriver().delete(id)
    } catch {
      // Ignorar si ya no existía
    }
  },

  /**
   * Exporta todas las evidencias (o solo las de un subconjunto de IDs) para incluirlas en respaldos JSON.
   */
  async exportEvidenceBlobs(filterIds?: Set<string>): Promise<ProjectEvidenceBackupBlob[]> {
    try {
      const all = await getDriver().getAll()
      if (!filterIds) return all
      return all.filter((item) => filterIds.has(item.id))
    } catch {
      return []
    }
  },

  /**
   * Lee todas las evidencias en modo estricto (propaga error si IndexedDB falla).
   * Usado antes de una importación para garantizar instantánea fiel.
   */
  async getAllEvidenceBlobsStrict(): Promise<ProjectEvidenceBackupBlob[]> {
    const all = await getDriver().getAll()
    return Array.isArray(all) ? all : []
  },

  /**
   * Guarda de forma persistente la instantánea temporal de recuperación en IndexedDB v2
   * y verifica lectura posterior (operationId y phase) antes de darla por confirmada.
   */
  async saveRecoverySnapshot(snapshot: ImportRecoverySnapshot): Promise<void> {
    await driverPutRecovery(snapshot)
    const verified = await driverGetRecovery(snapshot.id)
    if (
      !verified ||
      verified.operationId !== snapshot.operationId ||
      verified.phase !== snapshot.phase
    ) {
      throw new Error(
        `No se pudo verificar el guardado persistente de la instantánea temporal de recuperación (fase: ${snapshot.phase}).`,
      )
    }
  },

  async getRecoverySnapshot(
    id: string = ACTIVE_IMPORT_RECOVERY_ID,
  ): Promise<ImportRecoverySnapshot | null> {
    return driverGetRecovery(id)
  },

  async deleteRecoverySnapshot(id: string = ACTIVE_IMPORT_RECOVERY_ID): Promise<void> {
    await driverDeleteRecovery(id)
    const remaining = await driverGetRecovery(id)
    if (remaining !== null) {
      throw new Error(
        'No se pudo confirmar la eliminación de la instantánea temporal de recuperación en IndexedDB.',
      )
    }
  },

  /**
   * Restaura evidencias desde un respaldo JSON sin borrar previamente las imágenes existentes:
   * 1) Escribe todas las imágenes entrantes (deduplicadas por ID).
   * 2) Verifica que TODAS las imágenes entrantes existan y coincidan en IndexedDB.
   * 3) Solo tras confirmar verificación, elimina evidencias obsoletas en modo `replace`.
   */
  async importEvidenceBlobs(
    blobs: ProjectEvidenceBackupBlob[],
    strategy: 'merge' | 'replace',
    options?: {
      previousBlobs?: ProjectEvidenceBackupBlob[]
      onBeforePruneObsolete?: () => Promise<void>
    },
  ): Promise<{ imported: number; skippedDuplicates: number; prunedObsolete: number }> {
    const driver = getDriver()
    const existing = options?.previousBlobs ?? (await driver.getAll())
    const existingIds = new Set(existing.map((e) => e.id))

    const uniqueIncoming: ProjectEvidenceBackupBlob[] = []
    const incomingIdSet = new Set<string>()
    let skippedDuplicates = 0

    for (const blob of blobs) {
      if (incomingIdSet.has(blob.id)) {
        skippedDuplicates += 1
        continue
      }
      incomingIdSet.add(blob.id)
      uniqueIncoming.push(blob)
    }

    let imported = 0
    const writtenOrRequiredBlobs: ProjectEvidenceBackupBlob[] = []

    // Paso 1: Escribir sin vaciar previamente las evidencias existentes
    for (const blob of uniqueIncoming) {
      if (strategy === 'merge' && existingIds.has(blob.id)) {
        skippedDuplicates += 1
        writtenOrRequiredBlobs.push(blob)
        continue
      }

      await driver.put(blob)
      existingIds.add(blob.id)
      imported += 1
      writtenOrRequiredBlobs.push(blob)
    }

    // Paso 2: Verificar que TODAS las imágenes entrantes quedaron persistidas y son legibles
    for (const blob of writtenOrRequiredBlobs) {
      const stored = await driver.get(blob.id)
      if (!stored || stored.id !== blob.id) {
        throw new Error(
          `Verificación fallida: la evidencia "${blob.fileName}" (${blob.id}) no quedó almacenada en IndexedDB.`,
        )
      }
      if (
        (strategy === 'replace' || !existing.some((prev) => prev.id === blob.id)) &&
        stored.dataUrl !== blob.dataUrl
      ) {
        throw new Error(
          `Verificación fallida: la evidencia "${blob.fileName}" (${blob.id}) presenta contenido distinto al esperado.`,
        )
      }
    }

    // Paso 3: Solo después de verificar todas las entrantes, eliminar obsoletas en modo replace
    let prunedObsolete = 0
    if (strategy === 'replace') {
      if (options?.onBeforePruneObsolete) {
        await options.onBeforePruneObsolete()
      }
      const currentAll = await driver.getAll()
      for (const item of currentAll) {
        if (!incomingIdSet.has(item.id)) {
          await driver.delete(item.id)
          prunedObsolete += 1
        }
      }
    }

    return { imported, skippedDuplicates, prunedObsolete }
  },

  /**
   * Restaura IndexedDB al estado exacto de `previousBlobs` durante un rollback o recuperación.
   * No usa clear() previo destructivo: primero reescribe y verifica todas las evidencias previas,
   * y solo entonces elimina las imágenes sobrantes introducidas durante la importación fallida.
   */
  async restoreEvidenceSnapshot(previousBlobs: ProjectEvidenceBackupBlob[]): Promise<number> {
    const driver = getDriver()
    const prevIds = new Set(previousBlobs.map((b) => b.id))

    for (const blob of previousBlobs) {
      await driver.put(blob)
    }

    // Verificar que todas las evidencias previas estén presentes y fieles
    for (const blob of previousBlobs) {
      const stored = await driver.get(blob.id)
      if (!stored || stored.id !== blob.id || stored.dataUrl !== blob.dataUrl) {
        throw new Error(
          `No se pudo verificar la restauración de la evidencia previa "${blob.fileName}" (${blob.id}).`,
        )
      }
    }

    // Eliminar únicamente evidencias nuevas sobrantes que no existían antes de la importación
    const currentAll = await driver.getAll()
    for (const item of currentAll) {
      if (!prevIds.has(item.id)) {
        await driver.delete(item.id)
      }
    }

    return previousBlobs.length
  },

  /**
   * Adjunta una evidencia ya preparada y garantiza limpieza automática en IndexedDB
   * si falla el guardado de metadatos en localStorage (onAttach).
   */
  async attachPreparedEvidenceWithRollback<TResult>(params: {
    id?: string
    entryId: string
    projectId: string
    fileName: string
    mimeType: string
    dataUrl: string
    width?: number
    height?: number
    caption?: string
    existingCountForEntry?: number
    onAttach: (meta: ProjectLogAttachmentMeta) => TResult | null
  }): Promise<{ meta: ProjectLogAttachmentMeta; record: ProjectEvidenceBackupBlob; attached: TResult }> {
    const { meta, record } = await this.savePreparedImage(params)
    try {
      const attached = params.onAttach(meta)
      if (attached === null || attached === undefined) {
        await this.deleteImage(record.id)
        throw new Error('No se pudo vincular la evidencia al registro de Bitácora.')
      }
      return { meta, record, attached }
    } catch (err) {
      await this.deleteImage(record.id)
      throw err
    }
  },

  async attachImageFileWithRollback<TResult>(params: {
    file: File
    entryId: string
    projectId: string
    caption?: string
    existingCountForEntry?: number
    onAttach: (meta: ProjectLogAttachmentMeta) => TResult | null
  }): Promise<{ meta: ProjectLogAttachmentMeta; record: ProjectEvidenceBackupBlob; attached: TResult }> {
    const compressed = await compressImageFile(params.file)
    return this.attachPreparedEvidenceWithRollback({
      entryId: params.entryId,
      projectId: params.projectId,
      fileName: params.file.name,
      mimeType: compressed.mimeType,
      dataUrl: compressed.dataUrl,
      width: compressed.width,
      height: compressed.height,
      caption: params.caption,
      existingCountForEntry: params.existingCountForEntry,
      onAttach: params.onAttach,
    })
  },

  /**
   * Recolecta centralizadamente todos los IDs de evidencias protegidos que NO pueden eliminarse:
   * - Registros activos, archivados y eliminados lógicamente recuperables en localStorage
   * - Respaldo previo automático en localStorage (agenda_agentx_pre_import_backup_v1)
   * - Instantánea temporal de recuperación activa en IndexedDB
   * - Referencias adicionales proporcionadas por quien invoca
   */
  async collectProtectedEvidenceIds(extraReferencedIds?: Iterable<string>): Promise<{
    protectedIds: Set<string>
    hasActiveRecoverySnapshot: boolean
  }> {
    const protectedIds = new Set<string>()
    if (extraReferencedIds) {
      for (const id of extraReferencedIds) {
        if (typeof id === 'string' && id.trim().length > 0) {
          protectedIds.add(id.trim())
        }
      }
    }

    let abortCleanup = false

    // 1. Todos los registros de Bitácora en localStorage (activos + archivados + borrados lógicos)
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const rawLogs = window.localStorage.getItem(PROJECT_LOGS_KEY_REF)
        if (rawLogs) {
          extractAttachmentIdsFromLogsArray(JSON.parse(rawLogs), protectedIds)
        }
      } catch {
        // Si no podemos leer con certeza los registros locales, jamás purgar evidencias
        abortCleanup = true
      }

      // 2. Respaldo automático previo a importación en localStorage
      try {
        const rawPreBackup = window.localStorage.getItem(PRE_IMPORT_BACKUP_KEY_REF)
        extractEvidenceIdsFromPreImportBackupRaw(rawPreBackup, protectedIds)
      } catch {
        // Ignorar errores de parseo en respaldo previo auxiliar
      }
    }

    // 3. Instantánea temporal de recuperación en IndexedDB
    let hasActiveRecoverySnapshot = false
    try {
      const snapshot = await this.getRecoverySnapshot(ACTIVE_IMPORT_RECOVERY_ID)
      if (snapshot) {
        hasActiveRecoverySnapshot = true
        for (const blob of snapshot.previousEvidenceBlobs) {
          if (blob?.id) protectedIds.add(blob.id)
        }
        const snapLogsRaw = snapshot.localStorageSnapshot[PROJECT_LOGS_KEY_REF]
        if (snapLogsRaw) {
          try {
            extractAttachmentIdsFromLogsArray(JSON.parse(snapLogsRaw), protectedIds)
          } catch {
            // Ignorar si no es JSON
          }
        }
      }
    } catch {
      // Si no se puede consultar el store de recuperación, tratar de forma conservadora
      hasActiveRecoverySnapshot = true
    }

    return { protectedIds, hasActiveRecoverySnapshot: hasActiveRecoverySnapshot || abortCleanup }
  },

  /**
   * Limpia únicamente evidencias verdaderamente huérfanas.
   * Nunca confía únicamente en `referencedIds`: siempre aplica la protección centralizada
   * (activos, archivados, eliminados lógicamente, respaldo previo y respaldo temporal de recuperación).
   * Además aborta sin borrar nada si existe una operación de importación/recuperación pendiente.
   */
  async cleanupOrphanedEvidence(referencedIds?: Set<string>): Promise<number> {
    try {
      const { protectedIds, hasActiveRecoverySnapshot } =
        await this.collectProtectedEvidenceIds(referencedIds)

      // Nunca purgar mientras exista una instantánea temporal de recuperación activa
      if (hasActiveRecoverySnapshot) {
        return 0
      }

      const driver = getDriver()
      const all = await driver.getAll()
      let removed = 0
      for (const item of all) {
        if (!protectedIds.has(item.id)) {
          await driver.delete(item.id)
          removed += 1
        }
      }
      return removed
    } catch {
      return 0
    }
  },
}
