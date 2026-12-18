import type { RemoteOverview } from '@owlto/sdk/shared/remote'

/** Whether a paired device is online in an overview; null when it is not listed. */
export function deviceOnline(overview: RemoteOverview, deviceId: string): boolean | null {
  const device = overview.devices.find((d) => d.deviceId === deviceId)
  return device ? device.status === 'online' : null
}

/**
 * Calls `reload` when the device the window shows comes back online. Events the device sent
 * while its link was down never arrive, so a worker that finished meanwhile would keep its
 * old status until it changed again. Switching devices is not a reconnect: the switch loads
 * the new device itself.
 */
export function onViewedReconnect(
  viewing: () => string | null,
  reload: () => void
): (overview: RemoteOverview) => void {
  let last: { deviceId: string; online: boolean | null } | null = null
  return (overview) => {
    const deviceId = viewing()
    const online = deviceId ? deviceOnline(overview, deviceId) : null
    const back = deviceId !== null && last?.deviceId === deviceId && last.online === false && online
    last = deviceId ? { deviceId, online } : null
    if (back) reload()
  }
}
