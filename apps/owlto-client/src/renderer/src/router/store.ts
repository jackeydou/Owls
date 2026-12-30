import type { AgentProvider, Failure, Reply, Router, ThreadItem } from '@owlto/sdk/shared/app'
import type { Attachment } from '@owlto/sdk/shared/attachments'
import type { OpenFileIn } from '@owlto/sdk/shared/file-preview'
import type { WorkerGitHubStatus } from '@owlto/sdk/shared/github'
import type { MentionChip } from '@owlto/sdk/shared/mentions'
import type { OpenInApp, OpenWorkerIn } from '@owlto/sdk/shared/open-in'
import type {
  ForwardMessage,
  OwltoProviderId,
  PendingMessageAction,
  RouterProviderInfo,
  RouterWorker
} from '@owlto/sdk/shared/router'
import { dayKey } from '@owlto/sdk/shared/worker-map'
import { create } from 'zustand'
import { UIError, uiFailure } from '../app/failures'
import { backend, backendFor } from '../remote/backend'
import { viewingDevice } from '../remote/viewing'

/** The device the window shows, or `device` (null is this Mac) when given. */
const on = (device: string | null | undefined) =>
  device === undefined ? backend() : backendFor(device)

function unwrap<T>(reply: Reply<T>): T {
  if (!reply.ok) throw new UIError(reply.error)
  return reply.value
}
/** What the right-hand panel shows. Never persisted; a restart opens the conversation. */
export type RouterPanel =
  /**
   * `device` is the device that runs the worker (null is this Mac), for a worker opened without
   * moving the window to its device; left out, the worker is on the device the window shows.
   */
  | { kind: 'worker'; workerId: string; device?: string | null }
  | { kind: 'router'; routerId: string }
/** Where a message goes besides the Router's model: one worker, or agents and named workers. */
export type SendTarget =
  /** `origin: 'worker'` when written in the worker's panel or on the map, so the thread keeps no copy. */
  | { workerId: string; origin?: 'worker' }
  /** For the Router: agents its workers must use, and workers it passes their part. */
  | { agents: AgentProvider[]; mentions: string[] }
