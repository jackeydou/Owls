import { hostname, networkInterfaces } from 'node:os'
import type { AppEvent, Failure } from '../../shared/app.js'
import type { Attachment } from '../../shared/attachments.js'
import type { DeviceDirectory } from '../../shared/devices.js'
import type { PeerLink } from '../../shared/peers.js'
import type { RelayServer } from '../../shared/relay-server.js'
import {
  DEFAULT_RELAY_URL,
  formatRemoteAddress,
  formatRemoteInvite,
  isRemoteEvent,
  parseRemoteInvite,
  REMOTE_PORT,
  type RemoteEvent,
  type RemoteMethod,
  type RemoteNetworkAddress,
  type RemoteOverview,
  type RemotePaired,
  type RemoteRelayMac,
  type RemoteRelayProvider,
  remoteMethodSchemas,
  remotePairSchema
} from '../../shared/remote.js'
import { OwltoError } from '../app/errors.js'
import type { GitHubCredentialStore } from '../github/auth.js'
import type { SecretCipher } from '../router/credentials.js'
import {
  AccountPairing,
  type AccountPairNote,
  type AccountPairRequest,
  accountPairNoteSchema,
  accountPairRequestSchema
} from './account-pairing.js'
import {
  type Dial,
  type DialRelay,
  HostLinks,
  LINK_PROBE_MS,
  type LookupRendezvous
} from './client.js'
import {
  exportPrivateKey,
  generateKeyPair,
  importKeyPair,
  type KeyPair,
  pairSafetyCode
} from './crypto.js'
import type { DirectoryTransport } from './device-directory.js'
import type { Me } from './handshake.js'
import { KeepAwake, type KeepAwakePower } from './keep-awake.js'
import type { PeerMethod } from './peer-methods.js'
import type { PeerTransport } from './peer-service.js'
import { newRelayToken, RelayListener, type RelayQueuedItem, type RelayRoute } from './relay.js'
import { RelayAccount } from './relay-account.js'
import { fetchRelayServer } from './relay-server.js'
import { openFromClient, type PushMessage, sealPush } from './sealed.js'
import {
  DIRECTORY_METHOD,
  HostServer,
  type Listen,
  PAIR_BACK_METHOD,
  type RegisterPush,
  type RemoteHostApi
} from './server.js'
import type { RemoteStore } from './store.js'

export type RemoteServiceDeps = {
  store: RemoteStore
  cipher: SecretCipher
  deviceId: string
  appVersion: string
  api: RemoteHostApi
  /** The persisted remote access switch. */
  accessEnabled: () => boolean
  saveAccess: (enabled: boolean) => void
  /** The persisted switch for connections through the relay. */
  relayEnabled: () => boolean
  saveRelay: (enabled: boolean) => void
  /** The persisted switch that keeps this Mac awake on power while remote access is on. */
  keepAwakeEnabled: () => boolean
  saveKeepAwake: (enabled: boolean) => void
  /** Electron's power APIs; tests leave it out. */
  power?: KeepAwakePower
  listen: Listen
  dial: Dial
  dialRelay: DialRelay
  lookupRendezvous: LookupRendezvous
  dropItem: (route: RelayRoute, item: string) => Promise<void>
  /** Reads a staged attachment, to copy it to a host along with a message. */
  readAttachment: (attachment: Attachment) => Promise<Uint8Array>
  /** Where the relay session is kept, encrypted with `cipher`: the credentials table. */
  credentials: GitHubCredentialStore
  /** Requests to GitHub and the relay's account routes; tests stand in for both. */
  relayHttp?: typeof fetch
  /**
   * Whether turning the relay on needs a relay sign-in first. On for the Owlto relay; tests
   * against a relay without accounts turn it off.
   */
  relaySignInRequired?: boolean
  /** The Owlto relay's base URL for this build; tests run their own. */
  relayUrl?: string
  /** A relay the user deployed themselves, from settings; null uses `relayUrl`. */
  relayServer?: () => RelayServer | null
  saveRelayServer?: (server: RelayServer | null) => void
  toFailure: (error: unknown) => Failure
  /** The overview changed: devices, connections, pairing, or listening. */
  changed: (overview: RemoteOverview) => void
  /** An event from a host this device drives. */
  remoteEvent: (deviceId: string, event: RemoteEvent) => void
  /** Answers a cross-device collaboration request from a paired Mac; refused without it. */
  peer?: (deviceId: string, method: PeerMethod, params: unknown) => Promise<unknown>
  /** Connections to or from paired devices opened or closed. */
  connectionsChanged?: () => void
  /** Cross-device collaboration links, for the overview. */
  peerLinks?: () => PeerLink[]
  /** This Mac's projects and mini apps by name, for the Macs that drive it. */
  directory?: () => DeviceDirectory
  port?: number
  deviceName?: () => string
  addresses?: () => RemoteNetworkAddress[]
  now?: () => Date
}

