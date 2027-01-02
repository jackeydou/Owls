import { useAppStore } from '../app/store'
import { useFleetStore } from '../remote/fleet'
import { useRemoteStore } from '../remote/store'
import { viewingDevice } from '../remote/viewing'
import { useRouterStore } from './store'

/** Moves the window to a device (null is this Mac) unless it already shows it. */
async function viewOwner(owner: string | null): Promise<void> {
  if (viewingDevice() !== owner) await useAppStore.getState().viewDevice(owner)
}

/**
 * Opens a worker in its thread, with its conversation beside it, on the device that runs it
 * (null is this Mac). The worker's panel reads the conversation when it opens. A device that
 * is offline cannot show its thread, so the worker opens beside whatever the window shows,
 * as last known.
 */
export async function openWorker(
  target: { workerId: string; routerId: string },
  owner: string | null
): Promise<void> {
  const { workerId, routerId } = target
  const online =
    owner === null ||
    useRemoteStore
      .getState()
      .overview?.devices.some((d) => d.deviceId === owner && d.status === 'online')
  if (!online) {
    useRouterStore.getState().showPanel({ kind: 'worker', workerId, device: owner })
    return
  }
  await viewOwner(owner)
  // Another switch won while this one loaded.
  if (viewingDevice() !== owner) return
  const worker = useRouterStore.getState().workers.find((w) => w.id === workerId)
  if (!worker) {
    // The device dropped off before its threads arrived; the fleet may still know the worker.
    const known = owner && useFleetStore.getState().remote[owner]?.workers
    if (known && known.some((w) => w.id === workerId))
      useRouterStore.getState().showPanel({ kind: 'worker', workerId, device: owner })
    return
  }
  if (worker.status === 'removed') return
  useAppStore.getState().showThread(routerId)
  useRouterStore.getState().showPanel({ kind: 'worker', workerId })
}

/** Opens a thread on the device that holds it. */
export async function openThread(routerId: string, owner: string | null): Promise<void> {
  await viewOwner(owner)
  if (viewingDevice() === owner) useAppStore.getState().showThread(routerId)
}
