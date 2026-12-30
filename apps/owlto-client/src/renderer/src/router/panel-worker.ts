import type { AppEvent, Router, Session } from '@owlto/sdk/shared/app'
import type { RouterWorker } from '@owlto/sdk/shared/router'
import { useEffect } from 'react'
import { create } from 'zustand'
import { useAppStore } from '../app/store'
import { backendFor } from '../remote/backend'
import { type DeviceThreads, useFleetStore } from '../remote/fleet'
import { useViewingStore } from '../remote/viewing'
import { applySessionEvent, panelDevice } from './device-sessions'
import { useRouterStore } from './store'

type SessionsState = {
  /** The sessions of the device whose worker the panel shows, while it is not the window's. */
  loaded:
    | { device: string | null; status: 'loading' }
    | { device: string | null; status: 'ready'; sessions: Session[] }
    | { device: string | null; status: 'failed' }
    | null
}
const useSessionsStore = create<SessionsState>(() => ({ loaded: null }))

/**
 * Loads a device's sessions and keeps them current from its events until the returned
 * function is called. The app store keeps only the shown device's sessions.
 */
function watchSessions(device: string | null): () => void {
  let closed = false
  /** Events that arrive while the snapshot loads, replayed over it. */
  let early: AppEvent[] | null = []
  useSessionsStore.setState({ loaded: { device, status: 'loading' } })
  const apply = (event: AppEvent) => {
    if (early) {
      early.push(event)
      return
    }
    const { loaded } = useSessionsStore.getState()
    if (loaded?.device !== device || loaded.status !== 'ready') return
    const sessions = applySessionEvent(loaded.sessions, event)
    if (sessions !== loaded.sessions)
      useSessionsStore.setState({ loaded: { device, status: 'ready', sessions } })
  }
  const off =
    device === null
      ? window.owlto.onEvent(apply)
      : window.owlto.remote.onEvent((envelope) => {
          if (envelope.deviceId === device) apply(envelope.event)
        })
  void backendFor(device)
    .snapshot()
    .catch(() => null)
    .then((reply) => {
      if (closed) return
      const events = early ?? []
      early = null
      useSessionsStore.setState({
        loaded: reply?.ok
          ? {
              device,
              status: 'ready',
              sessions: events.reduce(applySessionEvent, reply.value.sessions)
            }
          : { device, status: 'failed' }
      })
    })
  return () => {
    closed = true
    off()
    useSessionsStore.setState({ loaded: null })
  }
}

const threadsOf = (
  fleet: { local: DeviceThreads | null; remote: Record<string, DeviceThreads> },
  device: string | null
) => (device === null ? fleet.local : fleet.remote[device])

/** The worker the right sidebar's panel shows, from whichever device runs it. */
export type PanelWorker = {
  worker: RouterWorker
  /** The thread that started it, for messages written in its panel. */
  router: Router | undefined
  session: Session | undefined
  /** The session is still on its way from the worker's device, or could not be read. */
  sessionState: 'ready' | 'loading' | 'failed'
  projectPath: string
  /** The device that runs it: null is this Mac. */
  device: string | null
}

/**
 * A worker tab's worker. One on the device the window shows comes from the window's
 * stores; one on another device from the fleet's threads, with its sessions loaded apart, so
 * opening it never moves the window.
 */
export function usePanelWorker(
  target: { workerId: string; device?: string | null } | null
): PanelWorker | null {
  const viewed = useViewingStore((s) => s.deviceId)
  const { device, foreign } = panelDevice(target?.device, viewed)
  const workerId = target?.workerId ?? null
  const watching = foreign && workerId !== null
  useEffect(() => (watching ? watchSessions(device) : undefined), [watching, device])
  const own = useRouterStore((s) =>
    !foreign && workerId ? s.workers.find((w) => w.id === workerId) : undefined
  )
  const fleetWorker = useFleetStore((s) =>
    foreign && workerId ? threadsOf(s, device)?.workers.find((w) => w.id === workerId) : undefined
  )
  const worker = own ?? fleetWorker
  const routerId = worker?.routerId
  const ownRouter = useRouterStore((s) =>
    !foreign && routerId ? s.routers.find((r) => r.id === routerId) : undefined
  )
  const fleetRouter = useFleetStore((s) =>
    foreign && routerId ? threadsOf(s, device)?.routers.find((r) => r.id === routerId) : undefined
  )
  const sessionId = worker?.sessionId
  const ownSession = useAppStore((s) =>
    !foreign && sessionId ? s.sessions.find((x) => x.id === sessionId) : undefined
  )
  const loaded = useSessionsStore((s) => (foreign && s.loaded?.device === device ? s.loaded : null))
  const projectId = worker?.projectId
  const ownPath = useAppStore((s) =>
    !foreign ? s.projects.find((p) => p.id === projectId)?.path : undefined
  )
  const fleetPath = useFleetStore((s) =>
    foreign ? threadsOf(s, device)?.projects.find((p) => p.id === projectId)?.path : undefined
  )
  if (!worker) return null
  const session = foreign
    ? loaded?.status === 'ready'
      ? loaded.sessions.find((x) => x.id === sessionId)
      : undefined
    : ownSession
  return {
    worker,
    router: foreign ? fleetRouter : ownRouter,
    session,
    sessionState: !foreign || loaded?.status === 'ready' ? 'ready' : (loaded?.status ?? 'loading'),
    // A workspace worker has no project; its session's folder shortens paths instead.
    projectPath: (foreign ? fleetPath : ownPath) ?? session?.cwd ?? '',
    device
  }
}

/** A worker tab's worker, for its title and owl: from the window's stores or the fleet's. */
export function useTabWorker(workerId: string, device: string | null): RouterWorker | undefined {
  const viewed = useViewingStore((s) => s.deviceId)
  const foreign = device !== viewed
  const own = useRouterStore((s) =>
    foreign ? undefined : s.workers.find((w) => w.id === workerId)
  )
  const fleet = useFleetStore((s) =>
    foreign ? threadsOf(s, device)?.workers.find((w) => w.id === workerId) : undefined
  )
  return own ?? fleet
}
