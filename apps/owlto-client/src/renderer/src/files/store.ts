import type { Failure } from '@owlto/sdk/shared/app'
import type { FilePreviewResult, FileTarget } from '@owlto/sdk/shared/file-preview'
import { create } from 'zustand'
import { useAppStore } from '../app/store'
import { backendFor } from '../remote/backend'
import { viewingDevice } from '../remote/viewing'

/** Past this many open files, opening another closes the oldest. */
const TAB_LIMIT = 8

/** One open file in the viewer's tab row. */
export type FileTab = {
  id: number
  target: FileTarget
  /** The device the file is read from: null is this Mac. */
  device: string | null
  /** The file, or why it is not shown; null while the first read runs. */
  preview: FilePreviewResult | null
  /** Why the read itself failed; the preview is null then. */
  error: Failure | null
  loading: boolean
}

type FileViewer = {
  tabs: FileTab[]
  activeId: number | null
  /**
   * Shows a file in the right sidebar's viewer, in its tab if it is open, else a new one. It
   * is read from `device` (null is this Mac), or from the device the window shows.
   */
  openFile(target: FileTarget, device?: string | null): void
  activate(id: number): void
  close(id: number): void
  /** Reads the active file again, e.g. after an agent changed it. Resolves true on success. */
  reload(): Promise<boolean>
}

const sameTab = (tab: FileTab, target: FileTarget, device: string | null) =>
  tab.device === device &&
  tab.target.ref === target.ref &&
  JSON.stringify(tab.target.base) === JSON.stringify(target.base)

let nextId = 1

export const useFilesStore = create<FileViewer>((set, get) => {
  /** The latest read per tab, so a slow read never overwrites a newer one. */
  const requests = new Map<number, number>()
  const patch = (id: number, change: Partial<FileTab>) =>
    set((state) => ({
      tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, ...change } : tab))
    }))
  const load = async (id: number, target: FileTarget, device: string | null): Promise<boolean> => {
    const request = (requests.get(id) ?? 0) + 1
    requests.set(id, request)
    patch(id, { loading: true })
    const reply = await backendFor(device)
      .previewFile(target)
      .catch(
        (error: unknown) =>
          ({
            ok: false,
            error: {
              code: 'native_error',
              message: error instanceof Error ? error.message : String(error)
            }
          }) as const
      )
    if (requests.get(id) !== request) return false
    patch(
      id,
      reply.ok
        ? { preview: reply.value, error: null, loading: false }
        : { preview: null, error: reply.error, loading: false }
    )
    return reply.ok
  }
  return {
    tabs: [],
    activeId: null,
    openFile: (target, named) => {
      const device = named === undefined ? viewingDevice() : named
      useAppStore.getState().showRightPanel('files')
      const open = get().tabs.find((tab) => sameTab(tab, target, device))
      if (open) {
        set({ activeId: open.id })
        void load(open.id, target, device)
        return
      }
      const tab: FileTab = {
        id: nextId++,
        target,
        device,
        preview: null,
        error: null,
        loading: true
      }
      const tabs = [...get().tabs, tab]
      for (const dropped of tabs.splice(0, Math.max(0, tabs.length - TAB_LIMIT)))
        requests.delete(dropped.id)
      set({ tabs, activeId: tab.id })
      void load(tab.id, target, device)
    },
    activate: (id) => set({ activeId: id }),
    close: (id) => {
      const { tabs, activeId } = get()
      const index = tabs.findIndex((tab) => tab.id === id)
      if (index < 0) return
      requests.delete(id)
      const rest = tabs.filter((tab) => tab.id !== id)
      // Closing the active tab moves to its neighbor, as editors do.
      const next =
        activeId === id ? ((rest[index] ?? rest[index - 1] ?? null)?.id ?? null) : activeId
      set({ tabs: rest, activeId: next })
    },
    reload: async () => {
      const { tabs, activeId } = get()
      const tab = tabs.find((t) => t.id === activeId)
      return tab ? load(tab.id, tab.target, tab.device) : false
    }
  }
})