/** What the forward dialog is sending; `preview` and `projectId` only fill it in. */
export type Forwarding = {
  source: ForwardMessage['source']
  preview: string
  projectId: string | null
}
const toggled = (set: ReadonlySet<string>, id: string) => {
  const next = new Set(set)
  if (!next.delete(id)) next.add(id)
  return next
}
type State = {
  routers: Router[]
  workers: RouterWorker[]
  /** Items by thread, kept in position order. */
  items: Record<string, ThreadItem[]>
  /** Threads whose whole history has arrived, as opposed to only live changes. */
  itemsLoaded: Record<string, boolean>
  forwarding: Forwarding | null
  /** Apps a worker's folder can open in; null until first loaded. */
  openInApps: OpenInApp[] | null
  /** GitHub status by worker, for the workers whose panels have been open. */
  gitHub: Record<string, WorkerGitHubStatus>
  providers: RouterProviderInfo[]
  sending: boolean
  error: Failure | null
  /** The last message waits on the relay for its Mac, which was offline; cleared on dismiss. */
  queued: boolean
  panel: RouterPanel | null
  /** Projects whose finished workers are open on the map. */
  openDone: ReadonlySet<string>
  /** Finished-work days flipped from their default fold on the map, keyed by `dayKey`. */
  flippedDays: ReadonlySet<string>
  /** Workers whose children are folded on the map. */
  collapsed: ReadonlySet<string>
  /** Projects the user folded away in the projects list. */
  foldedProjects: ReadonlySet<string>
  hydrate(routers: Router[], workers: RouterWorker[]): void
  /** Forgets the shown device's threads and workers before another device's load. */
  clearDevice(): void
  router(router: Router): void
  /** Drops a deleted thread, its items, and its workers. */
  removeThread(routerId: string, workerIds: string[]): void
  worker(worker: RouterWorker): void
  threadItems(routerId: string, items: ThreadItem[]): void
  loadItems(routerId: string): Promise<void>
  /**
   * Starts a thread. Without a project and `manual` it is the device's General, whose
   * messages go to the message router; `manual` is a thread of the user's own in Threads.
   */
  createThread(projectId: string | null, manual?: boolean): Promise<Router | null>
  /**
   * Starts a channel on a device, null for this Mac; resolves to its inbox, or null after an
   * error. The store holds it only when the window shows that device.
   */
  createChannel(name: string, greeting: string, deviceId: string | null): Promise<Router | null>
  /** Saves a channel's name or instructions; resolves true once saved. */
  updateChannel(
    routerId: string,
    change: { name?: string; instructions?: string }
  ): Promise<boolean>
  startForward(forwarding: Forwarding): void
  cancelForward(): void
  /** Sends what the dialog holds and resolves to the thread that received it. */
  forward(target: ForwardMessage['target'], note: string): Promise<Router | null>
  workerGitHub(workerId: string, status: WorkerGitHubStatus): void
  /** Follows a worker's GitHub status until the returned function is called. */
  watchGitHub(routerId: string, workerId: string): () => void
  /** Lasts until the app restarts: the guide comes back while setup is incomplete. */
  /** `to` names the worker that takes the message, or the agent the Router must dispatch on. */
  send(
    routerId: string,
    text: string,
    to?: SendTarget,
    cardIds?: string[],
    attachments?: Attachment[],
    /** The `@` chips in `text`, in order, so the thread shows them where they were typed. */
    chips?: MentionChip[],
    /** Sends on the device the window shows, or on this one (null is this Mac) when given. */
    device?: string | null
  ): Promise<boolean>
  interrupt(routerId: string): Promise<void>
  /** Resolves true once the thread is archived or back in the sidebar. */
  archive(routerId: string, archived: boolean): Promise<boolean>
  /** Resolves true once the thread carries the new title. */
  rename(routerId: string, title: string): Promise<boolean>
  pin(routerId: string, pinned: boolean): Promise<boolean>
  /** Resolves true once the user confirmed and the thread is deleted. */
  deleteThread(routerId: string): Promise<boolean>
  /** Deletes a channel of the device the window shows once the user confirmed it. */
  deleteChannel(routerId: string): Promise<boolean>
  resolveBatch(routerId: string, batchId: string, decision: 'retry' | 'ignore'): Promise<void>
  /** Runs on the device the window shows, or on `device` (null is this Mac) when given. */
  stopWorker(routerId: string, workerId: string, device?: string | null): Promise<void>
  /** Marks a failed or blocked worker as handled; the row folding away shows that it worked. */
  /** Resolves on the device the window shows, or on `device` (null is this Mac) when given. */
  resolveWorker(routerId: string, workerId: string, device?: string | null): Promise<void>
  /** Sends a pending message now; the row leaving the queue shows that it went. */
  steerPending(input: PendingMessageAction, device?: string | null): Promise<void>
  dropPending(input: PendingMessageAction, device?: string | null): Promise<void>
  loadOpenInApps(): Promise<void>
  /** Resolves true once the app was asked to open the worker's folder. */
  openWorkerIn(input: OpenWorkerIn): Promise<boolean>
  /** Resolves true once the reported file was opened; a failure shows as an error. */
  /** Opens a file shown in the file viewer in an installed app; true once it opened. */
  openFileIn(input: OpenFileIn): Promise<boolean>
  removeWorker(routerId: string, workerId: string): Promise<void>
  discardWorktree(routerId: string, workerId: string): Promise<void>
  showPanel(panel: RouterPanel | null): void
  toggleDone(projectId: string): void
  toggleDay(projectId: string, day: string): void
  toggleCollapsed(workerId: string): void
  toggleProjectFold(projectId: string): void
  loadProviders(): Promise<void>
  setKey(providerId: OwltoProviderId, key: string): Promise<boolean>
  removeKey(providerId: OwltoProviderId): Promise<void>
  clearError(): void
}
const newer = <T extends { id: string; updatedAt: string }>(list: T[], next: T) => {
  const current = list.find((x) => x.id === next.id)
  if (current && current.updatedAt > next.updatedAt) return list
  return [next, ...list.filter((x) => x.id !== next.id)]
}
const newerThread = (list: Router[], next: Router) => {
  const current = list.find((x) => x.id === next.id)
  if (current && current.rev > next.rev) return list
  return [next, ...list.filter((x) => x.id !== next.id)]
}
/**
 * Applies items over what is held. `live` changes always win. A loaded page can
 * be older than a change that arrived while it was on its way, so it never
 * replaces an unsaved item or a higher version.
 */
