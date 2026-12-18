import { type DeviceAsk, type MapAsk, mapAsks } from '@owlto/sdk/shared/map-asks'
import type { PeerAskStatus } from '@owlto/sdk/shared/peers'
import type { MapDevice, MapNode, WorkerMap } from '@owlto/sdk/shared/worker-map'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useFleetStore } from '../../remote/fleet'
import { useRemoteStore } from '../../remote/store'
import { useViewingStore } from '../../remote/viewing'
import { useRouterStore } from '../store'

/**
 * The asks between the devices on the map: each device's own record of the asks it sent and
 * received, paired up. A thread's project comes from the viewed device's live store, else
 * from the fleet.
 */
export function useMapAsks(map: WorkerMap, devices: MapDevice[] | null, now: number): MapAsk[] {
  const localId = useRemoteStore((s) => s.overview?.deviceId ?? null)
  const viewing = useViewingStore((s) => s.deviceId)
  const local = useFleetStore((s) => s.local)
  const remote = useFleetStore((s) => s.remote)
  const routers = useRouterStore((s) => s.routers)
  return useMemo(() => {
    if (!devices || !localId) return []
    const viewed = viewing ?? localId
    const threadsOf = (device: string) => (device === localId ? local : remote[device])
    const asks: DeviceAsk[] = devices.flatMap(
      (d) => threadsOf(d.id)?.asks.map((ask) => ({ device: d.id, ask })) ?? []
    )
    return mapAsks({
      map,
      asks,
      threadProject: (device, routerId) => {
        const list = device === viewed ? routers : (threadsOf(device)?.routers ?? [])
        const router = list.find((r) => r.id === routerId)
        return router ? router.projectId : undefined
      },
      // The shown device's side of an ask opens without switching the window.
      home: viewed,
      now: new Date(now)
    })
  }, [map, devices, localId, viewing, local, remote, routers, now])
}

/** How an ask's arc and chip read: on its way or at work, waiting on someone, or settled. */
function toneOf(status: PeerAskStatus): 'run' | 'wait' | 'done' | 'bad' {
  if (status === 'approval') return 'wait'
  if (status === 'done') return 'done'
  if (status === 'declined' || status === 'failed') return 'bad'
  return 'run'
}

type Arc = { ask: MapAsk; d: string; mid: { x: number; y: number } }

/**
 * Each arc leaves the bottom of the asking node and lands on the bottom of the node working
 * on it, dipping below both; arcs between the same two nodes stack further down.
 */
function arcsOf(asks: MapAsk[], nodes: ReadonlyMap<string, MapNode>): Arc[] {
  const stacked = new Map<string, number>()
  return asks.flatMap((ask) => {
    const from = nodes.get(ask.from)
    const to = nodes.get(ask.to)
    if (!from || !to) return []
    const pair = [ask.from, ask.to].sort().join(' ')
    const index = stacked.get(pair) ?? 0
    stacked.set(pair, index + 1)
    const x1 = from.x + from.width / 2
    const y1 = from.y + from.height
    const x2 = to.x + to.width / 2
    const y2 = to.y + to.height
    const dip = Math.max(y1, y2) + 70 + Math.abs(x2 - x1) * 0.08 + index * 30
    // The curve's middle, where its chip sits: (P0 + 3·P1 + 3·P2 + P3) / 8.
    const mid = { x: (x1 + x2) / 2, y: (y1 + y2 + 6 * dip) / 8 }
    return [{ ask, d: `M${x1} ${y1} C${x1} ${dip},${x2} ${dip},${x2} ${y2}`, mid }]
  })
}

/** The arcs, drawn under the nodes. */
export function MapAskArcs({
  asks,
  nodes
}: {
  asks: MapAsk[]
  nodes: ReadonlyMap<string, MapNode>
}) {
  if (!asks.length) return null
  return (
    <svg className="map-asks" aria-hidden="true">
      <defs>
        {(['run', 'wait', 'done', 'bad'] as const).map((tone) => (
          <marker
            key={tone}
            id={`map-ask-head-${tone}`}
            className={`map-ask-head ${tone}`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0 0L10 5 0 10z" />
          </marker>
        ))}
      </defs>
      {arcsOf(asks, nodes).map(({ ask, d }) => {
        const tone = toneOf(ask.status)
        return (
          <g key={ask.id}>
            <path className={`map-ask ${tone}`} d={d} markerEnd={`url(#map-ask-head-${tone})`} />
            {tone === 'run' ? <path className="map-ask-flow" d={d} /> : null}
          </g>
        )
      })}
    </svg>
  )
}

/** The chips on the arcs, over the nodes: each opens the thread that shows its ask. */
export function MapAskChips({
  asks,
  nodes,
  onOpen
}: {
  asks: MapAsk[]
  nodes: ReadonlyMap<string, MapNode>
  onOpen(ask: MapAsk): void
}) {
  const { t } = useTranslation()
  if (!asks.length) return null
  return (
    <div className="map-ask-chips">
      {arcsOf(asks, nodes).map(({ ask, mid }) => {
        const tone = toneOf(ask.status)
        const status = t(`peer.status.${ask.status}`)
        return (
          <button
            key={ask.id}
            type="button"
            className={`map-ask-chip ${tone}`}
            style={{ transform: `translate(${mid.x}px, ${mid.y}px) translate(-50%, -50%)` }}
            aria-label={t('remote.map.askLabel', { title: ask.title, status })}
            onClick={() => onOpen(ask)}
          >
            <i aria-hidden />
            <span className="map-ask-title">{ask.title}</span>
            <span className="map-ask-status">{status}</span>
          </button>
        )
      })}
    </div>
  )
}
