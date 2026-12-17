import { useAppStore } from '../app/store'

/**
 * Whether this Mac runs one conversation (Settings → Features). It shapes this window: the
 * home screen is the one conversation and the sidebar has no thread list.
 */
export function useSingleThread(): boolean {
  return useAppStore((s) => s.settings.features.singleThread)
}
