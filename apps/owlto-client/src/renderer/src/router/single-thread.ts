import { useAppStore } from '../app/store'
import { useFleetStore } from '../remote/fleet'
import { useViewingStore } from '../remote/viewing'

/**
 * Whether this Mac runs one conversation (Settings → Features). It shapes this window: the
 * home screen is the one conversation and the sidebar has no thread list.
 */
export function useSingleThread(): boolean {
  return useAppStore((s) => s.settings.features.singleThread)
}

/**
 * Whether a device runs one conversation; `owner` is null for this Mac. Each device sends its
 * own mode, and its conversation shows the way it runs it, whatever this Mac does.
 */
export function useDeviceSingleThread(owner: string | null): boolean {
  const local = useSingleThread()
  const remote = useFleetStore((s) => (owner ? (s.remote[owner]?.singleThread ?? false) : null))
  return remote ?? local
}

/** Whether the device the window shows runs one conversation. */
export function useViewedSingleThread(): boolean {
  return useDeviceSingleThread(useViewingStore((s) => s.deviceId))
}
