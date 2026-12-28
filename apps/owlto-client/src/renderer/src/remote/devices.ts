import type { PeerLink } from '@owlto/sdk/shared/peers'
import type {
  RemoteClient,
  RemoteDevice,
  RemoteOverview,
  RemoteRelayMac
} from '@owlto/sdk/shared/remote'

/** What the Devices page can tell a device is: only a phone registers for notifications. */
export type DeviceKind = 'mac' | 'phone' | 'unknown'

/**
 * One physical device on the Devices page, whatever it does with this Mac. The overview keeps
 * each relation in its own list; a device in several of them is still one entry here.
 */
export type DeviceEntry = {
  /** Stable React key: the device id, or the relay mailbox of an account Mac never paired. */
  key: string
  /** Null for a Mac that is only on the relay account. */
  deviceId: string | null
  /** Null for an account Mac whose sign-in is gone. */
  name: string | null
  kind: DeviceKind
  online: boolean
  /** Its pairing to use this Mac, allowed or turned away. */
  client: RemoteClient | null
  /** This Mac's pairing to open it. */
  device: RemoteDevice | null
  /** Router collaboration with it, while the experiment is on. */
  link: PeerLink | null
  /** Its entry on this Mac's relay account. */
  relayMac: RemoteRelayMac | null
}

/** A pairing made on its own whose safety code the user has not compared yet. */
export function needsCheck(entry: DeviceEntry): boolean {
  return entry.client?.verified === false || entry.device?.verified === false
}

/**
 * The devices that may have to pair again when this Mac moves to another relay: its phones,
 * and paired devices that never said what they are, such as a phone without notifications.
 * Empty while no relay was set up, since nothing goes through one then.
 */
export function devicesToPairAgain(overview: RemoteOverview): DeviceEntry[] {
  const { relay } = overview
  if (!relay.enabled && !relay.server.custom && relay.account.status !== 'signed-in') return []
  return deviceEntries(overview, null, true).filter(
    (entry) => entry.client !== null && entry.kind !== 'mac'
  )
}

/** The six digits both devices show for each other. */
export function entrySafetyCode(entry: DeviceEntry): string | null {
  return entry.client?.safetyCode ?? entry.device?.safetyCode ?? null
}

/** Paired devices first, then account Macs still pairing; each group by name, then by key. */
function compare(a: DeviceEntry, b: DeviceEntry): number {
  const paired = Number(b.deviceId !== null) - Number(a.deviceId !== null)
  if (paired) return paired
  return (a.name ?? '').localeCompare(b.name ?? '') || a.key.localeCompare(b.key)
}

/**
 * Merges the overview's relations into one entry per device. Pairings and links share the
 * device id; Macs on the relay account match by the mailbox either pairing carries. Links
 * are left out while the collaboration experiment is off.
 */
export function deviceEntries(
  overview: RemoteOverview,
  relayMacs: RemoteRelayMac[] | null,
  collaboration: boolean
): DeviceEntry[] {
  const byId = new Map<string, DeviceEntry>()
  const entry = (deviceId: string, name: string): DeviceEntry => {
    let found = byId.get(deviceId)
    if (!found) {
      found = {
        key: deviceId,
        deviceId,
        name,
        kind: 'unknown',
        online: false,
        client: null,
        device: null,
        link: null,
        relayMac: null
      }
      byId.set(deviceId, found)
    }
    return found
  }
  for (const device of overview.devices) {
    const found = entry(device.deviceId, device.name)
    found.device = device
    found.name = device.name
  }
  for (const client of overview.clients) entry(client.deviceId, client.name).client = client
  if (collaboration) for (const link of overview.peers) entry(link.deviceId, link.name).link = link

  const entries = [...byId.values()]
  const byMailbox = new Map<string, DeviceEntry>()
  for (const found of entries) {
    const mailbox = found.device?.mailbox ?? found.client?.mailbox
    if (mailbox) byMailbox.set(mailbox, found)
  }
  for (const mac of relayMacs ?? []) {
    if (mac.thisMac) continue
    const found = byMailbox.get(mac.mailbox)
    if (found) found.relayMac = mac
    else
      entries.push({
        key: mac.mailbox,
        deviceId: null,
        name: mac.name,
        kind: 'mac',
        online: mac.online,
        client: null,
        device: null,
        link: null,
        relayMac: mac
      })
  }
  for (const found of entries) {
    if (found.deviceId === null) continue
    found.kind =
      found.device || found.link || found.relayMac || found.client?.mailbox
        ? 'mac'
        : found.client?.notifications
          ? 'phone'
          : 'unknown'
    found.online =
      found.client?.connected === true ||
      found.device?.status === 'online' ||
      found.link?.online === true
  }
  return entries.sort(compare)
}
