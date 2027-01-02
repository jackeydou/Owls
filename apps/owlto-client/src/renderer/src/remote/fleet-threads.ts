import type { AppEvent, AppSnapshot, Project, Router } from '@owlto/sdk/shared/app'
import type { AssistantIdentity } from '@owlto/sdk/shared/assistant'
import type { PeerAskSummary } from '@owlto/sdk/shared/peers'
import type { RouterWorker } from '@owlto/sdk/shared/router'

/**
 * Every device's threads at once, for the merged thread list and the Overview: this Mac's and
 * those of each paired device it drives. It keeps threads and workers, loaded from each
 * device's snapshot and kept current by its events, whichever device the window shows.
 * Projects come from the snapshot, and from the app store while the window shows the device.
 */
export type DeviceThreads = {
  routers: Router[]
  workers: RouterWorker[]
  projects: Project[]
  /** The device's open and recent asks with linked Macs; empty from a host that predates them. */
  asks: PeerAskSummary[]
  /**
   * Whether the device has General, its one conversation: true since the two thread modes
   * merged. False from an older host that lists only threads, all of them the user's own.
   * This Mac always has General.
   */
  singleThread: boolean
  /** Whether the device hides its Threads section; false from an older host. */
  hideThreads: boolean
  /** The device's assistant; null from a host that predates assistants. */
  assistant: AssistantIdentity | null
}

const newerThread = (list: Router[], next: Router): Router[] => {
  const current = list.find((x) => x.id === next.id)
  if (current && current.rev > next.rev) return list
  return [next, ...list.filter((x) => x.id !== next.id)]
}
const newerWorker = (list: RouterWorker[], next: RouterWorker): RouterWorker[] => {
  const current = list.find((x) => x.id === next.id)
  if (current && current.updatedAt > next.updatedAt) return list
  return [next, ...list.filter((x) => x.id !== next.id)]
}

/** Applies one event to a device's threads; events that do not touch threads leave it as is. */
export function applyFleetEvent(threads: DeviceThreads, event: AppEvent): DeviceThreads {
  if (event.type === 'router')
    return { ...threads, routers: newerThread(threads.routers, event.router) }
  if (event.type === 'worker')
    return { ...threads, workers: newerWorker(threads.workers, event.worker) }
  if (event.type === 'conversation-mode') {
    // An older host sends only its mode.
    const hideThreads = event.hideThreads ?? false
    return threads.singleThread === event.singleThread && threads.hideThreads === hideThreads
      ? threads
      : { ...threads, singleThread: event.singleThread, hideThreads }
  }
  if (event.type === 'assistant') return { ...threads, assistant: event.assistant }
  if (event.type === 'thread-removed')
    return {
      ...threads,
      routers: threads.routers.filter((r) => r.id !== event.routerId),
      workers: threads.workers.filter((w) => !event.workerIds.includes(w.id))
    }
  return threads
}

export function fromSnapshot(
  snapshot: Pick<AppSnapshot, 'routers' | 'workers' | 'projects' | 'assistant'> & {
    singleThread?: boolean
    hideThreads?: boolean
  }
): DeviceThreads {
  return {
    routers: snapshot.routers,
    workers: snapshot.workers,
    projects: snapshot.projects,
    asks: [],
    singleThread: snapshot.singleThread ?? false,
    hideThreads: snapshot.hideThreads ?? false,
    assistant: snapshot.assistant ?? null
  }
}

/**
 * A loaded snapshot with the events that came in while it was on its way. A snapshot can be
 * older than an event that overtook it, and that event may be the worker's last one, such as
 * its final report; dropping it would leave the worker in its old state until it changes again.
 * Each event is still checked against the snapshot, so an older one never wins.
 */
export function replayEvents(threads: DeviceThreads, events: readonly AppEvent[]): DeviceThreads {
  return events.reduce(applyFleetEvent, threads)
}
