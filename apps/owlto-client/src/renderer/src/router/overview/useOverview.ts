import type { AgentRequest } from '@owlto/sdk/shared/app'
import { workerHome } from '@owlto/sdk/shared/workspace'
import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../../app/store'
import { useWorkspaceStore } from '../../app/workspace'
import {
  glancesFor,
  useDeviceFilter,
  useFleetMode,
  useFleetStore,
  useGlanceStore
} from '../../remote/fleet'
import { useRemoteStore } from '../../remote/store'
import { useViewingStore } from '../../remote/viewing'
import { type LiveLine, liveLine, openRequests } from '../activity'
import { useWorkerHomes } from '../homes'
import { useRouterStore } from '../store'
import { type OverviewAsk, openAsks } from './asks'
import { type Collected, collectTasks, type DeviceSource } from './tasks'
import type { DeviceOf } from './Where'

/**
 * Every shown device's work. With paired devices it is each device in the device filter: the
 * viewed one from its live stores, the others from the fleet. Other devices' workers count by
 * project only, since the Workspace folder that places the rest is known for this Mac alone.
 */
export function useOverviewTasks(): Collected & {
  asks: OverviewAsk[]
  /** The shown devices by owner (null is this Mac), this Mac first. */
  owners: (string | null)[]
  deviceOf: DeviceOf
} {
  const { t } = useTranslation()
  const fleet = useFleetMode()
  const overview = useRemoteStore((s) => s.overview)
  const viewing = useViewingStore((s) => s.deviceId)
  const local = useFleetStore((s) => s.local)
  const remote = useFleetStore((s) => s.remote)
  const filter = useDeviceFilter()
  const projects = useAppStore((s) => s.projects)
  const routers = useRouterStore((s) => s.routers)
  const workers = useRouterStore((s) => s.workers)
  const homes = useWorkerHomes()
  const root = useWorkspaceStore((s) => s.listing?.root ?? null)
  const workspaceName = t('workspace.name')
  const sources = useMemo((): DeviceSource[] => {
    const shown: DeviceSource = { owner: viewing, online: true, projects, routers, workers, homes }
    if (!fleet || !overview) return [shown]
    return [
      { id: overview.deviceId, owner: null, online: true },
      ...[...overview.devices]
        .sort((a, b) => a.name.localeCompare(b.name) || a.deviceId.localeCompare(b.deviceId))
        .map((d) => ({ id: d.deviceId, owner: d.deviceId, online: d.status === 'online' }))
    ]
      .filter((device) => !filter || filter.includes(device.id))
      .map(({ id, owner, online }): DeviceSource => {
        if (owner === viewing)
          return { ...shown, online, routers: routers.filter((r) => r.deviceId === id) }
        const threads = owner ? remote[owner] : local
        if (!threads)
          return { owner, online, projects: [], routers: [], workers: [], homes: new Map() }
        return {
          owner,
          online,
          projects: threads.projects,
          // Threads another device only knows of are shown with the device that runs them.
          routers: threads.routers.filter((r) => r.deviceId === id),
          workers: threads.workers,
          homes: new Map(
            threads.workers.map((w) => [w.id, workerHome(w, threads.projects, owner ? null : root)])
          )
        }
      })
  }, [fleet, overview, filter, viewing, projects, routers, workers, homes, local, remote, root])
  const collected = useMemo(() => collectTasks(sources, workspaceName), [sources, workspaceName])
  const asks = useMemo(() => {
    if (!fleet || !overview) return []
    const idOf = (owner: string | null) => owner ?? overview.deviceId
    const all = [null, ...overview.devices.map((d) => d.deviceId)].flatMap((owner) =>
      ((owner ? remote[owner] : local)?.asks ?? []).map((ask) => ({ device: idOf(owner), ask }))
    )
    return openAsks(
      all,
      new Set(sources.map((source) => idOf(source.owner))),
      new Set(collected.tasks.map((task) => task.worker.id))
    )
  }, [fleet, overview, sources, collected, local, remote])
  const owners = useMemo(() => sources.map((source) => source.owner), [sources])
  const deviceOf = useCallback<DeviceOf>(
    (id) =>
      id === overview?.deviceId
        ? { owner: null, online: true }
        : {
            owner: id,
            online:
              overview?.devices.some((d) => d.deviceId === id && d.status === 'online') ?? false
          },
    [overview]
  )
  return { ...collected, asks, owners, deviceOf }
}

/**
 * The open request of every session that has one, on every device. Keyed on the requests
 * themselves, so a worker's stream of lines never rebuilds the page.
 */
export function useRequests(): ReadonlyMap<string, AgentRequest> {
  const viewing = useViewingStore((s) => s.deviceId)
  const own = useAppStore((s) =>
    s.sessions
      .flatMap((x) => {
        const [request] = openRequests(x)
        return request ? [`${x.id} ${request.id} ${request.status}`] : []
      })
      .join('\n')
  )
  const others = useGlanceStore((s) =>
    Object.entries(s)
      .flatMap(([device, glances]) =>
        device === (viewing ?? '')
          ? []
          : Object.entries(glances).flatMap(([id, { request }]) =>
              request ? [`${device} ${id} ${request.id} ${request.status}`] : []
            )
      )
      .join('\n')
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: both keys stand for the stores read here.
  return useMemo(() => {
    const requests = new Map<string, AgentRequest>()
    for (const [device, glances] of Object.entries(useGlanceStore.getState())) {
      if (device === (viewing ?? '')) continue
      for (const [id, { request }] of Object.entries(glances))
        if (request) requests.set(id, request)
    }
    for (const session of useAppStore.getState().sessions) {
      const [request] = openRequests(session)
      if (request) requests.set(session.id, request)
    }
    return requests
  }, [own, others, viewing])
}

/** What a session is doing right now, on whichever device runs it. */
export function useLiveLine(sessionId: string, owner: string | null): LiveLine | null {
  const viewed = useViewingStore((s) => s.deviceId === owner)
  // One string, so a task renders again when its line changes and not on every streamed delta.
  const own = useAppStore((s) => {
    const line = viewed ? liveLine(s.sessions.find((x) => x.id === sessionId)) : null
    return line ? `${line.kind}\n${line.text}` : ''
  })
  const other = useGlanceStore((s) =>
    viewed ? undefined : glancesFor(s, owner)?.[sessionId]?.line
  )
  return useMemo(() => {
    if (!viewed) return other ?? null
    if (!own) return null
    const [kind, text] = own.split('\n', 2)
    return { kind: kind as LiveLine['kind'], text }
  }, [viewed, own, other])
}
