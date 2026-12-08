import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import type { AppEvent, AppSnapshot, Project, Router } from '../../../shared/app'
import type { PeerAskSummary } from '../../../shared/peers'
import type { RemoteOverview } from '../../../shared/remote'
import type { RouterWorker } from '../../../shared/router'
import { useAppStore } from '../app/store'
import { isWaitingOnUser, isWorking } from '../router/activity'
import { useRemoteRouterEnabled } from './enabled'
import { useRemoteStore, watchRemote } from './store'
import { viewingDevice } from './viewing'

/**
 * Every device's threads at once, for the merged thread list and the map: this Mac's and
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
}

type FleetState = {
  local: DeviceThreads | null
  /** Paired devices by id; a device that went offline keeps what was last known. */
  remote: Record<string, DeviceThreads>
}

export const useFleetStore = create<FleetState>(() => ({
  local: null,
  remote: {}
}))

/**
 * The devices the thread list and the map show, as saved in settings: null for all, else
 * device ids, this Mac by its own. A device no longer paired drops out; with none left, all show.
 */
export function useDeviceFilter(): string[] | null {
  const stored = useAppStore((s) => s.settings.layout.threadDevices)
  const overview = useRemoteStore((s) => s.overview)
  return useMemo(() => {
    if (!stored || !overview) return null
    const known = new Set([overview.deviceId, ...overview.devices.map((d) => d.deviceId)])
    const shown = stored.filter((id) => known.has(id))
    return shown.length ? shown : null
  }, [stored, overview])
}
/** Saves the devices the thread list and the map show: null or empty for all. */
export function setDeviceFilter(deviceIds: string[] | null): void {
  useAppStore.getState().setThreadDevices(deviceIds)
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
  if (event.type === 'thread-removed')
    return {
      ...threads,
      routers: threads.routers.filter((r) => r.id !== event.routerId),
      workers: threads.workers.filter((w) => !event.workerIds.includes(w.id))
    }
  return threads
}

function fromSnapshot(
  snapshot: Pick<AppSnapshot, 'routers' | 'workers' | 'projects'>
): DeviceThreads {
  return {
    routers: snapshot.routers,
    workers: snapshot.workers,
    projects: snapshot.projects,
    asks: []
  }
}

/**
 * Whether an event can mean a device's asks changed: every ask status change writes a peer
 * item to a thread, and the workers started for an ask arrive as new workers.
 */
export function touchesAsks(threads: DeviceThreads, event: AppEvent): boolean {
  if (event.type === 'thread-items') return event.items.some((x) => x.item.kind === 'peer')
  if (event.type === 'worker') return !threads.workers.some((w) => w.id === event.worker.id)
  return false
}
/** Coalesces a burst of ask-touching events into one reload per device. */
const ASK_RELOAD_MS = 400

/** What a thread shows in the list: running, waiting on the user, or quiet. */
export type FleetThreadState = 'run' | 'wait' | null
export function threadState(router: Router, workers: RouterWorker[]): FleetThreadState {
  const own = workers.filter((w) => w.routerId === router.id && w.status !== 'removed')
  if (own.some(isWaitingOnUser)) return 'wait'
  return router.status === 'running' || own.some(isWorking) ? 'run' : null
}

/** One thread in the merged list, with the device that runs it. */
export type FleetThread = {
  router: Router
  /** The device that runs the thread: null for this Mac, else a paired device's id. */
  owner: string | null
  state: FleetThreadState
}

/**
 * All devices' threads as one list. A thread can be known to several devices; the copy from
 * the device that runs it wins. Threads of a device this Mac does not drive stay with the
 * device they came from.
 */
export function mergeFleet(
  localId: string | null,
  local: DeviceThreads | null,
  remote: Record<string, DeviceThreads>
): FleetThread[] {
  const sources: { source: string | null; threads: DeviceThreads }[] = []
  if (local) sources.push({ source: null, threads: local })
  for (const deviceId of Object.keys(remote).sort())
    sources.push({ source: deviceId, threads: remote[deviceId] })
  const ownerOf = (router: Router, source: string | null): string | null => {
    if (router.deviceId === localId) return null
    if (router.deviceId in remote) return router.deviceId
    return source
  }
  const byId = new Map<string, FleetThread & { fromOwner: boolean }>()
  for (const { source, threads } of sources)
    for (const router of threads.routers) {
      const owner = ownerOf(router, source)
      const fromOwner = owner === source
      const known = byId.get(router.id)
      if (known && (known.fromOwner || !fromOwner)) continue
      byId.set(router.id, { router, owner, state: threadState(router, threads.workers), fromOwner })
    }
  return [...byId.values()].map(({ router, owner, state }) => ({ router, owner, state }))
}

/** The device ids the filter counts: this Mac's own id stands for `owner === null`. */
export function inFilter(filter: string[] | null, owner: string | null, localId: string | null) {
  if (!filter) return true
  return filter.includes(owner ?? localId ?? '')
}

