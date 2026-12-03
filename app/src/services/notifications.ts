import type {
  CalendarEventItem,
  QueuedReminderOperation,
  TaskDisplayItem,
  TaskItem,
} from '../types/agenda'
import { formatTime12h } from '../utils/dateTime'
import { agendaStorage } from './storage'

export type PushPermissionState = 'unsupported' | 'default' | 'granted' | 'denied'

export interface PushEnvironmentStatus {
  supabaseUrl: string
  supabaseAnonKey: string
  vapidPublicKey: string
  stableOrigin: string
  currentOrigin: string
  isTemporaryTunnel: boolean
  isBackendConfigured: boolean
  isStableOriginReady: boolean
  isPushApiSupported: boolean
  permission: PushPermissionState
}

export function getPushEnvironmentStatus(): PushEnvironmentStatus {
  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? ''
  const supabaseAnonKey =
    (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? ''
  const vapidPublicKey =
    (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() ?? ''
  const stableOrigin = (import.meta.env.VITE_APP_STABLE_URL as string | undefined)?.trim() ?? ''

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : ''
  const hostname = typeof window !== 'undefined' ? window.location.hostname : ''

  const isTemporaryTunnel =
    hostname.endsWith('.trycloudflare.com') ||
    hostname.endsWith('.ngrok-free.app') ||
    hostname.endsWith('.ngrok.io') ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1'

  const isBackendConfigured = Boolean(supabaseUrl && supabaseAnonKey && vapidPublicKey)
  const isStableOriginReady = Boolean(
    stableOrigin && !isTemporaryTunnel && currentOrigin === stableOrigin.replace(/\/$/, ''),
  )

  const isPushApiSupported =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window

  const permission: PushPermissionState = !isPushApiSupported
    ? 'unsupported'
    : (Notification.permission as PushPermissionState)

  return {
    supabaseUrl,
    supabaseAnonKey,
    vapidPublicKey,
    stableOrigin,
    currentOrigin,
    isTemporaryTunnel,
    isBackendConfigured,
    isStableOriginReady,
    isPushApiSupported,
    permission,
  }
}

export const REMINDER_PAST_GRACE_MS = 2 * 60_000
export const REMINDER_DELIVERY_WINDOW_MS = 15 * 60_000
const REMINDER_QUEUE_RETENTION_MS = 24 * 60 * 60_000

export function computeBogotaScheduledIso(
  dateKey: string,
  timeHHMM: string,
  leadMinutes: number,
): string | null {
  const isoBogota = `${dateKey}T${timeHHMM}:00-05:00`
  const baseMs = Date.parse(isoBogota)
  if (Number.isNaN(baseMs)) return null
  const scheduledMs = baseMs - Math.max(0, leadMinutes) * 60_000
  return new Date(scheduledMs).toISOString()
}

export function isReminderStillActionable(
  scheduledForIso: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!scheduledForIso) return false
  const scheduledMs = Date.parse(scheduledForIso)
  if (Number.isNaN(scheduledMs)) return false
  return scheduledMs >= nowMs - REMINDER_PAST_GRACE_MS
}

export function buildEventReminderOp(
  event: CalendarEventItem,
  action: 'upsert' | 'cancel',
  nowMs: number = Date.now(),
): QueuedReminderOperation {
  const idempotencyKey = `event:${event.id}`
  const targetUrl = `/?open=event&id=${encodeURIComponent(event.id)}&date=${encodeURIComponent(event.date)}`

  if (
    action === 'cancel' ||
    event.deletedAt ||
    event.reminderMinutesBefore === undefined ||
    event.reminderMinutesBefore === null
  ) {
    return {
      idempotencyKey,
      action: 'cancel',
      itemType: 'event',
      itemId: event.id,
      title: event.title,
      body: '',
      targetUrl,
      updatedAt: new Date(nowMs).toISOString(),
      synced: false,
    }
  }

  const scheduledForIso = computeBogotaScheduledIso(
    event.date,
    event.startTime,
    event.reminderMinutesBefore,
  )

  if (!isReminderStillActionable(scheduledForIso, nowMs)) {
    return {
      idempotencyKey,
      action: 'cancel',
      itemType: 'event',
      itemId: event.id,
      title: event.title,
      body: '',
      targetUrl,
      updatedAt: new Date(nowMs).toISOString(),
      synced: false,
    }
  }

  return {
    idempotencyKey,
    action: 'upsert',
    itemType: 'event',
    itemId: event.id,
    title: event.title,
    body: `${formatTime12h(event.startTime)} – ${formatTime12h(event.endTime)}${event.notes ? ` · ${event.notes}` : ''}`,
    scheduledForIso: scheduledForIso ?? undefined,
    targetUrl,
    updatedAt: new Date(nowMs).toISOString(),
    synced: false,
  }
}

export function buildTaskReminderOp(
  task: TaskItem | TaskDisplayItem,
  action: 'upsert' | 'cancel',
  nowMs: number = Date.now(),
): QueuedReminderOperation {
  const isOccurrence = Boolean(task.parentTaskId && task.occurrenceDate)
  const idempotencyKey = isOccurrence
    ? `task:${task.parentTaskId}:${task.occurrenceDate}`
    : `task:${task.id}`
  const hasDateAndTime = Boolean(task.dueDate && task.dueTime)
  const hasLead =
    task.reminderMinutesBefore !== undefined && task.reminderMinutesBefore !== null
  const targetUrl = task.dueDate
    ? `/?open=task&id=${encodeURIComponent(task.id)}&date=${encodeURIComponent(task.dueDate)}`
    : `/?open=task&id=${encodeURIComponent(task.id)}`

  if (action === 'cancel' || task.completed || task.deletedAt || !hasDateAndTime || !hasLead) {
    return {
      idempotencyKey,
      action: 'cancel',
      itemType: 'task',
      itemId: task.id,
      title: task.title,
      body: '',
      targetUrl,
      updatedAt: new Date(nowMs).toISOString(),
      synced: false,
    }
  }

  const scheduledForIso = computeBogotaScheduledIso(
    task.dueDate!,
    task.dueTime!,
    task.reminderMinutesBefore!,
  )

  if (!isReminderStillActionable(scheduledForIso, nowMs)) {
    return {
      idempotencyKey,
      action: 'cancel',
      itemType: 'task',
      itemId: task.id,
      title: task.title,
      body: '',
      targetUrl,
      updatedAt: new Date(nowMs).toISOString(),
      synced: false,
    }
  }

  return {
    idempotencyKey,
    action: 'upsert',
    itemType: 'task',
    itemId: task.id,
    title: `Tarea: ${task.title}`,
    body: `Programada para las ${formatTime12h(task.dueTime!)}`,
    scheduledForIso: scheduledForIso ?? undefined,
    targetUrl,
    updatedAt: new Date(nowMs).toISOString(),
    synced: false,
  }
}

export interface EnqueueReminderOptions {
  forceCancelIfMissing?: boolean
  nowMs?: number
}

export function mergeReminderOperationsIntoQueue(
  currentQueue: QueuedReminderOperation[],
  ops: QueuedReminderOperation[],
  options: EnqueueReminderOptions = {},
): QueuedReminderOperation[] {
  const nowMs = options.nowMs ?? Date.now()
  const forceCancelIfMissing = Boolean(options.forceCancelIfMissing)

  let next = currentQueue.filter((item) => {
    // Limpiar de la cola local recordatorios antiguos ya sincronizados (> 24 h pasados)
    if (item.synced && item.action === 'upsert' && item.scheduledForIso) {
      const ms = Date.parse(item.scheduledForIso)
      if (!Number.isNaN(ms) && ms < nowMs - REMINDER_QUEUE_RETENTION_MS) {
        return false
      }
    }
    return true
  })

  for (const op of ops) {
    const existing = next.find((item) => item.idempotencyKey === op.idempotencyKey)

    // Si ya existe en cola sincronizado exactamente igual, NO volver a marcarlo como pendiente
    if (
      existing &&
      existing.synced &&
      existing.action === 'upsert' &&
      op.action === 'upsert' &&
      existing.scheduledForIso === op.scheduledForIso &&
      existing.title === op.title &&
      existing.body === op.body &&
      existing.targetUrl === op.targetUrl
    ) {
      continue
    }

    const filtered = next.filter((item) => item.idempotencyKey !== op.idempotencyKey)

    if (op.action === 'cancel' && !existing && !forceCancelIfMissing) {
      next = filtered
      continue
    }

    next = [op, ...filtered]
  }

  return next
}

export function enqueueReminderOperations(
  ops: QueuedReminderOperation[],
  options: EnqueueReminderOptions = {},
): QueuedReminderOperation[] {
  const current = agendaStorage.loadReminderQueue()
  if (ops.length === 0) return current

  const next = mergeReminderOperationsIntoQueue(current, ops, options)
  agendaStorage.saveReminderQueue(next)
  return next
}

export function enqueueReminderOperation(
  op: QueuedReminderOperation,
  options: EnqueueReminderOptions = {},
): QueuedReminderOperation[] {
  return enqueueReminderOperations([op], options)
}

export function preparePendingReminderBatch(
  queue: QueuedReminderOperation[],
  nowMs: number = Date.now(),
): {
  toSend: QueuedReminderOperation[]
  expiredUpsertKeys: Set<string>
} {
  const toSend: QueuedReminderOperation[] = []
  const expiredUpsertKeys = new Set<string>()

  for (const item of queue) {
    if (item.synced) continue
    if (item.action === 'upsert' && !isReminderStillActionable(item.scheduledForIso, nowMs)) {
      // Un recordatorio creado offline cuya hora ya expiró no debe dispararse tarde al volver internet
      expiredUpsertKeys.add(item.idempotencyKey)
      continue
    }
    toSend.push(item)
  }

  return { toSend, expiredUpsertKeys }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const buffer = new ArrayBuffer(rawData.length)
  const outputArray = new Uint8Array(buffer)
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

export interface PushActionResult {
  ok: boolean
  message: string
}

/**
 * Sincroniza la cola local de recordatorios cuando hay conexión, backend configurado
 * y un token JWT de sesión autenticada de Supabase.
 */
export async function syncReminderQueueWithBackend(
  accessToken?: string,
): Promise<{ syncedCount: number }> {
  const env = getPushEnvironmentStatus()
  if (
    !navigator.onLine ||
    !env.isBackendConfigured ||
    !env.isStableOriginReady ||
    !accessToken
  ) {
    return { syncedCount: 0 }
  }

  const queue = agendaStorage.loadReminderQueue()
  const { toSend, expiredUpsertKeys } = preparePendingReminderBatch(queue)

  if (expiredUpsertKeys.size > 0 && toSend.length === 0) {
    const cleaned = queue.filter((item) => !expiredUpsertKeys.has(item.idempotencyKey))
    agendaStorage.saveReminderQueue(cleaned)
    return { syncedCount: 0 }
  }

  if (toSend.length === 0) return { syncedCount: 0 }

  try {
    const response = await fetch(`${env.supabaseUrl}/functions/v1/reminders-sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: env.supabaseAnonKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ operations: toSend }),
    })

    if (!response.ok) return { syncedCount: 0 }

    const syncedUpdatedAtByKey = new Map(
      toSend.map((item) => [item.idempotencyKey, item.updatedAt]),
    )
    const latestQueue = agendaStorage.loadReminderQueue()
    const nextQueue = latestQueue
      .filter((item) => !expiredUpsertKeys.has(item.idempotencyKey))
      .map((item) =>
        syncedUpdatedAtByKey.get(item.idempotencyKey) === item.updatedAt
          ? { ...item, synced: true }
          : item,
      )
      .filter((item) => !(item.action === 'cancel' && item.synced))

    agendaStorage.saveReminderQueue(nextQueue)
    return { syncedCount: toSend.length }
  } catch {
    return { syncedCount: 0 }
  }
}

/**
 * Solicita permiso y registra la suscripción Web Push SOLO por acción explícita del usuario
 * y únicamente cuando existe URL estable de producción + configuración de Supabase.
 */
export async function activateWebPushSubscription(
  accessToken?: string,
): Promise<PushActionResult> {
  const env = getPushEnvironmentStatus()

  if (!env.isPushApiSupported) {
    return {
      ok: false,
      message:
        'Este navegador no soporta Web Push. En iPhone debes instalar AGENTX en la pantalla de inicio (iOS 16.4+).',
    }
  }

  if (env.isTemporaryTunnel || !env.isStableOriginReady) {
    return {
      ok: false,
      message:
        'Aún estás en una URL temporal. Configura la URL estable de producción antes de activar suscripciones push definitivas para no perderlas al cambiar de origen.',
    }
  }

  if (!env.isBackendConfigured) {
    return {
      ok: false,
      message:
        'Falta configurar VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY y VITE_VAPID_PUBLIC_KEY en producción.',
    }
  }

  if (!accessToken) {
    return {
      ok: false,
      message: 'Inicia sesión con tu cuenta de Supabase para registrar notificaciones de forma segura.',
    }
  }

  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    return {
      ok: false,
      message:
        permission === 'denied'
          ? 'Permiso de notificaciones denegado. Puedes habilitarlo desde los ajustes de tu dispositivo.'
          : 'No se concedió el permiso de notificaciones.',
    }
  }

  const registration = await navigator.serviceWorker.ready
  let subscription = await registration.pushManager.getSubscription()
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(env.vapidPublicKey),
    })
  }

  const json = subscription.toJSON()
  const response = await fetch(`${env.supabaseUrl}/functions/v1/push-subscriptions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: env.supabaseAnonKey,
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: json.keys,
      appOrigin: window.location.origin,
      userAgent: navigator.userAgent,
    }),
  })

  if (!response.ok) {
    return {
      ok: false,
      message: 'No se pudo registrar la suscripción en Supabase.',
    }
  }

  await syncReminderQueueWithBackend(accessToken)
  return { ok: true, message: 'Notificaciones push activadas correctamente.' }
}

