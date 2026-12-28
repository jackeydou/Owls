import type { Router } from '@owlto/sdk/shared/app'
import { isOwnThread } from '@owlto/sdk/shared/conversation'
import { useAppStore } from '../app/store'
import { useFleetStore } from '../remote/fleet'
import { useViewingStore } from '../remote/viewing'
import { useRouterStore } from './store'

/**
 * Whether a device has General, its one conversation; `owner` is null for this Mac, which
 * always has it. A paired Mac on an Owlto from before the two thread modes merged may list
 * only threads, and its window shows them that way.
 */
export function useDeviceHasGeneral(owner: string | null): boolean {
  return useFleetStore((s) => (owner ? (s.remote[owner]?.singleThread ?? false) : true))
}

/** Whether the device the window shows has General. */
export function useViewedHasGeneral(): boolean {
  return useDeviceHasGeneral(useViewingStore((s) => s.deviceId))
}

/** Whether this Mac hides the sidebar's Threads section (Settings → Features). */
export function useThreadsHidden(): boolean {
  return useAppStore((s) => s.settings.features.hideThreads)
}

/**
 * What the home screen shows for the window's thread: a channel or General as one merged
 * list, or one of the user's own threads, or a new one before its first message.
 */
export type HomeScreen =
  | { kind: 'merged'; channel: Router | null }
  | { kind: 'thread'; threadId: string | null }

export function useHomeScreen(): HomeScreen {
  const hasGeneral = useViewedHasGeneral()
  const threadId = useAppStore((s) => s.threadId)
  const drafting = useAppStore((s) => s.drafting)
  const router = useRouterStore((s) => s.routers.find((r) => r.id === threadId))
  if (router?.channel) return { kind: 'merged', channel: router }
  if (router && isOwnThread(router, hasGeneral)) return { kind: 'thread', threadId: router.id }
  // A host without General has only threads: no thread on screen is a new one.
  if (!router && (drafting || !hasGeneral)) return { kind: 'thread', threadId: null }
  return { kind: 'merged', channel: null }
}