/** This Mac's name as other devices see it: the host name without `.local`. */
export function localDeviceName(): string {
  return hostname().replace(/\.local$/i, '') || 'Mac'
}
/** This Mac's IPv4 addresses another device might reach it at, recommended ones first. */
export function localAddresses(): RemoteNetworkAddress[] {
  return listAddresses(networkInterfaces())
}

/** Wi-Fi and Ethernet ports: `en*` on macOS, `eth*` / `wl*` / `enp*` on Linux. */
const PHYSICAL_INTERFACE = /^(en|eth|wl)/
/** Tailscale hands out addresses from the carrier-grade NAT block, 100.64.0.0/10. */
function isTailscale(address: string): boolean {
  const [first, second] = address.split('.').map(Number)
  return first === 100 && second >= 64 && second < 128
}

/**
 * The non-loopback IPv4 addresses, Wi-Fi, Ethernet, and Tailscale first. Bridges and other
 * virtual interfaces (Docker, VM hosts, VPNs other than Tailscale) usually cannot be reached
 * from another device, but stay in the list so people can pick one when the first fails.
 */
export function listAddresses(
  interfaces: Partial<
    Record<string, { address: string; family: string | number; internal: boolean }[]>
  >
): RemoteNetworkAddress[] {
  const found = new Map<string, RemoteNetworkAddress>()
  for (const [name, list] of Object.entries(interfaces))
    for (const entry of list ?? []) {
      if ((entry.family !== 'IPv4' && entry.family !== 4) || entry.internal) continue
      if (found.has(entry.address)) continue
      const recommended = PHYSICAL_INTERFACE.test(name) || isTailscale(entry.address)
      found.set(entry.address, { host: entry.address, interface: name, recommended })
    }
  return [...found.values()].sort(
    (a, b) =>
      Number(b.recommended) - Number(a.recommended) ||
      a.host.localeCompare(b.host, 'en', { numeric: true })
  )
}

/**
 * Remote Router: this device as a host (paired devices drive its Router) and as a
 * client (it drives the Routers of hosts it paired with). Both directions use the same
 * key pair, handshake, and messages; only the transport differs later (TCP or relay).
 */
/** Messages left on the relay are dropped after a week, as the relay does. */
/** How the relay marks an invite left by another of the account's Macs. */
const INTRODUCE_FROM = 'introduce:'
const parseJsonText = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
const QUEUE_MAX_AGE_MS = 7 * 24 * 60 * 60_000
/**
 * How often to look for a network change (another Wi-Fi, a VPN coming up). Electron's main
 * process has no event for it, and reading the interfaces is cheap.
 */
const NETWORK_CHECK_MS = 10_000

/** The addresses as one comparable string. */
function networkSignature(addresses: RemoteNetworkAddress[]): string {
  return addresses
    .map((each) => `${each.interface}=${each.host}`)
    .sort()
    .join(',')
}

