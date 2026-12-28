import { createServer, type Server } from 'node:net'
import { z } from 'zod'
import type { Failure } from '../../shared/app.js'
import type { DeviceDirectory } from '../../shared/devices.js'
import {
  formatRelayCode,
  formatRemoteInvite,
  PAIRING_CODE_TTL_MS,
  type RemoteEvent,
  type RemoteJustPaired,
  type RemoteMethod,
  type RemotePairing,
  type RemoteResults,
  remoteMethodSchemas
} from '../../shared/remote.js'
import { OwltoError } from '../app/errors.js'
import { newPairingCode } from './crypto.js'
import { type FrameChannel, SocketFrames } from './frames.js'
import { HandshakeError, type Me, respond } from './handshake.js'
import { isPeerMethod, type PeerMethod } from './peer-methods.js'
import { newRelayToken, relayTicketHash } from './relay.js'
import { RemoteCallError, RpcConnection } from './rpc.js'
import { NEW_PEER_EXTRAS, type RemoteStore } from './store.js'

/** What a host does for a request; params are already checked against the method's schema. */
export type RemoteHostApi = {
  [M in RemoteMethod]: (
    params: ReturnType<(typeof remoteMethodSchemas)[M]['parse']>
  ) => RemoteResults[M] | Promise<RemoteResults[M]>
}

/** Accepts frame channels, as TCP does; tests pass an in-memory listener. */
export type Listen = (
  port: number,
  accept: (frames: FrameChannel) => void
) => Promise<{ close(): void }>

export const tcpListen: Listen = (port, accept) =>
  new Promise((resolve, reject) => {
    const server: Server = createServer((socket) => accept(new SocketFrames(socket)))
    server.once('error', reject)
    server.listen(port, () => {
      server.off('error', reject)
      resolve({ close: () => server.close() })
    })
  })

/** Failed pairing attempts before the code stops working, so it cannot be guessed online. */
const PAIRING_ATTEMPTS = 5
/** Handshakes allowed at once; more are dropped before any work. */
const MAX_HANDSHAKES = 8
/** How long a session update may wait, so a streaming worker sends a few frames a second, not dozens. */
const SESSION_COALESCE_MS = 250

type Client = { deviceId: string; rpc: RpcConnection }

/**
 * Asked by a client after it connects, outside the Router API: where to find this host on
 * the relay, with a fresh ticket for it. Null while this host does not use the relay.
 */
export const RELAY_ROUTE_METHOD = 'relayRoute'
/** `name` labels a relay the user deployed; older clients ignore it. */
export type RelayRouteReply = {
  url: string
  name: string | null
  mailbox: string
  ticket: string
} | null
/**
 * A Mac asks with its relay account login; a phone asks with nothing. The relay links only
 * Macs on one account, so a Mac on another account gets no route. When only one side has a
 * login, nobody can tell yet whether the accounts match (a sign-in may still be loading, or
 * just ended), so the request fails and both sides keep what they have. (A relay without
 * accounts, as in tests, has no login on either side.)
 */
const relayRouteParamsSchema = z.object({ login: z.string().max(200).nullable() }).optional()

/**
 * Sent by a phone outside the Router API: where to push its notifications and the key to
 * seal them with. Null stops them.
 */
export const REGISTER_PUSH_METHOD = 'registerPush'
export const registerPushSchema = z
  .object({
    token: z.string().regex(/^[0-9a-f]{32,200}$/),
    /** 32 random bytes, base64url, that only this host and the phone hold. */
    key: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    /** A debug build's token goes to APNs' sandbox. */
    sandbox: z.boolean()
  })
  .nullable()
export type RegisterPush = z.infer<typeof registerPushSchema>

/**
 * Sent by a Mac right after it paired with this one by code on the same network: an invite
 * to itself, so this Mac pairs back and each can use the other.
 */
export const PAIR_BACK_METHOD = 'pairBack'
export const pairBackSchema = z.object({ invite: z.string().max(2048) })

