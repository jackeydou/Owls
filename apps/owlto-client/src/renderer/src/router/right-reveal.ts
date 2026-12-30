import type { RightPanel } from '@owlto/sdk/shared/app'
import { create } from 'zustand'

/** Something to bring to the front of the right sidebar, as its own tab. */
export type RightReveal =
  | { kind: 'list'; panel: RightPanel }
  /** The file the viewer shows. */
  | { kind: 'file' }
  | { kind: 'web'; tabId: string }

/**
 * Asks to show a tab in the right sidebar, opening the sidebar. Stores that open things there
 * call this; the sidebar's tabs follow it, so those stores need not know about the tabs.
 */
export const useRightReveal = create<{ seq: number; request: RightReveal | null }>(() => ({
  seq: 0,
  request: null
}))

export function revealRight(request: RightReveal): void {
  useRightReveal.setState((state) => ({ seq: state.seq + 1, request }))
}
