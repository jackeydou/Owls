import type { WorkflowItem } from '@owlto/sdk/shared/workflows'
import { create } from 'zustand'
import { UIError, uiFailure } from '../app/failures'
import { useRouterStore } from '../router/store'

type State = {
  /** The saved workflows; null until the first read answers. */
  workflows: WorkflowItem[] | null
  failed: boolean
  refresh(): Promise<void>
  /** A failure shows the error toast. */
  remove(name: string): Promise<void>
}

/** Newer reads win, so a slow reply cannot replace a newer one. */
let generation = 0

export const useWorkflowsStore = create<State>((set) => ({
  workflows: null,
  failed: false,
  refresh: async () => {
    const current = ++generation
    const reply = await window.owlto.workflows.list().catch(() => null)
    if (current !== generation) return
    if (reply?.ok) set({ workflows: reply.value, failed: false })
    else set({ failed: true })
  },
  remove: async (name) => {
    try {
      const reply = await window.owlto.workflows.remove(name)
      if (!reply.ok) throw new UIError(reply.error)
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
