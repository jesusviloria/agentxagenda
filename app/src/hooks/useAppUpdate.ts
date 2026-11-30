import { useCallback, useEffect, useState } from 'react'
import { registerServiceWorker } from '../services/pwa'
import type { ServiceWorkerUpdateHandle } from '../services/pwa'

export function useAppUpdate() {
  const [updateHandle, setUpdateHandle] = useState<ServiceWorkerUpdateHandle | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    return registerServiceWorker((handle) => {
      setUpdateHandle(handle)
      setDismissed(false)
    })
  }, [])

  const applyUpdate = useCallback(() => {
    updateHandle?.applyUpdate()
  }, [updateHandle])

  const dismissUpdate = useCallback(() => {
    setDismissed(true)
  }, [])

  return {
    hasUpdate: Boolean(updateHandle) && !dismissed,
    applyUpdate,
    dismissUpdate,
  }
}