export class RemoteService {
  private identity: Promise<KeyPair> | null = null
  private queueWork: Promise<void> = Promise.resolve()
  private relay: RelayListener | null = null
  private readonly account: RelayAccount
  /** The switch was turned on while signed out: turn the relay on once the sign-in lands. */
  private enableAfterSignIn = false
  private relayError: string | null = null
  private readonly ownRelayUrl: string
  private listenError: string | null = null
  private networkWatch: NodeJS.Timeout | null = null
  private readonly server: HostServer
  private readonly links: HostLinks
  private readonly accountPairing: AccountPairing
  private readonly keepAwake: KeepAwake | null
  private readonly port: number
  private readonly now: () => Date
  constructor(private readonly deps: RemoteServiceDeps) {
    this.port = deps.port ?? REMOTE_PORT
    this.now = deps.now ?? (() => new Date())
    this.ownRelayUrl = deps.relayUrl ?? DEFAULT_RELAY_URL
    this.keepAwake = deps.power
      ? new KeepAwake(deps.power, () => deps.keepAwakeEnabled() && this.server.listening())
      : null
    const me = () => this.me()
    const changed = () => this.changed()
    this.account = new RelayAccount({
      store: deps.credentials,
      cipher: deps.cipher,
      relayUrl: () => this.relayUrl(),
      deviceName: () => this.name(),
      http: deps.relayHttp,
      changed: () => this.accountChanged()
    })
    this.server = new HostServer({
      store: deps.store,
      me,
      api: deps.api,
      listen: deps.listen,
      toFailure: deps.toFailure,
      changed,
      now: this.now,
      relay: () => {
        const mailbox = this.relay ? this.deps.store.relayIdentity()?.mailbox : null
        return mailbox
          ? {
              url: this.relayUrl(),
              name: this.relayName(),
              custom: this.customRelay() !== null,
              mailbox
            }
          : null
      },
      ticketsChanged: () => this.relay?.pushTickets(),
      rendezvous: () => this.relay?.rendezvous() ?? null,
      registerPush: (deviceId, push) => this.registerPush(deviceId, push),
      peer: (deviceId, method, params) => this.peer(deviceId, method, params),
      relayLogin: () => this.relayLogin(),
      pairBack: (deviceId, invite) => this.pairBack(deviceId, invite),
      directory: deps.directory,
      // A Mac that just reached this one is up, so this Mac's own link to it need not wait.
      clientConnected: (deviceId) => this.links.nudge(deviceId)
    })
    this.links = new HostLinks({
      store: deps.store,
      me,
      dial: deps.dial,
      dialRelay: deps.dialRelay,
      relayUrl: () => this.relayUrl(),
      lookupRendezvous: deps.lookupRendezvous,
      dropItem: deps.dropItem,
      toFailure: deps.toFailure,
      changed,
      event: deps.remoteEvent,
      peer: (deviceId, method, params) => this.peer(deviceId, method, params),
      relayLogin: () => this.relayLogin(),
      ticketRefused: () => this.accountPairing.recheck(),
      now: this.now
    })
    this.accountPairing = new AccountPairing({
      ready: () =>
        this.server.listening() &&
        this.relay?.status().state === 'online' &&
        this.relayLogin() !== null,
      busy: () => this.server.userPairing(),
      macs: async () => {
        const macs = await this.account.macs()
        // The relay sees each Mac's own connection: one it lists online can be reached now.
        this.links.nudgeMailboxes(
          new Set(macs.filter((mac) => mac.online && !mac.thisMac).map((mac) => mac.mailbox))
        )
        return macs
      },
      clientMailboxes: () =>
        new Set(
          deps.store.peers('client').flatMap((p) => (p.relayMailbox ? [p.relayMailbox] : []))
        ),
      inviteOpen: (mailbox) => this.server.inviteOpen(mailbox),
      lostMailboxes: () => this.lostMailboxes(),
      requestInvite: (mailbox) => {
        const note: AccountPairRequest = { v: 1, kind: 'account-pair-request' }
        return this.account.introduce(mailbox, JSON.stringify(note))
      },
      introduce: (mailbox) => this.introduce(mailbox),
      pairInvite: async (invite) => {
        const parsed = parseRemoteInvite(invite)
        if (!parsed || 'host' in parsed) return
        // Paired on the relay's word alone: the safety code still needs a look from the user.
        await this.links.pair({ invite: parsed }, false)
        this.changed()
      }
    })
  }

