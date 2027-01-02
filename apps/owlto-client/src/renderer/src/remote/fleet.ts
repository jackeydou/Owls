import type { AppEvent, Router } from '@owlto/sdk/shared/app'
import type { RemoteOverview } from '@owlto/sdk/shared/remote'
import type { RouterWorker } from '@owlto/sdk/shared/router'
import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { useAppStore } from '../app/store'
import { isWaitingOnUser, isWorking } from '../router/activity'
import { backendFor } from './backend'
import { useRemoteRouterEnabled } from './enabled'
import { applyGlance, glancesOf, type SessionGlances } from './fleet-sessions'
import { applyFleetEvent, type DeviceThreads, fromSnapshot, replayEvents } from './fleet-threads'
import { useRemoteStore, watchRemote } from './store'
import { viewingDevice } from './viewing'

export type { DeviceThreads } from './fleet-threads'
export { applyFleetEvent }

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
 * What each device's sessions wait on and do right now, by device id ('' is this Mac). Apart
 * from the threads, since it changes with every line a worker writes.
 */
export const useGlanceStore = create<Record<string, SessionGlances>>(() => ({}))
const glanceKey = (deviceId: string | null) => deviceId ?? ''
/** The glances of one device; null is this Mac. */
export const glancesFor = (
  state: Record<string, SessionGlances>,
  deviceId: string | null
): SessionGlances | undefined => state[glanceKey(deviceId)]
function glance(deviceId: string | null, event: AppEvent): void {
  const held = glancesFor(useGlanceStore.getState(), deviceId)
  if (!held) return
  const next = applyGlance(held, event)
  if (next !== held) useGlanceStore.setState({ [glanceKey(deviceId)]: next })
}

/**
 * The devices the Overview and the Projects lists show, as saved in settings: null for all, else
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
/** Saves the devices the Overview and the Projects lists show: null or empty for all. */
export function setDeviceFilter(deviceIds: string[] | null): void {
  useAppStore.getState().setThreadDevices(deviceIds)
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

/** What a thread shows: running, waiting on the user, or quiet. */
export type FleetThreadState = 'run' | 'wait' | null
export function threadState(router: Router, workers: RouterWorker[]): FleetThreadState {
  const own = workers.filter((w) => w.routerId === router.id && w.status !== 'removed')
  if (own.some(isWaitingOnUser)) return 'wait'
  return router.status === 'running' || own.some(isWorking) ? 'run' : null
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
  // Events that arrive while a device's snapshot loads, by device (`null` is this Mac). They
  // are replayed over the snapshot, which may be older than they are.
  const loading = new Map<string | null, AppEvent[]>()
  const loadLocal = async () => {
    loading.set(null, [])
    const reply = await window.owlto.snapshot()
    const events = loading.get(null) ?? []
    loading.delete(null)
    if (closed || !reply.ok) return
    useFleetStore.setState({ local: replayEvents(fromSnapshot(reply.value), events) })
    useGlanceStore.setState({
      [glanceKey(null)]: events.reduce(applyGlance, glancesOf(reply.value.sessions))
    })
    void loadAsks(null)
  }
  const loadDevice = async (deviceId: string) => {
    loading.set(deviceId, [])
    const reply = await backendFor(deviceId).snapshot()
    const events = loading.get(deviceId) ?? []
    loading.delete(deviceId)
    if (closed || !reply.ok) return
    useFleetStore.setState((state) => ({
      remote: { ...state.remote, [deviceId]: replayEvents(fromSnapshot(reply.value), events) }
    }))
    useGlanceStore.setState({
      [glanceKey(deviceId)]: events.reduce(applyGlance, glancesOf(reply.value.sessions))
    })
    void loadAsks(deviceId)
  }
  void loadLocal()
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
    const glances = useGlanceStore.getState()
    const held = Object.entries(glances).filter(([id]) => id === glanceKey(null) || paired.has(id))
    if (held.length < Object.keys(glances).length)
      useGlanceStore.setState(Object.fromEntries(held), true)
  }
  sync(useRemoteStore.getState().overview)
  const offOverview = useRemoteStore.subscribe((state) => sync(state.overview))
  const offLocal = window.owlto.onEvent((event) => {
    loading.get(null)?.push(event)
    glance(null, event)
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
    loading.get(deviceId)?.push(event)
    glance(deviceId, event)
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
