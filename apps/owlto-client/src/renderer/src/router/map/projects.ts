import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { Project, Router } from '../../../../shared/app'
import type { RouterWorker } from '../../../../shared/router'
import type { MapDevice, MapProject } from '../../../../shared/worker-map'
import { WORKSPACE_ID, workerHome } from '../../../../shared/workspace'
import { useAppStore } from '../../app/store'
import { useWorkspaceStore } from '../../app/workspace'
import { useDeviceFilter, useFleetMode, useFleetStore } from '../../remote/fleet'
import { useRemoteStore } from '../../remote/store'
import { useViewingStore } from '../../remote/viewing'
import { byRecent } from '../activity'
import { threadHome, useWorkerHomes } from '../homes'
import { useRouterStore } from '../store'

export type WorkerProject = MapProject & {
  router: Router | undefined
  /** The project's record on its device; none for the Workspace. */
  record: Project | undefined
}

type DeviceData = {
  device: string | undefined
  routers: Router[]
  workers: RouterWorker[]
  projects: Project[]
  homes: ReadonlyMap<string, string>
}

function deviceProjects(data: DeviceData, workspaceName: string): WorkerProject[] {
  return [{ id: WORKSPACE_ID, name: workspaceName }, ...data.projects].map((project) => {
    const threads = data.routers
      .filter((r) => threadHome(r.projectId) === project.id)
      .sort(byRecent)
    const own = data.workers.filter((w) => data.homes.get(w.id) === project.id)
    return {
      id: project.id,
      name: project.name,
      router: threads[0],
      record: 'settings' in project ? project : undefined,
      hasConversation: own.length > 0 || threads.some((r) => r.itemCount > 0),
      workers: own,
      ...(data.device ? { device: data.device } : {})
    }
  })
}

/**
 * The Workspace and every project, each with its workers and its latest thread.
 * Threads are global, workers are not; a thread with no default project is the
 * Workspace's, and workers count where `useWorkerHomes` puts them.
 */
export function useWorkerProjects(): WorkerProject[] {
  const { t } = useTranslation()
  const projects = useAppStore((s) => s.projects)
  const routers = useRouterStore((s) => s.routers)
  const workers = useRouterStore((s) => s.workers)
  const homes = useWorkerHomes()
  const workspaceName = t('workspace.name')
  return useMemo(
    () => deviceProjects({ device: undefined, routers, workers, projects, homes }, workspaceName),
    [projects, routers, workers, homes, workspaceName]
  )
}

/**
 * What the map draws. With paired devices it is every device's projects under that device's
 * hub, in the thread list's device filter: the viewed device from its live stores, the
 * others from the fleet. Other devices' workers count by project only, since the Workspace
 * folder that places the rest is known for this Mac alone.
 */
export function useMapProjects(): { projects: WorkerProject[]; devices: MapDevice[] | null } {
  const { t } = useTranslation()
  const fleet = useFleetMode()
  const viewed = useWorkerProjects()
  const overview = useRemoteStore((s) => s.overview)
  const viewing = useViewingStore((s) => s.deviceId)
  const local = useFleetStore((s) => s.local)
  const remote = useFleetStore((s) => s.remote)
  const filter = useDeviceFilter()
  const root = useWorkspaceStore((s) => s.listing?.root ?? null)
  const workspaceName = t('workspace.name')
  return useMemo(() => {
    if (!fleet || !overview) return { projects: viewed, devices: null }
    const viewedId = viewing ?? overview.deviceId
    const devices: MapDevice[] = [
      { id: overview.deviceId, online: true },
      ...[...overview.devices]
        .sort((a, b) => a.name.localeCompare(b.name) || a.deviceId.localeCompare(b.deviceId))
        .map((d) => ({ id: d.deviceId, online: d.status === 'online' }))
    ].filter((d) => !filter || filter.includes(d.id))
    const seen = new Set<string>()
    const projects = devices.flatMap((device) => {
      const list =
        device.id === viewedId
          ? viewed.map((p) => ({ ...p, device: device.id }))
          : fromFleet(device.id, device.id === overview.deviceId ? local : remote[device.id])
      // A worker belongs to one device; a copy another device knows of is drawn once.
      return list.map((p) => {
        const workers = p.workers.filter((w) => !seen.has(w.id))
        for (const w of workers) seen.add(w.id)
        return workers.length === p.workers.length ? p : { ...p, workers }
      })
    })
    return { projects, devices }
    function fromFleet(
      device: string,
      threads: (typeof remote)[string] | null | undefined
    ): WorkerProject[] {
      if (!threads) return []
      const deviceRoot = device === overview?.deviceId ? root : null
      const homes = new Map(
        threads.workers.map((w) => [w.id, workerHome(w, threads.projects, deviceRoot)])
      )
      const routers = threads.routers.filter((r) => r.deviceId === device)
      return deviceProjects(
        { device, routers, workers: threads.workers, projects: threads.projects, homes },
        workspaceName
      )
    }
  }, [fleet, overview, viewing, viewed, local, remote, filter, root, workspaceName])
}