  /** Listens when remote access was on, and connects to paired hosts. Failures show in the overview. */
  start(): void {
    const account = this.account.load().catch(() => {})
    this.watchNetwork()
    this.accountPairing.start()
    if (this.deps.accessEnabled())
      void this.listen().then(
        () => (this.deps.relayEnabled() ? this.startRelay() : undefined),
        () => {}
      )
    if (this.deps.store.peers('host').length)
      // Hosts are asked for their relay route with this Mac's login, so that loads first.
      void Promise.all([this.me(), account]).then(
        () => this.links.start(),
        () => {}
      )
  }
  close(): void {
    if (this.networkWatch) clearInterval(this.networkWatch)
    this.networkWatch = null
    this.accountPairing.close()
    this.account.close()
    this.keepAwake?.close()
    this.stopRelay()
    this.server.stop()
    this.links.close()
  }
  /** The Mac switched between battery and power. */
  powerChanged(): void {
    this.keepAwake?.update()
    this.changed()
  }
  async setKeepAwake(enabled: boolean): Promise<RemoteOverview> {
    this.deps.saveKeepAwake(enabled)
    this.keepAwake?.update()
    return this.changed()
  }
  /**
   * Reconnects right away after the Mac wakes or its network changes. A relay socket that
   * still looks online is checked with a ping first, since sleep can end it silently.
   */
  wake(): void {
    this.relay?.reconnectNow()
    this.links.wake()
  }
  overview(): RemoteOverview {
    const own = this.deps.store.identity()?.publicKey ?? null
    return {
      deviceId: this.deps.deviceId,
      deviceName: this.name(),
      listening: this.server.listening(),
      listenError: this.listenError,
      port: this.port,
      addresses: this.server.listening() ? (this.deps.addresses ?? localAddresses)() : [],
      pairing: this.server.pairingState(),
      justPaired: this.server.justPairedState(),
      keepAwake: {
        enabled: this.deps.keepAwakeEnabled(),
        active: this.keepAwake?.active() ?? false
      },
      relay: {
        enabled: this.deps.relayEnabled(),
        state: this.relay ? this.relay.status().state : 'off',
        error: this.relay ? this.relay.status().error : this.relayError,
        since: this.relay?.status().since ?? null,
        retryAt: this.relay?.status().retryAt ?? null,
        account: this.account.state(),
        server: {
          url: this.relayUrl(),
          name: this.relayName(),
          custom: this.customRelay() !== null,
          accounts: this.signInRequired(),
          // The Owlto relay holds Owlto's APNs key.
          push: this.customRelay()?.push ?? true
        },
        signInToEnable: this.enableAfterSignIn
      },
      clients: this.deps.store.peers('client').map((peer) => ({
        deviceId: peer.deviceId,
        name: peer.name,
        pairedAt: peer.pairedAt,
        lastSeenAt: peer.lastSeenAt,
        connected: this.server.connected(peer.deviceId),
        notifications: peer.pushToken !== null,
        allowed: peer.allowed,
        mailbox: peer.relayMailbox,
        safetyCode: own ? pairSafetyCode(own, peer.publicKey) : null,
        verified: peer.verified
      })),
      devices: this.links.devices().map((device) => {
        const peer = this.deps.store.peer(device.deviceId, 'host')
        return {
          ...device,
          safetyCode: own && peer ? pairSafetyCode(own, peer.publicKey) : null,
          verified: peer?.verified ?? true
        }
      }),
      peers: this.deps.peerLinks?.() ?? []
    }
  }
  async setAccess(enabled: boolean): Promise<RemoteOverview> {
    this.deps.saveAccess(enabled)
    if (enabled) {
      await this.listen()
      if (this.deps.relayEnabled()) await this.startRelay()
    } else {
      this.stopRelay()
      this.server.stop()
      this.listenError = null
    }
    return this.changed()
  }
  /** Turns connections through the relay on or off; they also need remote access. */
  async setRelay(enabled: boolean): Promise<RemoteOverview> {
    if (enabled && this.signInRequired()) {
      await this.account.load()
      if (this.account.state().status !== 'signed-in') {
        // The sign-in is asked for here, when the user wants the relay; nothing is saved
        // until it lands.
        this.enableAfterSignIn = true
        return this.changed()
      }
    }
    if (!enabled && this.enableAfterSignIn) {
      this.enableAfterSignIn = false
      if (this.account.state().status === 'pending') this.account.cancelSignIn()
    }
    this.saveRelay(enabled)
    if (enabled && this.server.listening()) await this.startRelay()
    else if (!enabled) this.stopRelay()
    return this.changed()
  }
  /**
   * Moves this Mac to a relay the user deployed (checked with its `/v1/info` first) or back
   * to the Owlto relay. The sign-in belongs to the old relay, so it ends there. The mailbox
   * and tickets stay: a new relay takes them on the first connect, so devices that reach
   * this Mac directly learn the new route; devices that only came through the old relay have
   * to pair again.
   */
  async setRelayServer(url: string | null): Promise<RemoteOverview> {
    const next = url === null ? null : await fetchRelayServer(url, this.deps.relayHttp)
    const target = next?.url ?? this.ownRelayUrl
    const sameRelay = target === this.relayUrl()
    if (!this.deps.saveRelayServer) throw new OwltoError('remote_unsupported')
    if (sameRelay) {
      // Same address: refresh what it said about itself, keep everything else.
      this.deps.saveRelayServer(next && target !== this.ownRelayUrl ? next : null)
      return this.changed()
    }
    const wasOn = this.deps.relayEnabled() || this.enableAfterSignIn
    this.stopRelay()
    this.enableAfterSignIn = false
    await this.account.load()
    if (this.account.state().status === 'pending') this.account.cancelSignIn()
    if (this.account.state().status === 'signed-in') await this.account.signOut()
    if (this.deps.relayEnabled()) this.saveRelay(false)
    this.deps.saveRelayServer(next && target !== this.ownRelayUrl ? next : null)
    if (wasOn) return this.setRelay(true)
    return this.changed()
  }
  /** The relay this Mac uses now. */
  private relayUrl(): string {
    return this.customRelay()?.url ?? this.ownRelayUrl
  }
  /** The name a relay the user deployed gave itself; null for the Owlto relay. */
  private relayName(): string | null {
    return this.customRelay()?.name ?? null
  }
  private customRelay(): RelayServer | null {
    return this.deps.relayServer?.() ?? null
  }
  /** The Owlto relay needs a sign-in; a relay the user deployed says whether it does. */
  private signInRequired(): boolean {
    if (this.deps.relaySignInRequired === false) return false
    return this.customRelay()?.accounts ?? true
  }
  startPairing(): RemoteOverview {
    this.server.startPairing()
    return this.changed()
  }
  cancelPairing(): RemoteOverview {
    this.server.cancelPairing()
    return this.changed()
  }
  /** Hides the just-paired device's safety code once the user compared it. */
  dismissJustPaired(): RemoteOverview {
    this.server.dismissJustPaired()
    return this.changed()
  }
  /** Forgets a device that could drive this one and closes its connections. */
  revokeClient(deviceId: string): RemoteOverview {
    if (this.server.justPairedState()?.deviceId === deviceId) this.server.dismissJustPaired()
    this.deps.store.removePeer(deviceId, 'client')
    this.server.disconnect(deviceId)
    this.relay?.pushTickets()
    return this.changed()
  }
  /** Lets a paired client use this Mac, or turns it away while keeping the pairing. */
  verifyDevice(deviceId: string): RemoteOverview {
    this.deps.store.saveVerified(deviceId, true)
    return this.changed()
  }
  setClientAllowed(deviceId: string, allowed: boolean): RemoteOverview {
    if (!this.deps.store.peer(deviceId, 'client'))
      throw new OwltoError('request_unavailable', 'This device is not paired.')
    this.deps.store.saveClientAllowed(deviceId, allowed)
    if (!allowed) this.server.disconnect(deviceId)
    this.relay?.pushTickets()
    return this.changed()
  }
  /**
   * Pairs by address and code, or from an invite (a `RemotePair`); the input is checked here.
   * Then this Mac sends the other one an invite back, so each can use the other.
   */
  async pair(input: unknown): Promise<RemotePaired> {
    const device = await this.links.pair(remotePairSchema.parse(input))
    this.changed()
    void this.sendPairBack(device.deviceId)
    return device
  }
  /** Sends a Mac this one just paired with an invite to this Mac, on the same network. */
  private async sendPairBack(deviceId: string): Promise<void> {
    const address = (this.deps.addresses ?? localAddresses)()[0]
    if (!this.server.listening() || !address || this.server.userPairing()) return
    try {
      const pairing = this.server.startPairing({ mailbox: null })
      if (!pairing.key) return
      const invite = formatRemoteInvite({
        host: formatRemoteAddress({ host: address.host, port: this.port }),
        code: pairing.code,
        key: pairing.key
      })
      await this.links.request(deviceId, PAIR_BACK_METHOD, { invite })
    } catch {
      // The other Mac can still pair with this one by code; nothing else depends on it.
    }
  }
  /** A Mac that just paired with this one sent an invite to itself: pair back with it. */
  private async pairBack(deviceId: string, text: string): Promise<void> {
    if (this.deps.store.peer(deviceId, 'host')) return
    const invite = parseRemoteInvite(text)
    if (!invite || !('host' in invite))
      throw new OwltoError('invalid_request', 'Not a same-network invite.')
    const device = await this.links.pair({ invite })
    // The invite must lead back to the Mac that sent it, not to some other device.
    if (device.deviceId !== deviceId) this.links.remove(device.deviceId)
    this.changed()
  }
  removeDevice(deviceId: string): RemoteOverview {
    this.links.remove(deviceId)
    return this.changed()
  }
  /**
   * Reconnects to one device because the user asked: checks this Mac's own relay connection,
   * pings the device's connections both ways (closing the ones that died quietly), and dials
   * this Mac's link to it at once.
   */
  async reconnectDevice(deviceId: string): Promise<RemoteOverview> {
    this.relay?.reconnectNow()
    await Promise.all([this.links.reconnect(deviceId), this.server.probe(deviceId, LINK_PROBE_MS)])
    return this.changed()
  }
  /** Connects to the relay again at once, when the user asks after it went offline. */
  async relayRetry(): Promise<RemoteOverview> {
    if (this.relay) this.relay.retryNow()
    else if (this.deps.relayEnabled() && this.server.listening()) await this.startRelay()
    return this.changed()
  }
  /** Starts the relay's GitHub sign-in; its code shows in the overview. */
  async relaySignIn(provider: RemoteRelayProvider): Promise<RemoteOverview> {
    await this.account.signIn(provider)
    return this.overview()
  }
  relayCancelSignIn(): RemoteOverview {
    this.account.cancelSignIn()
    return this.overview()
  }
  /** Signs out of the relay; the relay goes off with it, since it needs a sign-in. */
  async relaySignOut(): Promise<RemoteOverview> {
    this.enableAfterSignIn = false
    await this.account.signOut()
    if (this.deps.relayEnabled()) {
      this.deps.saveRelay(false)
      this.stopRelay()
    }
    return this.changed()
  }
  relayMacs(): Promise<RemoteRelayMac[]> {
    return this.account.macs()
  }
  relayRemoveMac(mailbox: string): Promise<RemoteRelayMac[]> {
    return this.account.removeMac(mailbox)
  }
  /** Runs one host method on a paired device. The request is checked here and again on the host. */
  async call(deviceId: string, method: RemoteMethod, params: unknown): Promise<unknown> {
    if (method === 'sendRouter') {
      const input = remoteMethodSchemas.sendRouter.parse(params)
      if (!input.attachments.length) return this.links.sendOrQueue(deviceId, input)
      // Files live on this Mac: copy each to the host, then send the message with the
      // host's copies. A message with files is not queued while the host is away.
      const attachments: Attachment[] = []
      for (const attachment of input.attachments) {
        const data = await this.deps.readAttachment(attachment)
        attachments.push(
          (await this.links.request(deviceId, 'stageAttachment', {
            name: attachment.name,
            mimeType: attachment.mimeType,
            data: Buffer.from(data).toString('base64')
          })) as Attachment
        )
      }
      return this.links.request(deviceId, 'sendRouter', { ...input, attachments })
    }
    remoteMethodSchemas[method].parse(params ?? undefined)
    return this.links.request(deviceId, method, params ?? null)
  }
  /**
   * Sends a sealed notification to every paired phone that registered for them and is not
   * connected right now (a connected phone shows the request itself).
   */
  async notifyClients(message: PushMessage): Promise<void> {
    const relay = this.relay
    if (!relay || relay.status().state !== 'online') return
    for (const peer of this.deps.store.peers('client')) {
      if (!peer.pushToken || !peer.pushKey || this.server.connected(peer.deviceId)) continue
      const opened = await this.deps.cipher.decrypt(peer.pushKey).catch(() => null)
      if (!opened) continue
      relay.push(
        peer.pushToken,
        peer.pushSandbox,
        sealPush(message, Buffer.from(opened.plain, 'base64url'))
      )
    }
  }
  private async registerPush(deviceId: string, push: RegisterPush): Promise<void> {
    this.deps.store.savePush(
      deviceId,
      push ? { ...push, key: await this.deps.cipher.encrypt(push.key) } : null
    )
  }
  /**
   * Runs the messages clients left on the relay while this host was away, oldest first per
   * client. Each runs at most once: its sequence number must be above the last one run.
   */
  private queued(items: RelayQueuedItem[]): void {
    this.queueWork = this.queueWork.then(() => this.runQueued(items)).catch(() => {})
  }
  private async runQueued(all: RelayQueuedItem[]): Promise<void> {
    // Invites from the account's other Macs come through the relay, not from clients.
    const introductions = all.filter((item) => item.from.startsWith(INTRODUCE_FROM))
    for (const item of introductions) {
      const value = parseJsonText(item.item)
      const note = accountPairNoteSchema.safeParse(value)
      if (note.success) void this.accountPairing.received(note.data)
      else if (accountPairRequestSchema.safeParse(value).success)
        this.inviteRequested(item.from.slice(INTRODUCE_FROM.length))
    }
    const items = all.filter((item) => !item.from.startsWith(INTRODUCE_FROM))
    const me = await this.me()
    const clientKey = (id: string) => this.deps.store.peer(id, 'client')?.publicKey ?? null
    const opened = items
      .map((item) => ({ id: item.id, opened: openFromClient(item.item, me.identity, clientKey) }))
      .sort(
        (a, b) =>
          (a.opened?.from ?? '').localeCompare(b.opened?.from ?? '') ||
          (a.opened?.message.seq ?? 0) - (b.opened?.message.seq ?? 0)
      )
    const handled: string[] = []
    for (const { id, opened: item } of opened) {
      handled.push(id)
      if (!item) continue
      const peer = this.deps.store.peer(item.from, 'client')
      if (!peer || item.message.seq <= peer.queueSeq) continue
      this.deps.store.saveQueueSeq(item.from, 'client', item.message.seq)
      if (this.now().getTime() - item.message.at > QUEUE_MAX_AGE_MS) continue
      try {
        await this.deps.api.sendRouter(remoteMethodSchemas.sendRouter.parse(item.message.params))
      } catch {
        // The thread may be gone or archived by now; the message cannot run, so it is dropped.
      }
    }
    this.relay?.ack([...introductions.map((item) => item.id), ...handled])
  }
  /** Passes this device's events to the devices driving it. */
  observe(event: AppEvent): void {
    if (isRemoteEvent(event)) this.server.observe(event)
  }

