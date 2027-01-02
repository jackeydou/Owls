import {
  OPEN_PEER_ASK_STATUSES,
  type PeerAskStatus,
  type PeerAskSummary
} from '@owlto/sdk/shared/peers'

/** One device's side of an ask, as that device reported it. */
export type DeviceAsk = { device: string; ask: PeerAskSummary }
/** An open ask from one device to another, with no work on screen standing for it yet. */
export type OverviewAsk = {
  id: string
  title: string
  status: PeerAskStatus
  /** The device that asked, and the one asked. */
  from: string
  to: string
  /** True when `to` is known here, so its user can allow or turn down the ask from here. */
  answerable: boolean
  /** The thread that shows the ask: the receiver's when known, else the asker's. */
  thread: { device: string; routerId: string }
  createdAt: string
}

/**
 * Pairs each ask's two sides by id and keeps the open ones. The newer side decides the status.
 * An ask whose workers are already listed shows as those workers, so it is left out, as are
 * asks between devices that are not shown. Sorted oldest first.
 */
export function openAsks(
  asks: readonly DeviceAsk[],
  shownDevices: ReadonlySet<string>,
  shownWorkers: ReadonlySet<string>
): OverviewAsk[] {
  const pairs = new Map<string, { out?: DeviceAsk; in?: DeviceAsk }>()
  for (const entry of asks) {
    const pair = pairs.get(entry.ask.id) ?? {}
    pair[entry.ask.direction] = entry
    pairs.set(entry.ask.id, pair)
  }
  const open: OverviewAsk[] = []
  for (const [id, { out, in: received }] of pairs) {
    const known = received ?? out
    if (!known) continue
    const latest = out && received && out.ask.updatedAt > received.ask.updatedAt ? out : known
    if (!OPEN_PEER_ASK_STATUSES.includes(latest.ask.status)) continue
    const from = out?.device ?? known.ask.deviceId
    const to = received?.device ?? known.ask.deviceId
    if (!shownDevices.has(from) && !shownDevices.has(to)) continue
    if (received?.ask.workers.some((worker) => shownWorkers.has(worker))) continue
    open.push({
      id,
      title: latest.ask.title,
      status: latest.ask.status,
      from,
      to,
      answerable: received !== undefined,
      thread: { device: known.device, routerId: known.ask.routerId },
      createdAt: known.ask.createdAt
    })
  }
  return open.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}
