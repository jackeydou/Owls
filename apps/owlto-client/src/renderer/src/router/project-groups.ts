import type { Project, Router } from '@owlto/sdk/shared/app'
import type { RouterWorker } from '@owlto/sdk/shared/router'
import { workerHome } from '@owlto/sdk/shared/workspace'
import { useMemo } from 'react'
import { useAppStore } from '../app/store'
import { useWorkspaceStore } from '../app/workspace'
import { type DeviceThreads, useDeviceFilter, useFleetMode, useFleetStore } from '../remote/fleet'
import { useRemoteStore } from '../remote/store'
import { useViewingStore } from '../remote/viewing'
import { useWorkerHomes } from './homes'
import { useRouterStore } from './store'
import { workersByHome } from './workers-by-home'

/** One device's part of the Projects list. */
export type ProjectGroup = {
  /** The device's id; null outside fleet mode, where the list is the viewed device alone. */
  device: string | null
  /** The device as the backend names it: null for this Mac, else a paired device's id. */
  owner: string | null
  /** The device's name; empty outside fleet mode. */
  name: string
  online: boolean
  projects: Project[]
  /** The device's threads. */
  routers: Router[]
  /** Workers by home (project id or the Workspace's), newest first. */
  workers: ReadonlyMap<string, RouterWorker[]>
}

/**
 * What the right sidebar's Projects list shows. Outside fleet mode it is the viewed device.
 * In fleet mode it is every device in the thread list's device filter, in the Overview's order:
 * the viewed device from its live stores, the others from the fleet. Only this Mac's
 * Workspace folder is known, so other devices' Workspace workers count by project alone.
 */
/** The Apps project leads a device's projects, right after the Workspace; the rest keep their order. */
export function appsFirst(projects: Project[]): Project[] {
  return [...projects].sort((a, b) => Number(b.fixed === 'apps') - Number(a.fixed === 'apps'))
}

export function useProjectGroups(): ProjectGroup[] {
  const fleet = useFleetMode()
  const viewing = useViewingStore((s) => s.deviceId)
  const overview = useRemoteStore((s) => s.overview)
  const filter = useDeviceFilter()
  const projects = useAppStore((s) => s.projects)
  const routers = useRouterStore((s) => s.routers)
  const workers = useRouterStore((s) => s.workers)
  const homes = useWorkerHomes()
  const local = useFleetStore((s) => s.local)
  const remote = useFleetStore((s) => s.remote)
  const root = useWorkspaceStore((s) => s.listing?.root ?? null)
  return useMemo(() => {
    if (!fleet || !overview)
      return [
        {
          device: null,
          owner: viewing,
          name: '',
          online: true,
          projects: appsFirst(projects),
          routers,
          workers: workersByHome(routers, workers, homes, new Set())
        }
      ]
    const viewedId = viewing ?? overview.deviceId
    const devices = [
      { id: overview.deviceId, name: overview.deviceName, online: true },
      ...[...overview.devices]
        .sort((a, b) => a.name.localeCompare(b.name) || a.deviceId.localeCompare(b.deviceId))
        .map((d) => ({ id: d.deviceId, name: d.name, online: d.status === 'online' }))
    ].filter((d) => !filter || filter.includes(d.id))
    const seen = new Set<string>()
    return devices.map((device): ProjectGroup => {
      const owner = device.id === overview.deviceId ? null : device.id
      const base = { device: device.id, owner, name: device.name, online: device.online }
      if (device.id === viewedId)
        return {
          ...base,
          projects: appsFirst(projects),
          routers,
          workers: workersByHome(routers, workers, homes, seen)
        }
      const threads: DeviceThreads | null | undefined = owner ? remote[owner] : local
      if (!threads) return { ...base, projects: [], routers: [], workers: new Map() }
      const deviceRoot = owner ? null : root
      const deviceHomes = new Map(
        threads.workers.map((w) => [w.id, workerHome(w, threads.projects, deviceRoot)])
      )
      return {
        ...base,
        projects: appsFirst(threads.projects),
        // Threads another device only knows of are drawn with the device that runs them.
        routers: threads.routers.filter((r) => r.deviceId === device.id),
        workers: workersByHome(threads.routers, threads.workers, deviceHomes, seen)
      }
    })
  }, [fleet, overview, viewing, filter, projects, routers, workers, homes, local, remote, root])
}