  /**
   * Saves the relay switch. Turning it on turns keep-awake on too: a Mac that sleeps or naps
   * drops its relay socket, and a phone on another network then cannot reach it. People can
   * turn keep-awake off again on its own.
   */
  private saveRelay(enabled: boolean): void {
    if (enabled && !this.deps.relayEnabled()) this.deps.saveKeepAwake(true)
    this.deps.saveRelay(enabled)
  }
  /** Calls `wake` when this Mac's addresses change, as when it joins another network. */
  private watchNetwork(): void {
    if (this.networkWatch) return
    const read = () => networkSignature((this.deps.addresses ?? localAddresses)())
    let last = read()
    this.networkWatch = setInterval(() => {
      const now = read()
      if (now === last) return
      last = now
      this.wake()
    }, NETWORK_CHECK_MS)
    this.networkWatch.unref?.()
  }
  private name(): string {
    return (this.deps.deviceName ?? localDeviceName)()
  }
  private async listen(): Promise<void> {
    try {
      // Every handshake needs this device's key from the keychain. Open it before listening, so
      // a keychain problem shows here instead of as a silent timeout on the other Mac.
      await this.me().catch((error: unknown) => {
        throw new OwltoError(
          'secure_storage_unavailable',
          `Owlto could not open this Mac's device key in the keychain${error instanceof Error && error.message ? `: ${error.message}` : '.'}`
        )
      })
      await this.server.start(this.port)
      this.listenError = null
    } catch (error) {
      this.listenError =
        error instanceof OwltoError
          ? error.message
          : (error as NodeJS.ErrnoException).code === 'EADDRINUSE'
            ? `Port ${this.port} is in use by another app.`
            : error instanceof Error
              ? error.message
              : 'Owlto could not listen for other devices.'
      this.changed()
      throw error
    }
  }
  /** Connects this host to its relay mailbox, making the mailbox on first use. */
  private async startRelay(): Promise<void> {
    if (this.relay) return
    try {
      await this.me()
      let saved = this.deps.store.relayIdentity()
      let secret: string | null = null
      if (saved) {
        const opened = await this.deps.cipher.decrypt(saved.secret).catch(() => null)
        secret = opened?.plain ?? null
      }
      if (!saved || !secret) {
        // No mailbox yet, or its secret no longer opens: start a new one. Clients get its
        // route the next time they connect directly, or pair again.
        secret = newRelayToken()
        saved = { mailbox: newRelayToken(), secret: await this.deps.cipher.encrypt(secret) }
        this.deps.store.saveRelayIdentity(saved)
      }
      this.relayError = null
      this.relay = new RelayListener({
        url: this.relayUrl(),
        mailbox: saved.mailbox,
        secret,
        tickets: () => this.server.tickets(),
        pairingTicket: () => this.server.pairingTicket(),
        session: () => this.account.session(),
        accept: (frames) => this.server.accept(frames),
        queued: (items) => this.queued(items),
        pushGone: (token) => this.deps.store.dropPushToken(token),
        changed: () => this.relayChanged()
      })
      this.relay.start()
    } catch (error) {
      this.relayError = error instanceof Error ? error.message : 'relay_unavailable'
      this.changed()
    }
  }
  /**
   * The relay turned a session down. When it was the stored one, the Mac has to sign in
   * again; when a sign-in finished after that attempt began, connect again with it.
   */
  private relayChanged(): void {
    const relay = this.relay
    if (relay?.status().state === 'online') void this.accountPairing.check()
    if (relay?.status().error === 'relay_login') {
      const current = this.account.loadedSession()
      if (current && relay.shownSession() === current) this.account.invalidate()
      else if (current) this.restartRelay()
    }
    this.changed()
  }
  /**
   * A relay that stopped for want of a sign-in, or because this Mac was removed from the
   * account, connects again once there is a new sign-in. Signing out needs nothing here:
   * the relay disconnects the host itself.
   */
  private accountChanged(): void {
    void this.accountPairing.check()
    if (this.enableAfterSignIn && this.account.state().status === 'signed-in') {
      this.enableAfterSignIn = false
      this.saveRelay(true)
      if (this.server.listening()) void this.startRelay()
    }
    const relay = this.relay
    const current = this.account.loadedSession()
    if (
      relay &&
      current &&
      relay.shownSession() !== current &&
      relay.status().state === 'offline' &&
      (relay.status().error === 'relay_login' || relay.status().error === 'relay_denied')
    )
      this.restartRelay()
    this.changed()
  }
  private restartRelay(): void {
    this.stopRelay()
    void this.startRelay()
  }
  private stopRelay(): void {
    this.relay?.close()
    this.relay = null
    this.relayError = null
  }
  private changed(): RemoteOverview {
    this.keepAwake?.update()
    const overview = this.overview()
    this.deps.changed(overview)
    this.deps.connectionsChanged?.()
    return overview
  }
  private peer(deviceId: string, method: PeerMethod, params: unknown): Promise<unknown> {
    if (!this.deps.peer)
      return Promise.reject(new OwltoError('remote_unsupported', 'This Owlto cannot collaborate.'))
    return this.deps.peer(deviceId, method, params)
  }
  /**
   * Paired Macs as cross-device collaboration reaches them: through this Mac's link when it
   * drives the other one, else back over the other Mac's connection to this one.
   */
  peerTransport(): PeerTransport {
    const store = this.deps.store
    const isHost = (id: string) => store.peer(id, 'host') !== null
    return {
      hosts: () => store.peers('host').map((p) => ({ deviceId: p.deviceId, name: p.name })),
      paired: (id) => isHost(id) || store.peer(id, 'client') !== null,
      online: (id) => (isHost(id) && this.links.online(id)) || this.server.connected(id),
      request: (id, method, params) =>
        isHost(id) && (this.links.online(id) || !this.server.connected(id))
          ? this.links.request(id, method, params)
          : this.server.request(id, method, params),
      deviceName: () => this.name()
    }
  }
  /** The Macs this one drives, as the Router's list of the user's other Macs reaches them. */
  directoryTransport(): DirectoryTransport {
    return {
      hosts: () =>
        this.deps.store.peers('host').map((p) => ({ deviceId: p.deviceId, name: p.name })),
      online: (id) => this.links.online(id),
      directory: (id) => this.links.request(id, DIRECTORY_METHOD, null)
    }
  }
  /** This Mac's relay account login, while signed in. */
  private relayLogin(): string | null {
    const state = this.account.state()
    return state.status === 'signed-in' ? state.login : null
  }
  /** Mailboxes of the paired Macs that `HostLinks` has no working relay route for. */
  private lostMailboxes(): Set<string> {
    const { store } = this.deps
    const mailboxes = this.links.withoutRoute().flatMap((id) => {
      // A lost route took the mailbox with it; the pairing the other way still names it.
      const mailbox = store.peer(id, 'host')?.relayMailbox ?? store.peer(id, 'client')?.relayMailbox
      return mailbox ? [mailbox] : []
    })
    return new Set(mailboxes)
  }
  /** An account Mac asks for a new invite. One the user turned away gets none. */
  private inviteRequested(mailbox: string): void {
    const client = this.deps.store.peers('client').find((p) => p.relayMailbox === mailbox)
    if (client?.allowed) this.accountPairing.inviteRequested(mailbox)
  }
  /**
   * Opens a silent pairing invite and leaves it on the relay for another of this account's
   * Macs, which pairs from it on its own. The invite closes as any other does.
   */
  private async introduce(mailbox: string): Promise<void> {
    const invite = this.server.startPairing({ mailbox }).invite
    if (!invite) {
      this.server.cancelPairing()
      throw new OwltoError('remote_relay_login', 'Turn on internet connections first.')
    }
    const note: AccountPairNote = { v: 1, kind: 'account-pair', name: this.name(), invite }
    try {
      await this.account.introduce(mailbox, JSON.stringify(note))
    } catch (error) {
      this.server.cancelPairing()
      throw error
    }
  }
  private me(): Promise<Me> {
    this.identity ??= this.loadIdentity().catch((error) => {
      // A later try may succeed, e.g. once the keychain unlocks.
      this.identity = null
      throw error
    })
    return this.identity.then((identity) => ({
      deviceId: this.deps.deviceId,
      name: this.name(),
      appVersion: this.deps.appVersion,
      identity
    }))
  }
  /** The device key pair, made on first use; the private key is stored only encrypted. */
  private async loadIdentity(): Promise<KeyPair> {
    const saved = this.deps.store.identity()
    const reason = await this.deps.cipher.unavailable()
    if (reason) throw new OwltoError('secure_storage_unavailable', reason)
    if (saved) {
      const opened = await this.deps.cipher.decrypt(saved.secret).catch(() => null)
      if (opened) {
        const pair = importKeyPair(opened.plain)
        if (opened.stale)
          this.deps.store.saveIdentity({
            ...saved,
            secret: await this.deps.cipher.encrypt(opened.plain)
          })
        return pair
      }
      // The keychain works but no longer opens the key (its keychain item was replaced), so the
      // device starts over with a new key. Pairings were bound to the old one: pair again.
      for (const peer of this.deps.store.peers('host')) this.links.remove(peer.deviceId)
      for (const peer of this.deps.store.peers('client')) this.revokeClient(peer.deviceId)
      this.deps.store.saveRelayIdentity(null)
    }
    const pair = generateKeyPair()
    const secret = await this.deps.cipher.encrypt(exportPrivateKey(pair.privateKey))
    this.deps.store.saveIdentity({ publicKey: pair.publicKey, secret })
    return pair
  }
}
