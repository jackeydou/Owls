import { createContext, useContext } from 'react'
import { useViewingStore } from './viewing'

/**
 * The device whose worker a subtree shows (null is this Mac), so its actions and file reads
 * go there even while the window shows another device. Without a provider it is the device
 * the window shows.
 */
const DeviceScopeContext = createContext<string | null | undefined>(undefined)
export const DeviceScope = DeviceScopeContext.Provider

export function useScopeDevice(): string | null {
  const scoped = useContext(DeviceScopeContext)
  const viewed = useViewingStore((s) => s.deviceId)
  return scoped === undefined ? viewed : scoped
}
/** Whether the subtree shows another device than the window does. */
export function useScopeForeign(): boolean {
  const scoped = useContext(DeviceScopeContext)
  const viewed = useViewingStore((s) => s.deviceId)
  return scoped !== undefined && scoped !== viewed
}
