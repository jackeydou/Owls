import type { Router } from '@owlto/sdk/shared/app'
import { channelsOf } from '@owlto/sdk/shared/conversation'
import type { RouterWorker } from '@owlto/sdk/shared/router'
import { useMemo } from 'react'
import { useAppStore } from '../app/store'
import { useDeviceFilter, useFleetMode, useFleetStore } from '../remote/fleet'
import { useRemoteStore } from '../remote/store'
import { useViewingStore } from '../remote/viewing'
import { useRouterStore } from './store'

/** A channel in the sidebar, with the device that runs it and that device's threads. */
export type DeviceChannel = {
  channel: Router
  /** The device as the backend names it: null for this Mac, else a paired device's id. */
  owner: string | null
  /** Whether the window shows this channel's device now. */
  viewed: boolean
  online: boolean
  /** The device's threads and workers, for the row's busy state. */
  routers: Router[]
  workers: RouterWorker[]
}

/**
 * Every channel the sidebar lists. Outside fleet mode it is the shown device's. In fleet mode
 * it is the channels of every device in the device filter that runs one conversation: the
 * shown device first, from its live stores, then the others from the fleet, by device name.
 * A channel still runs on its own Mac, so opening another device's switches the window there.
 */
export function useAllChannels(): DeviceChannel[] {
  const fleet = useFleetMode()
  const viewing = useViewingStore((s) => s.deviceId)
  const overview = useRemoteStore((s) => s.overview)
  const filter = useDeviceFilter()
  const routers = useRouterStore((s) => s.routers)
  const workers = useRouterStore((s) => s.workers)
  const local = useFleetStore((s) => s.local)
  const remote = useFleetStore((s) => s.remote)
  const localSingle = useAppStore((s) => s.settings.features.singleThread)
  return useMemo(() => {
    const viewed = channelsOf(routers).map(
      (channel): DeviceChannel => ({
        channel,
        owner: viewing,
        viewed: true,
        online: true,
        routers,
        workers
      })
    )
    if (!fleet || !overview) return viewed
    const viewedId = viewing ?? overview.deviceId
    const others = [
      { id: overview.deviceId, name: overview.deviceName, online: true },
      ...overview.devices.map((d) => ({
        id: d.deviceId,
        name: d.name,
        online: d.status === 'online'
      }))
    ]
      .filter((d) => d.id !== viewedId && (!filter || filter.includes(d.id)))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    const rest = others.flatMap((device): DeviceChannel[] => {
      const owner = device.id === overview.deviceId ? null : device.id
      const threads = owner ? remote[owner] : local
      // Channels belong to single-thread mode; this Mac reads its own setting.
      if (!threads || !(owner ? threads.singleThread : localSingle)) return []
      // Threads another device only knows of belong to the device that runs them.
      const own = threads.routers.filter((r) => r.deviceId === device.id)
      return channelsOf(own).map((channel) => ({
        channel,
        owner,
        viewed: false,
        online: device.online,
        routers: threads.routers,
        workers: threads.workers
      }))
    })
    return [...viewed, ...rest]
  }, [fleet, overview, viewing, filter, routers, workers, local, remote, localSingle])
}