/**
 * Sent by a Mac that drives this one, outside the Router API: the names of this Mac's
 * projects and mini apps, so its Router knows what lives here. A host that predates it
 * answers `remote_unsupported`.
 */
export const DIRECTORY_METHOD = 'directory'

export type HostServerDeps = {
  store: RemoteStore
  me: () => Promise<Me>
  api: RemoteHostApi
  listen: Listen
  toFailure: (error: unknown) => Failure
  /** Paired devices or their connections changed. */
  changed: () => void
  now: () => Date
  /**
   * This host's relay base URL and mailbox, while it uses the relay; null otherwise. `name`
   * and `custom` describe a relay the user deployed, which phones show by its name.
   */
  relay: () => { url: string; name: string | null; custom: boolean; mailbox: string } | null
  /** The tickets that may reach this host through the relay changed. */
  ticketsChanged: () => void
  /** A client registered or dropped its push token. */
  registerPush: (deviceId: string, push: RegisterPush) => Promise<void>
  /** The relay's rendezvous code for a pairing ticket, once the relay gave one. */
  rendezvous: () => { ticket: string; code: string } | null
  /** Answers a cross-device collaboration request (`peer.*`) from a paired device. */
  peer: (deviceId: string, method: PeerMethod, params: unknown) => Promise<unknown>
  /** This Mac's relay account login, while signed in. */
  relayLogin: () => string | null
  /** Pairs back with a Mac that just paired with this one, from the invite it sent. */
  pairBack: (deviceId: string, invite: string) => Promise<void>
  /** This Mac's projects and mini apps by name, for the Macs that drive it. */
  directory?: () => DeviceDirectory
  /** A paired device just connected, so it is up right now. */
  clientConnected?: (deviceId: string) => void
}

/** An invite opened for another Mac rather than for the user; `mailbox` names an account Mac. */
export type SilentPairing = { mailbox: string | null }

/** How long the just-paired device and its safety code stay on screen. */
const JUST_PAIRED_MS = 5 * 60_000

/**
 * The host side of Remote Router: listens for paired devices, runs the pairing code,
 * answers their requests through the narrow `RemoteHostApi`, and streams events to them.
 */
export class HostServer {
  private listener: { close(): void } | null = null
  private pairing:
    | (Omit<RemotePairing, 'invite' | 'relayCode' | 'key'> & {
        attempts: number
        timer: NodeJS.Timeout
        /** A one-time relay ticket for the device that pairs from the invite. */
        ticket: string | null
        /**
         * An invite another Mac pairs from on its own, so nobody types its code and it is not
         * shown: one left for a Mac on this relay account (known then by its mailbox), or one
         * sent back to a Mac that just paired with this one on the same network.
         */
        silent: SilentPairing | null
      })
    | null = null
  private justPaired: (RemoteJustPaired & { timer: NodeJS.Timeout }) | null = null
  /** This device's public key, read at start, for invites. */
  private publicKey: string | null = null
  private clients = new Set<Client>()
  private handshakes = 0
  private pendingSessions = new Map<string, RemoteEvent>()
  private sessionTimer: NodeJS.Timeout | null = null
  constructor(private readonly deps: HostServerDeps) {}

