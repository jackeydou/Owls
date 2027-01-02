import type { OpenWorkerTarget } from '@owlto/sdk/shared/app'
import { useEffect, useState } from 'react'
import { useAppStore } from '../app/store'
import { openWorker } from './open-worker'

/** Notifications come from this Mac's workers. */
async function open({ workerId, routerId }: OpenWorkerTarget) {
  if (workerId && routerId) await openWorker({ workerId, routerId }, null)
}

/**
 * Opens the worker whose request notification the user clicked. A click can
 * arrive before the app has loaded, when it made the window again, so it waits.
 */
export function OpenWorkerFromNotification() {
  const loaded = useAppStore((s) => s.loaded)
  const [waiting, setWaiting] = useState<OpenWorkerTarget | null>(null)
  useEffect(() => window.owlto.onOpenWorker(setWaiting), [])
  useEffect(() => {
    if (!loaded || !waiting) return
    void open(waiting)
    setWaiting(null)
  }, [loaded, waiting])
  return null
}
