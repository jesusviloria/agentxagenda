export interface ServiceWorkerUpdateHandle {
  applyUpdate: () => void
  checkForUpdates: () => void
}

export function registerServiceWorker(
  onUpdateAvailable: (handle: ServiceWorkerUpdateHandle) => void,
): () => void {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) {
    return () => {}
  }

  let registrationRef: ServiceWorkerRegistration | null = null
  let isReloading = false
  const hadController = Boolean(navigator.serviceWorker.controller)

  const notifyWaitingWorker = (registration: ServiceWorkerRegistration) => {
    if (!registration.waiting) return
    onUpdateAvailable({
      applyUpdate: () => {
        registration.waiting?.postMessage({ type: 'SKIP_WAITING' })
      },
      checkForUpdates: () => {
        void registration.update().catch(() => {})
      },
    })
  }

  const handleControllerChange = () => {
    // En la primera instalación el SW toma control sin forzar recarga brusca;
    // solo recargamos cuando se aplica una actualización sobre un SW anterior.
    if (!hadController || isReloading) return
    isReloading = true
    window.location.reload()
  }

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible' && navigator.onLine) {
      void registrationRef?.update().catch(() => {})
    }
  }

  const handleOnline = () => {
    void registrationRef?.update().catch(() => {})
  }

  navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('online', handleOnline)

  void navigator.serviceWorker
    .register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .then((registration) => {
      registrationRef = registration

      if (registration.waiting && navigator.serviceWorker.controller) {
        notifyWaitingWorker(registration)
      }

      registration.addEventListener('updatefound', () => {
        const installing = registration.installing
        if (!installing) return

        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            notifyWaitingWorker(registration)
          }
        })
      })
    })
    .catch((error) => {
      console.warn('[Agenda AGENTX] No se pudo registrar el Service Worker:', error)
    })

  return () => {
    navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange)
    document.removeEventListener('visibilitychange', handleVisibilityChange)
    window.removeEventListener('online', handleOnline)
  }
}