/**
 * True when the window shows every device at once: Remote Router is on and a device is
 * paired. Keeps the remote overview and, in fleet mode, every device's threads current.
 */
export function useFleetMode(): boolean {
  const remoteRouter = useRemoteRouterEnabled()
  const paired = useRemoteStore((s) => (s.overview?.devices.length ?? 0) > 0)
  const fleet = remoteRouter && paired
  useEffect(() => watchRemote(), [])
  useEffect(() => (fleet ? watchFleet() : undefined), [fleet])
  return fleet
}

let watchers = 0
let stop: (() => void) | null = null

/**
 * Keeps the fleet current while something shows it. Loads this Mac's threads, and each paired
 * device's whenever it comes online, so events missed while it was away are caught up.
 */
export function watchFleet(): () => void {
  watchers++
  if (watchers === 1) stop = start()
  return () => {
    watchers--
    if (watchers === 0) {
      stop?.()
      stop = null
    }
  }
}

function start(): () => void {
  let closed = false
  const online = new Set<string>()
  const timers = new Map<string | null, ReturnType<typeof setTimeout>>()
  // `null` is this Mac. A host that predates asks fails the call and keeps none.
  const loadAsks = async (deviceId: string | null) => {
    const reply = deviceId
      ? await window.owlto.remote.call({ deviceId, method: 'peerAsks', params: undefined })
      : await window.owlto.remote.peerAsks()
    if (closed || !reply.ok) return
    const asks = reply.value
    useFleetStore.setState((state) => {
      if (!deviceId) return state.local ? { local: { ...state.local, asks } } : {}
      const threads = state.remote[deviceId]
      return threads ? { remote: { ...state.remote, [deviceId]: { ...threads, asks } } } : {}
    })
  }
  const reloadAsks = (deviceId: string | null) => {
    clearTimeout(timers.get(deviceId))
    timers.set(
      deviceId,
      setTimeout(() => {
        timers.delete(deviceId)
        void loadAsks(deviceId)
      }, ASK_RELOAD_MS)
    )
  }
  void window.owlto.snapshot().then((reply) => {
    if (closed || !reply.ok) return
    useFleetStore.setState({ local: fromSnapshot(reply.value) })
    void loadAsks(null)
  })
  const loadDevice = async (deviceId: string) => {
    const reply = await window.owlto.remote.call({
      deviceId,
      method: 'snapshot',
      params: undefined
    })
    if (closed || !reply.ok) return
    useFleetStore.setState((state) => ({
      remote: { ...state.remote, [deviceId]: fromSnapshot(reply.value) }
    }))
    void loadAsks(deviceId)
  }
  const sync = (overview: RemoteOverview | null) => {
    if (!overview) return
    const paired = new Set(overview.devices.map((d) => d.deviceId))
    for (const device of overview.devices) {
      if (device.status === 'online' && !online.has(device.deviceId))
        void loadDevice(device.deviceId)
      if (device.status === 'online') online.add(device.deviceId)
      else online.delete(device.deviceId)
    }
    const { remote } = useFleetStore.getState()
    if (Object.keys(remote).some((id) => !paired.has(id)))
      useFleetStore.setState({
        remote: Object.fromEntries(Object.entries(remote).filter(([id]) => paired.has(id)))
      })
  }
  sync(useRemoteStore.getState().overview)
  const offOverview = useRemoteStore.subscribe((state) => sync(state.overview))
  const offLocal = window.owlto.onEvent((event) => {
    const { local } = useFleetStore.getState()
    if (!local) return
    if (touchesAsks(local, event)) reloadAsks(null)
    const next = applyFleetEvent(local, event)
    if (next !== local) useFleetStore.setState({ local: next })
  })
  // No event carries projects; they change on the device the window shows, in the app store.
  const offProjects = useAppStore.subscribe((state, prev) => {
    if (state.projects === prev.projects || !state.loaded) return
    const deviceId = viewingDevice()
    const projects = state.projects
    useFleetStore.setState((fleet) => {
      if (!deviceId) return fleet.local ? { local: { ...fleet.local, projects } } : {}
      const threads = fleet.remote[deviceId]
      return threads ? { remote: { ...fleet.remote, [deviceId]: { ...threads, projects } } } : {}
    })
  })
  const offRemote = window.owlto.remote.onEvent(({ deviceId, event }) => {
    const threads = useFleetStore.getState().remote[deviceId]
    if (!threads) return
    if (touchesAsks(threads, event)) reloadAsks(deviceId)
    const next = applyFleetEvent(threads, event)
    if (next !== threads)
      useFleetStore.setState((state) => ({ remote: { ...state.remote, [deviceId]: next } }))
  })
  return () => {
    closed = true
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
    offOverview()
    offProjects()
    offLocal()
    offRemote()
  }
}
