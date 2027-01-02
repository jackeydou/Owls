import {
  type AppEvent,
  isFullSession,
  type Router,
  type Session,
  type SessionHead
} from '@owlto/sdk/shared/app'
import type { RouterWorker } from '@owlto/sdk/shared/router'
import { useEffect } from 'react'
import { create } from 'zustand'
import { useAppStore } from '../app/store'
import { backendFor } from '../remote/backend'
import { type DeviceThreads, useFleetStore } from '../remote/fleet'
import { useRemoteStore } from '../remote/store'
import { useViewingStore } from '../remote/viewing'
import { applySessionEvent, panelDevice } from './device-sessions'
import { useRouterStore } from './store'

/** The worker panel's session while another device than the window's runs it. */
type ForeignSession = { device: string | null; sessionId: string } & (
  | { status: 'loading' | 'failed' }
  | { status: 'ready'; session: Session | null }
)
const useForeignSession = create<{ loaded: ForeignSession | null }>(() => ({ loaded: null }))

/**
 * Loads one session of a device and keeps it current from the device's events until the
 * returned function is called. The app store keeps only the shown device's sessions.
 */
function watchSession(device: string | null, sessionId: string): () => void {
  let closed = false
  /** Events that arrive while the session loads, replayed over it. */
  let early: AppEvent[] | null = []
  useForeignSession.setState({ loaded: { device, sessionId, status: 'loading' } })
  const apply = (event: AppEvent) => {
    if (early) {
      early.push(event)
      return
    }
    const { loaded } = useForeignSession.getState()
    if (loaded?.status !== 'ready') return
    const session = applySessionEvent(loaded.session, sessionId, event)
    if (session !== loaded.session) useForeignSession.setState({ loaded: { ...loaded, session } })
  }
  const off =
    device === null
      ? window.owlto.onEvent(apply)
      : window.owlto.remote.onEvent((envelope) => {
          if (envelope.deviceId === device) apply(envelope.event)
        })
  void backendFor(device)
    .session(sessionId)
    .catch(() => null)
    .then((reply) => {
      if (closed) return
      const events = early ?? []
      early = null
      useForeignSession.setState({
        loaded: reply?.ok
          ? {
              device,
              sessionId,
              status: 'ready',
              session: events.reduce<Session | null>(
                (session, event) => applySessionEvent(session, sessionId, event),
                reply.value
              )
            }
          : { device, sessionId, status: 'failed' }
      })
    })
  return () => {
    closed = true
    off()
    useForeignSession.setState({ loaded: null })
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
  /** What the session runs on and where, known before its conversation is. */
  head: SessionHead | undefined
  session: Session | undefined
  /** The session is still on its way from the worker's device, or could not be read. */
  sessionState: 'ready' | 'loading' | 'failed'
  projectPath: string
  /** The device that runs it: null is this Mac. */
  device: string | null
}

/**
 * A worker tab's worker. One on the device the window shows comes from the window's
 * stores, which load its conversation when it opens; one on another device from the fleet's
 * threads, with its session loaded apart, so opening it never moves the window.
 */
export function usePanelWorker(
  target: { workerId: string; device?: string | null } | null
): PanelWorker | null {
  const viewed = useViewingStore((s) => s.deviceId)
  const { device, foreign } = panelDevice(target?.device, viewed)
  const { worker, fromFleet } = useWorkerSource(target?.workerId, device, foreign)
  const offline = useRemoteStore(
    (s) =>
      device !== null &&
      s.overview?.devices.some((d) => d.deviceId === device && d.status !== 'online')
  )
  const routerId = worker?.routerId
  const ownRouter = useRouterStore((s) =>
    !fromFleet && routerId ? s.routers.find((r) => r.id === routerId) : undefined
  )
  const fleetRouter = useFleetStore((s) =>
    fromFleet && routerId ? threadsOf(s, device)?.routers.find((r) => r.id === routerId) : undefined
  )
  const sessionId = worker?.sessionId
  useEffect(
    () => (fromFleet && !offline && sessionId ? watchSession(device, sessionId) : undefined),
    [fromFleet, offline, device, sessionId]
  )
  const entry = useAppStore((s) =>
    !fromFleet && sessionId ? s.sessions.find((x) => x.id === sessionId) : undefined
  )
  const ownSession = entry && isFullSession(entry) ? entry : undefined
  const openSession = useAppStore((s) => s.openSession)
  const ownId = fromFleet || offline ? undefined : sessionId
  const unread = entry !== undefined && ownSession === undefined
  // Runs again when the conversation is missing, such as after the window changed devices.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `unread` is what it reacts to.
  useEffect(() => {
    if (ownId) void openSession(ownId)
  }, [ownId, unread, openSession])
  const failed = useAppStore((s) => unread && s.failedSession === sessionId)
  const loaded = useForeignSession((s) =>
    fromFleet && s.loaded?.device === device && s.loaded.sessionId === sessionId ? s.loaded : null
  )
  const projectId = worker?.projectId
  const ownPath = useAppStore((s) =>
    !fromFleet ? s.projects.find((p) => p.id === projectId)?.path : undefined
  )
  const fleetPath = useFleetStore((s) =>
    fromFleet ? threadsOf(s, device)?.projects.find((p) => p.id === projectId)?.path : undefined
  )
  if (!worker) return null
  const session = fromFleet
    ? ((loaded?.status === 'ready' ? loaded.session : null) ?? undefined)
    : ownSession
  const head = fromFleet ? session : entry
  const ownState = !unread ? 'ready' : failed ? 'failed' : 'loading'
  return {
    worker,
    router: fromFleet ? fleetRouter : ownRouter,
    head,
    session,
    sessionState:
      offline && !session ? 'failed' : fromFleet ? (loaded?.status ?? 'loading') : ownState,
    // A workspace worker has no project; its session's folder shortens paths instead.
    projectPath: (fromFleet ? fleetPath : ownPath) ?? head?.cwd ?? '',
    device
  }
}

/** A worker tab's worker, for its title and owl: from the window's stores or the fleet's. */
export function useTabWorker(workerId: string, device: string | null): RouterWorker | undefined {
  const viewed = useViewingStore((s) => s.deviceId)
  return useWorkerSource(workerId, device, device !== viewed).worker
}

// The window switches device before its snapshot arrives. If that read fails,
// even the viewed device may only have a last-known worker in the fleet.
function useWorkerSource(workerId: string | undefined, device: string | null, foreign: boolean) {
  const own = useRouterStore((s) =>
    !foreign && workerId ? s.workers.find((w) => w.id === workerId) : undefined
  )
  const fromFleet = foreign || (!own && device !== null)
  const cached = useFleetStore((s) =>
    fromFleet && workerId ? threadsOf(s, device)?.workers.find((w) => w.id === workerId) : undefined
  )
  return { worker: own ?? cached, fromFleet }
}