export async function deactivateWebPushSubscription(
  accessToken?: string,
): Promise<PushActionResult> {
  const env = getPushEnvironmentStatus()
  if (!('serviceWorker' in navigator)) {
    return { ok: true, message: 'Notificaciones desactivadas en este dispositivo.' }
  }

  try {
    const registration = await navigator.serviceWorker.ready
    const subscription = await registration.pushManager.getSubscription()
    if (subscription) {
      const endpoint = subscription.endpoint
      await subscription.unsubscribe()

      if (env.isBackendConfigured && accessToken && navigator.onLine) {
        await fetch(`${env.supabaseUrl}/functions/v1/push-subscriptions`, {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            apikey: env.supabaseAnonKey,
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ endpoint }),
        })
      }
    }
    return { ok: true, message: 'Notificaciones desactivadas.' }
  } catch {
    return { ok: false, message: 'No se pudo desactivar la suscripción local.' }
  }
}

export async function sendTestPushNotification(accessToken?: string): Promise<PushActionResult> {
  const env = getPushEnvironmentStatus()

  if (env.isTemporaryTunnel || !env.isStableOriginReady || !env.isBackendConfigured) {
    return {
      ok: false,
      message:
        'La notificación push de prueba requiere la URL estable de producción y el backend de Supabase desplegado.',
    }
  }

  if (!accessToken) {
    return {
      ok: false,
      message: 'Se requiere una sesión autenticada para enviar una notificación de prueba.',
    }
  }

  const response = await fetch(`${env.supabaseUrl}/functions/v1/send-due-reminders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: env.supabaseAnonKey,
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ action: 'test' }),
  })

  if (!response.ok) {
    return { ok: false, message: 'No se pudo enviar la notificación de prueba.' }
  }

  return { ok: true, message: 'Notificación de prueba enviada.' }
}
