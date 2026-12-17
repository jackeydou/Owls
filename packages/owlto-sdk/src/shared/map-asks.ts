import { OPEN_PEER_ASK_STATUSES, type PeerAskStatus, type PeerAskSummary } from './peers.js'
import { projectKey, type WorkerMap } from './worker-map.js'
import { WORKSPACE_ID } from './workspace.js'

/** One device's side of an ask, as that device reported it. */
export type DeviceAsk = { device: string; ask: PeerAskSummary }
/** An ask drawn on the map, from the node that asked to the node working on it. */
export type MapAsk = {
  id: string
  title: string
  status: PeerAskStatus
  from: string
  to: string
  /**
   * The thread that shows the ask, on its device: `home`'s side when it has one, else the
   * receiver's when known.
   */
  thread: { device: string; routerId: string }
}
/** How long a settled ask stays on the map. */
export const SETTLED_ASK_MS = 60 * 60_000

/**
 * Pairs each ask's two sides by id and finds where it starts and ends on the map. It starts
 * at the asking thread's project and ends at the first worker started for it, else the
 * project it is about, else the receiving device's hub; a side this Mac does not know ends
 * at that device's hub. Asks with an end off the map, cancelled asks, and asks settled
 * longer than `SETTLED_ASK_MS` ago are left out. Sorted by id.
 */
export function mapAsks(input: {
  map: WorkerMap
  asks: readonly DeviceAsk[]
  /** A thread's default project on its device (null for none), or undefined when unknown. */
  threadProject(device: string, routerId: string): string | null | undefined
  /** The device whose own thread an ask should open when it is one of the two sides. */
  home?: string
  now: Date
}): MapAsk[] {
  const nodes = new Map(input.map.nodes.map((n) => [n.id, n]))
  const pairs = new Map<string, { out?: DeviceAsk; in?: DeviceAsk }>()
  for (const entry of input.asks) {
    const pair = pairs.get(entry.ask.id) ?? {}
    pair[entry.ask.direction] = entry
    pairs.set(entry.ask.id, pair)
  }
  const hub = (device: string) => `device:${device}`
  const projectNode = (device: string, projectId: string | null) => {
    const id = `project:${projectKey(projectId ?? WORKSPACE_ID, device)}`
    return nodes.has(id) ? id : null
  }
  const since = new Date(input.now.getTime() - SETTLED_ASK_MS).toISOString()
  const drawn: MapAsk[] = []
  for (const id of [...pairs.keys()].sort()) {
    const { out, in: received } = pairs.get(id) ?? {}
    const known = out ?? received
    if (!known) continue
    const asker = out?.device ?? known.ask.deviceId
    const receiver = received?.device ?? known.ask.deviceId
    const latest = [out, received]
      .flatMap((x) => (x ? [x.ask] : []))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
    if (latest.status === 'cancelled') continue
    if (!OPEN_PEER_ASK_STATUSES.includes(latest.status) && latest.updatedAt < since) continue
    let from = hub(asker)
    if (out) {
      const project = input.threadProject(asker, out.ask.routerId)
      if (project !== undefined) from = projectNode(asker, project) ?? from
    }
    const worker = received?.ask.workers.find((w) => nodes.get(w)?.device === receiver)
    const about = received?.ask.projectId ?? out?.ask.projectId ?? null
    const to = worker ?? (about ? projectNode(receiver, about) : null) ?? hub(receiver)
    if (!nodes.has(from) || !nodes.has(to) || from === to) continue
    drawn.push({
      id,
      title: latest.title,
      status: latest.status,
      from,
      to,
      thread:
        out && out.device === input.home && received?.device !== input.home
          ? { device: asker, routerId: out.ask.routerId }
          : received
            ? { device: receiver, routerId: received.ask.routerId }
            : { device: asker, routerId: known.ask.routerId }
    })
  }
  return drawn
}