function mergeItems(held: ThreadItem[], next: ThreadItem[], live: boolean): ThreadItem[] {
  const merged = [...held]
  const at = new Map(merged.map((entry, index) => [entry.item.id, index]))
  let appended = false
  for (const entry of next) {
    const index = at.get(entry.item.id)
    if (index === undefined) {
      at.set(entry.item.id, merged.length)
      merged.push(entry)
      appended = true
      continue
    }
    const current = merged[index]
    const stale = !live && (current.rev === null || (entry.rev !== null && entry.rev < current.rev))
    if (!stale) merged[index] = entry
  }
  return appended ? merged.sort((a, b) => a.position - b.position) : merged
}
export const useRouterStore = create<State>((set, get) => {
  async function action<T>(fn: () => Promise<Reply<T>>): Promise<T | undefined> {
    try {
      set({ error: null })
      return unwrap(await fn())
    } catch (error) {
      set({ error: uiFailure(error) })
      return undefined
    }
  }
  return {
    routers: [],
    workers: [],
    items: {},
    itemsLoaded: {},
    forwarding: null,
    openInApps: null,
    gitHub: {},
    providers: [],
    sending: false,
    queued: false,
    error: null,
    panel: null,
    openDone: new Set(),
    flippedDays: new Set(),
    collapsed: new Set(),
    foldedProjects: new Set(),
    hydrate: (routers, workers) =>
      set((state) => ({
        routers: routers.reduce(newerThread, state.routers),
        workers: workers.reduce(newer, state.workers)
      })),
    clearDevice: () =>
      set((state) => ({
        routers: [],
        workers: [],
        items: {},
        itemsLoaded: {},
        gitHub: {},
        // A worker opened on its own device stays open; one on the device left behind closes.
        panel:
          state.panel?.kind === 'worker' && state.panel.device !== undefined ? state.panel : null,
        sending: false,
        error: null
      })),
    router: (router) => set((state) => ({ routers: newerThread(state.routers, router) })),
    removeThread: (routerId, workerIds) =>
      set((state) => {
        const { [routerId]: _items, ...items } = state.items
        const { [routerId]: _loaded, ...itemsLoaded } = state.itemsLoaded
        const panel = state.panel
        const closing =
          (panel?.kind === 'router' && panel.routerId === routerId) ||
          (panel?.kind === 'worker' && workerIds.includes(panel.workerId))
        return {
          routers: state.routers.filter((r) => r.id !== routerId),
          workers: state.workers.filter((w) => !workerIds.includes(w.id)),
          items,
          itemsLoaded,
          panel: closing ? null : panel
        }
      }),
    worker: (worker) =>
      set((state) => {
        const closing =
          worker.status === 'removed' &&
          state.panel?.kind === 'worker' &&
          state.panel.workerId === worker.id
        return { workers: newer(state.workers, worker), panel: closing ? null : state.panel }
      }),
    workerGitHub: (workerId, status) =>
      set((state) => ({ gitHub: { ...state.gitHub, [workerId]: status } })),
    watchGitHub: (routerId, workerId) => {
      void window.owlto.watchWorkerGitHub({ routerId, workerId })
      return () => void window.owlto.unwatchWorkerGitHub({ routerId, workerId })
    },
    threadItems: (routerId, items) =>
      set((state) => ({
        items: {
          ...state.items,
          [routerId]: mergeItems(state.items[routerId] ?? [], items, true)
        }
      })),
    loadItems: async (routerId) => {
      if (get().itemsLoaded[routerId]) return
      const items = await action(() => backend().threadItems({ routerId }))
      if (!items) return
      set((state) => ({
        items: {
          ...state.items,
          [routerId]: mergeItems(state.items[routerId] ?? [], items, false)
        },
        itemsLoaded: { ...state.itemsLoaded, [routerId]: true }
      }))
    },
    createThread: async (projectId, manual = false) => {
      const router = await action(() =>
        backend().createThread(manual ? { projectId, manual } : { projectId })
      )
      if (!router) return null
      get().router(router)
      return router
    },
    createChannel: async (name, greeting, deviceId) => {
      const router = await action(() => backendFor(deviceId).createChannel({ name, greeting }))
      if (!router) return null
      if (viewingDevice() === deviceId) get().router(router)
      return router
    },
    updateChannel: async (routerId, change) => {
      try {
        set({ error: null })
        get().router(unwrap(await backend().updateChannel({ routerId, ...change })))
        return true
      } catch (error) {
        set({ error: uiFailure(error) })
        return false
      }
    },
    startForward: (forwarding) => set({ forwarding }),
    cancelForward: () => set({ forwarding: null }),
    forward: async (target, note) => {
      const { forwarding } = get()
      if (!forwarding) return null
      const router = await action(() =>
        window.owlto.forward({
          commandId: crypto.randomUUID(),
          source: forwarding.source,
          target,
          note: note.trim() || null
        })
      )
      if (!router) return null
      get().router(router)
      set({ forwarding: null })
      return router
    },
    send: async (routerId, text, to, cardIds = [], attachments = [], chips = [], device) => {
      if (get().sending) return false
      set({ sending: true, error: null, queued: false })
      try {
        const result = unwrap(
          await on(device).sendRouter({
            routerId,
            commandId: crypto.randomUUID(),
            text,
            cardIds,
            attachments,
            chips,
            ...to
          })
        )
        if (result?.queued) set({ queued: true })
        return true
      } catch (error) {
        set({ error: uiFailure(error) })
        return false
      } finally {
        set({ sending: false })
      }
    },
    archive: async (routerId, archived) => {
      try {
        set({ error: null })
        unwrap(await backend().archiveThread({ routerId, archived }))
        return true
      } catch (error) {
        set({ error: uiFailure(error) })
        return false
      }
    },
    rename: async (routerId, title) => {
      try {
        set({ error: null })
        unwrap(await backend().renameThread({ routerId, title }))
        return true
      } catch (error) {
        set({ error: uiFailure(error) })
        return false
      }
    },
    pin: async (routerId, pinned) => {
      try {
        set({ error: null })
        unwrap(await backend().pinThread({ routerId, pinned }))
        return true
      } catch (error) {
        set({ error: uiFailure(error) })
        return false
      }
    },
    deleteThread: async (routerId) => {
      try {
        set({ error: null })
        return unwrap(await window.owlto.deleteThread(routerId))
      } catch (error) {
        set({ error: uiFailure(error) })
        return false
      }
    },
    deleteChannel: async (routerId) => {
      if (!viewingDevice()) return get().deleteThread(routerId)
      try {
        set({ error: null })
        const name = get().routers.find((r) => r.id === routerId)?.channel?.name ?? ''
        if (!unwrap(await window.owlto.confirmDeleteChannel(name))) return false
        unwrap(await backend().deleteChannel(routerId))
        return true
      } catch (error) {
        set({ error: uiFailure(error) })
        return false
      }
    },
    interrupt: async (routerId) => {
      await action(() => backend().interruptRouter(routerId))
    },
    resolveBatch: async (routerId, batchId, decision) => {
      await action(() => backend().resolveBatch({ routerId, batchId, decision }))
    },
    loadOpenInApps: async () => {
      const reply = await window.owlto.openInApps()
      // An unreadable app list only hides the button; it is not worth an error banner.
      set({ openInApps: reply.ok ? reply.value : [] })
    },
    openWorkerIn: async (input) => {
      const opened = await action(async () => {
        const reply = await window.owlto.openWorkerIn(input)
        return reply.ok ? { ok: true as const, value: true } : reply
      })
      return opened === true
    },
    openFileIn: async (input) => {
      const opened = await action(async () => {
        const reply = await window.owlto.openFileIn(input)
        return reply.ok ? { ok: true as const, value: true } : reply
      })
      return opened === true
    },
    stopWorker: async (routerId, workerId, device) => {
      await action(() => on(device).stopWorker({ routerId, workerId }))
    },
    resolveWorker: async (routerId, workerId, device) => {
      await action(() => on(device).resolveWorker({ routerId, workerId }))
    },
    steerPending: async (input, device) => {
      await action(() => on(device).steerPendingMessage(input))
    },
    dropPending: async (input, device) => {
      await action(() => on(device).dropPendingMessage(input))
    },
    removeWorker: async (routerId, workerId) => {
      await action(() => window.owlto.removeWorker({ routerId, workerId }))
    },
    discardWorktree: async (routerId, workerId) => {
      await action(() => window.owlto.discardWorktree({ routerId, workerId }))
    },
    showPanel: (panel) => set({ panel }),
    toggleDone: (projectId) => set((state) => ({ openDone: toggled(state.openDone, projectId) })),
    toggleDay: (projectId, day) =>
      set((state) => ({ flippedDays: toggled(state.flippedDays, dayKey(projectId, day)) })),
    toggleCollapsed: (workerId) =>
      set((state) => ({ collapsed: toggled(state.collapsed, workerId) })),
    toggleProjectFold: (projectId) =>
      set((state) => ({ foldedProjects: toggled(state.foldedProjects, projectId) })),
    loadProviders: async () => {
      const providers = await action(() => window.owlto.routerProviders())
      if (providers) set({ providers })
    },
    setKey: async (providerId, key) => {
      try {
        set({ error: null })
        unwrap(await window.owlto.setRouterKey({ providerId, key }))
      } catch (error) {
        set({ error: uiFailure(error) })
        return false
      }
      await get().loadProviders()
      return true
    },
    removeKey: async (providerId) => {
      await action(() => window.owlto.removeRouterKey(providerId))
      await get().loadProviders()
    },
    clearError: () => set({ error: null, queued: false })
  }
})