  listening(): boolean {
    return this.listener !== null
  }
  async start(port: number): Promise<void> {
    if (this.listener) return
    // The key is made before the first device can connect, so a failure shows here.
    this.publicKey = (await this.deps.me()).identity.publicKey
    this.listener = await this.deps.listen(port, (frames) => this.accept(frames))
  }
  stop(): void {
    this.cancelPairing()
    this.dismissJustPaired()
    this.listener?.close()
    this.listener = null
    for (const client of this.clients) client.rpc.close()
    this.clients.clear()
  }
  pairingState(): RemotePairing | null {
    if (!this.pairing || this.pairing.silent) return null
    return this.invite()
  }
  /** Whether the user opened a pairing code that is still waiting. */
  userPairing(): boolean {
    return this.pairing !== null && this.pairing.silent === null
  }
  /** Whether an invite left for the account Mac at `mailbox` is still waiting. */
  inviteOpen(mailbox: string): boolean {
    return this.pairing?.silent?.mailbox === mailbox
  }
  private invite(): RemotePairing | null {
    if (!this.pairing) return null
    const { code, expiresAt, ticket } = this.pairing
    const relay = this.deps.relay()
    const invite =
      relay && ticket && this.publicKey
        ? formatRemoteInvite({
            relay: relay.url,
            mailbox: relay.mailbox,
            ticket,
            code,
            key: this.publicKey,
            ...(relay.name ? { relayName: relay.name } : {})
          })
        : null
    const meet = this.deps.rendezvous()
    // Phones look typed codes up on the Owlto relay only, so a relay the user deployed
    // pairs by QR code or invite link, which carry its address.
    const relayCode =
      meet && ticket && meet.ticket === ticket && !relay?.custom
        ? formatRelayCode({ rendezvous: meet.code, code })
        : null
    return { code, expiresAt, invite, relayCode, key: this.publicKey ?? null }
  }
  /** The open pairing's one-time relay ticket; null when not pairing or not on the relay. */
  pairingTicket(): string | null {
    return this.pairing?.ticket ?? null
  }
  justPairedState(): RemoteJustPaired | null {
    if (!this.justPaired) return null
    const { deviceId, name, safetyCode } = this.justPaired
    return { deviceId, name, safetyCode }
  }
  /** Hides the just-paired notice, as after the user checked the digits or removed it. */
  dismissJustPaired(): void {
    if (this.justPaired) clearTimeout(this.justPaired.timer)
    this.justPaired = null
  }
  /**
   * Hashes of the relay tickets that may connect now: paired clients this Mac still lets in,
   * and a pairing invite.
   */
  tickets(): string[] {
    const hashes = this.deps.store
      .peers('client')
      .flatMap((peer) => (peer.relayTicketHash && peer.allowed ? [peer.relayTicketHash] : []))
    if (this.pairing?.ticket) hashes.push(relayTicketHash(this.pairing.ticket))
    return [...new Set(hashes)].sort()
  }
  /**
   * Opens a pairing code. A silent one is an invite for another Mac that pairs from it on its
   * own, so it is not shown here; one for an account Mac goes through the relay.
   */
  startPairing(silent: SilentPairing | null = null): RemotePairing {
    if (!this.listener)
      throw new OwltoError('remote_unsupported', 'Turn on remote access before pairing a device.')
    if (silent?.mailbox && !this.deps.relay())
      throw new OwltoError('remote_relay_login', 'Turn on internet connections first.')
    this.cancelPairing()
    if (!silent) this.dismissJustPaired()
    const expiresAt = new Date(this.deps.now().getTime() + PAIRING_CODE_TTL_MS).toISOString()
    const timer = setTimeout(() => {
      this.cancelPairing()
      this.deps.changed()
    }, PAIRING_CODE_TTL_MS)
    timer.unref?.()
    const ticket = this.deps.relay() ? newRelayToken() : null
    this.pairing = { code: newPairingCode(), expiresAt, attempts: 0, timer, ticket, silent }
    if (ticket) this.deps.ticketsChanged()
    const state = this.invite()
    if (!state) throw new OwltoError('storage_error')
    return state
  }
  cancelPairing(): void {
    if (!this.pairing) return
    clearTimeout(this.pairing.timer)
    const hadTicket = this.pairing.ticket !== null
    this.pairing = null
    if (hadTicket) this.deps.ticketsChanged()
  }
  connected(deviceId: string): boolean {
    for (const client of this.clients) if (client.deviceId === deviceId) return true
    return false
  }
  /** Sends a request to a connected device over its own connection, as for a peer reply. */
  async request(deviceId: string, method: string, params: unknown): Promise<unknown> {
    const client = [...this.clients].find((c) => c.deviceId === deviceId)
    if (!client) throw new OwltoError('remote_offline')
    try {
      return await client.rpc.request(method, params)
    } catch (error) {
      if (error instanceof RemoteCallError) throw new OwltoError(error.failure.code, error.message)
      throw error
    }
  }
  /**
   * Pings a device's connections and closes the ones that do not answer within `timeoutMs`,
   * so a connection that died quietly stops showing the device as online.
   */
  async probe(deviceId: string, timeoutMs: number): Promise<void> {
    const mine = [...this.clients].filter((client) => client.deviceId === deviceId)
    await Promise.all(mine.map((client) => client.rpc.probe(timeoutMs)))
  }
  /** Drops a device's connections, as after revoking it. */
  disconnect(deviceId: string): void {
    for (const client of [...this.clients]) if (client.deviceId === deviceId) client.rpc.close()
  }
  /** Sends a host event to every connected device. */
  observe(event: RemoteEvent): void {
    if (!this.clients.size) return
    if (event.type === 'session') {
      this.pendingSessions.set(event.session.id, event)
      this.sessionTimer ??= setTimeout(() => this.flushSessions(), SESSION_COALESCE_MS)
      return
    }
    // Any other event may depend on a session update, so those go first.
    this.flushSessions()
    this.broadcast(event)
  }
  private flushSessions(): void {
    if (this.sessionTimer) clearTimeout(this.sessionTimer)
    this.sessionTimer = null
    const pending = [...this.pendingSessions.values()]
    this.pendingSessions.clear()
    for (const event of pending) this.broadcast(event)
  }
  private broadcast(event: RemoteEvent): void {
    for (const client of this.clients) client.rpc.event(event)
  }

