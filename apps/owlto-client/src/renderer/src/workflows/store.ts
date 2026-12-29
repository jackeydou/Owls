import type { WorkflowDetail, WorkflowItem } from '@owlto/sdk/shared/workflows'
import { create } from 'zustand'
import { UIError, uiFailure } from '../app/failures'
import { useRouterStore } from '../router/store'

/** The workflow open in the tab: loading, read, gone, or unreadable. */
export type OpenWorkflow =
  | { name: string; state: 'loading' }
  | { name: string; state: 'ready'; detail: WorkflowDetail }
  | { name: string; state: 'missing' }
  | { name: string; state: 'failed' }

type State = {
  /** The saved workflows; null until the first read answers. */
  workflows: WorkflowItem[] | null
  failed: boolean
  /** The workflow shown in place of the list; null shows the list. */
  open: OpenWorkflow | null
  refresh(): Promise<void>
  show(name: string | null): void
  /** Starts a run by the user; a failure throws, so the button shows it. */
  run(name: string, params: unknown): Promise<void>
  /** Answers a waiting step of a run with its event. */
  sendEvent(runId: string, type: string, payload: unknown): Promise<void>
  /** A failure shows the error toast. */
  remove(name: string): Promise<void>
}

/** Newer reads win, so a slow reply cannot replace a newer one. */
let generation = 0
let detailGeneration = 0

async function readDetail(name: string): Promise<OpenWorkflow> {
  const reply = await window.owlto.workflows.detail(name).catch(() => null)
  if (!reply?.ok) return { name, state: 'failed' }
  return reply.value ? { name, state: 'ready', detail: reply.value } : { name, state: 'missing' }
}

export const useWorkflowsStore = create<State>((set, get) => ({
  workflows: null,
  failed: false,
  open: null,
  refresh: async () => {
    const current = ++generation
    const open = get().open
    const [reply, detail] = await Promise.all([
      window.owlto.workflows.list().catch(() => null),
      open ? readDetail(open.name) : Promise.resolve(null)
    ])
    if (current !== generation) return
    if (reply?.ok) set({ workflows: reply.value, failed: false })
    else set({ failed: true })
    // A refresh keeps what is shown when the open workflow could not be read again.
    const still = get().open
    if (
      detail &&
      still?.name === detail.name &&
      (detail.state !== 'failed' || still.state !== 'ready')
    )
      set({ open: detail })
  },
  show: (name) => {
    const current = ++detailGeneration
    if (!name) {
      set({ open: null })
      return
    }
    set({ open: { name, state: 'loading' } })
    void readDetail(name).then((open) => {
      if (current === detailGeneration && get().open?.name === name) set({ open })
    })
  },
  run: async (name, params) => {
    const reply = await window.owlto.workflows.run({ name, params })
    if (!reply.ok) throw new UIError(reply.error)
    await get().refresh()
  },
  sendEvent: async (runId, type, payload) => {
    const reply = await window.owlto.workflows.sendEvent({ runId, type, payload })
    if (!reply.ok) throw new UIError(reply.error)
    await get().refresh()
  },
  remove: async (name) => {
    try {
      const reply = await window.owlto.workflows.remove(name)
      if (!reply.ok) throw new UIError(reply.error)
      if (get().open?.name === name) set({ open: null })
    } catch (error) {
      useRouterStore.setState({ error: uiFailure(error) })
    }
  }
}))

/** Reads the list now and again on every change while it shows. The return stops it. */
export function watchWorkflows(): () => void {
  const { refresh } = useWorkflowsStore.getState()
  void refresh()
  const stop = window.owlto.workflows.onChanged(() => void refresh())
  return () => {
    stop()
    generation++
  }
}