  /** Answers a connection from any transport: TCP, or a pipe from the relay. */
  accept(frames: FrameChannel): void {
    void this.answerConnection(frames)
  }
  private async answerConnection(frames: FrameChannel): Promise<void> {
    if (this.handshakes >= MAX_HANDSHAKES) {
      frames.close()
      return
    }
    this.handshakes++
    let opened: Awaited<ReturnType<typeof respond>>
    try {
      opened = await respond(frames, await this.deps.me(), {
        knownKey: (deviceId) => this.deps.store.peer(deviceId, 'client')?.publicKey ?? null,
        pairingCode: () => this.pairing?.code ?? null,
        pairingFailed: () => {
          if (!this.pairing) return
          this.pairing.attempts++
          if (this.pairing.attempts >= PAIRING_ATTEMPTS) {
            this.cancelPairing()
            this.deps.changed()
          }
        }
      })
    } catch (error) {
      if (!(error instanceof HandshakeError)) frames.close()
      return
    } finally {
      this.handshakes--
    }
    if (!this.listener) {
      // Remote access went off, or the app is closing, while the handshake ran.
      frames.close()
      return
    }
    const { channel, peer, paired, safetyCode } = opened
    const at = this.deps.now().toISOString()
    const known = this.deps.store.peer(peer.deviceId, 'client')
    if (!paired && known && !known.allowed) {
      // Turned away in Settings: it stays paired, but gets no connection.
      frames.close()
      return
    }
    if (paired) {
      const silent = this.pairing?.silent ?? null
      // The code is spent once a device proves it; a second device needs a new code.
      this.cancelPairing()
      this.deps.store.savePeer({
        deviceId: peer.deviceId,
        role: 'client',
        name: peer.name,
        publicKey: peer.publicKey,
        host: null,
        port: null,
        pairedAt: at,
        lastSeenAt: at,
        relayUrl: null,
        relayMailbox: null,
        relayTicket: null,
        relayTicketHash: null,
        ...NEW_PEER_EXTRAS
      })
      if (silent) {
        // A Mac the relay vouched for, or one the user just paired with from the other side:
        // there are no digits to compare here.
        // The relay only vouches for the account, so the user still compares the safety code.
        if (silent.mailbox) {
          this.deps.store.saveClientMailbox(peer.deviceId, silent.mailbox)
          // Pairing again with the same key keeps a safety code the user already compared.
          const compared = known?.publicKey === peer.publicKey && known.verified
          this.deps.store.saveVerified(peer.deviceId, compared, 'client')
        }
      } else {
        this.dismissJustPaired()
        const timer = setTimeout(() => {
          this.dismissJustPaired()
          this.deps.changed()
        }, JUST_PAIRED_MS)
        timer.unref?.()
        this.justPaired = { deviceId: peer.deviceId, name: peer.name, safetyCode, timer }
      }
    } else this.deps.store.seen(peer.deviceId, 'client', peer.name, at)
    const client: Client = {
      deviceId: peer.deviceId,
      rpc: new RpcConnection(
        channel,
        {
          request: (method, params) => this.answer(peer.deviceId, method, params),
          event: () => {}
        },
        this.deps.toFailure
      )
    }
    this.clients.add(client)
    client.rpc.onClose(() => {
      this.clients.delete(client)
      this.deps.changed()
    })
    this.deps.changed()
    this.deps.clientConnected?.(peer.deviceId)
  }
  private async answer(deviceId: string, method: string, params: unknown): Promise<unknown> {
    // Revoking closes the connection, but a request may already be on its way.
    if (!this.deps.store.peer(deviceId, 'client'))
      throw new OwltoError('remote_identity_changed', 'This device was removed.')
    if (method === RELAY_ROUTE_METHOD)
      return this.relayRoute(deviceId, relayRouteParamsSchema.parse(params ?? undefined))
    if (isPeerMethod(method)) return this.deps.peer(deviceId, method, params ?? null)
    if (method === PAIR_BACK_METHOD) {
      await this.deps.pairBack(deviceId, pairBackSchema.parse(params).invite)
      return null
    }
    if (method === DIRECTORY_METHOD) {
      if (!this.deps.directory) throw new OwltoError('remote_unsupported')
      return this.deps.directory()
    }
    if (method === REGISTER_PUSH_METHOD) {
      await this.deps.registerPush(deviceId, registerPushSchema.parse(params ?? null))
      return null
    }
    if (!Object.hasOwn(remoteMethodSchemas, method))
      throw new OwltoError('remote_unsupported', 'This action only works on the device itself.')
    const name = method as RemoteMethod
    const input = remoteMethodSchemas[name].parse(params ?? undefined)
    const run = this.deps.api[name] as (input: unknown) => unknown
    return await run(input)
  }
  /**
   * The client's relay ticket, issued on first ask and the same on every later one. A new
   * ticket on every connect left a client whose reply got lost (it lost the connection, or
   * went to the background) holding a ticket the relay no longer took; a client that pairs
   * through the relay has no other way back, so it was cut off until it paired again.
   */
  private relayRoute(
    deviceId: string,
    asker: z.infer<typeof relayRouteParamsSchema>
  ): RelayRouteReply {
    const relay = this.deps.relay()
    if (!relay) return null
    const peer = this.deps.store.peer(deviceId, 'client')
    const login = this.deps.relayLogin()
    if (asker && (asker.login === null) !== (login === null))
      throw new OwltoError('remote_relay_login', 'Both Macs must be signed in to the relay.')
    if (asker && asker.login !== login) {
      // A Mac on another relay account: it reaches this one only on the same network.
      if (peer?.relayTicket) {
        this.deps.store.saveClientTicket(deviceId, null)
        this.deps.ticketsChanged()
      }
      return null
    }
    if (peer?.relayTicket && peer.relayTicketHash === relayTicketHash(peer.relayTicket))
      return { url: relay.url, name: relay.name, mailbox: relay.mailbox, ticket: peer.relayTicket }
    const ticket = newRelayToken()
    this.deps.store.saveClientTicket(deviceId, ticket)
    this.deps.ticketsChanged()
    return { url: relay.url, name: relay.name, mailbox: relay.mailbox, ticket }
  }
}
