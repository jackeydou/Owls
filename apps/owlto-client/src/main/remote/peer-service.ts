import { z } from 'zod'
import type { SessionItem } from '../../shared/app.js'
import {
  PEER_ASK_RECENT_MS,
  type PeerAskStatus,
  type PeerAskSummary,
  type PeerEnvelope,
  type PeerIntroduction,
  type PeerIntroductionNote,
  type PeerLink,
  type PeerPermission,
  peerAskSummaries,
  peerEnvelopeSchema,
  type ResolvePeerAsk
} from '../../shared/peers.js'
import { OwltoError } from '../app/errors.js'
import type { InboxEventBody } from '../router/events.js'
import type { PeerBatch, RouterPeers } from '../router/peer-tools.js'
import { PeerIntroductions } from './peer-introductions.js'
import {
  OPEN_OUT,
  type PeerProjects,
  peerItem,
  peerProjectDetail,
  peerProjectList,
  replyEnvelope
} from './peer-items.js'
import type { PeerMethod } from './peer-methods.js'
import { PeerRouterSide } from './peer-router.js'
import type { PeerAskRecord, PeerLinkRecord, PeerStore } from './peer-store.js'

const nameSchema = z.string().trim().min(1).max(100)
const infoReplySchema = z.object({
  state: z.enum(['outgoing', 'incoming', 'active']).nullable(),
  permission: z.enum(['projects', 'conversation', 'trusted']).nullable()
})
const statusReplySchema = z.record(z.string(), z.string())

/** How the Router and the Remote Router connections are reached; desktop.ts wires them. */
export type PeerTransport = {
  /** Paired Macs this one connects to: only those can be asked to link from here. */
  hosts(): { deviceId: string; name: string }[]
  /** Whether a device is paired with this one either way. */
  paired(deviceId: string): boolean
  online(deviceId: string): boolean
  /** Sends one request; fails when the device is not connected. */
  request(deviceId: string, method: PeerMethod, params: unknown): Promise<unknown>
  deviceName(): string
  /** Opens a pairing invite and leaves it, with the token, for another of the account's Macs. */
  introduce(mailbox: string, token: string): Promise<void>
  /** Pairs with a Mac from its invite; returns it with the safety code to compare. */
  pairInvite(invite: string): Promise<{ deviceId: string; name: string; safetyCode: string }>
}
export type PeerRouter = PeerProjects & {
  peerThread(threadId: string | null, title: string): string
  peerDeliver(
    routerId: string,
    item: SessionItem,
    event: InboxEventBody | null,
    wake: boolean
  ): void
  peersChanged(): void
}
export type PeerServiceDeps = {
  store: PeerStore
  transport: PeerTransport
  /** The persisted experiment switch. */
  enabled: () => boolean
  /** Links changed: Settings → Devices shows them. */
  changed: () => void
  /** Tells the user when this Mac's window is not in front; null in tests. */
  notify?: (input: { title: string; body: string; routerId: string | null }) => void
  now?: () => Date
}

/** How often waiting envelopes are sent again while their device is online. */
const RETRY_MS = 60_000

/**
 * Cross-device collaboration. Every envelope goes into a persisted outbox first and stays
 * there until the other Mac answers `peer.deliver`, which it does only after storing it;
 * ids make a resent envelope harmless. After each reconnect both sides compare open asks,
 * so an ask or answer lost on the way is sent again.
 */
export class PeerService implements RouterPeers {
  private router: PeerRouter | null = null
  private readonly online = new Set<string>()
  /** What each linked Mac lets this one do, as it last said; it is set over there. */
  private readonly granted = new Map<string, PeerPermission>()
  private readonly flushing = new Map<string, Promise<void>>()
  private readonly intros: PeerIntroductions
  private readonly routerSide: PeerRouterSide
  private readonly timer: NodeJS.Timeout
  private readonly now: () => Date
  constructor(private readonly deps: PeerServiceDeps) {
    this.now = deps.now ?? (() => new Date())
    this.routerSide = new PeerRouterSide({
      store: deps.store,
      transport: deps.transport,
      enabled: () => deps.enabled(),
      now: () => this.now(),
      router: () => this.router,
      granted: (deviceId) => this.granted.get(deviceId),
      send: (deviceId, envelope) => this.send(deviceId, envelope),
      updateOutAsk: (ask, status) => this.updateOutAsk(ask, status)
    })
    this.intros = new PeerIntroductions({
      introduce: (mailbox, token) => deps.transport.introduce(mailbox, token),
      changed: deps.changed,
      notify: deps.notify,
      now: this.now
    })
    this.timer = setInterval(() => this.retry(), RETRY_MS)
    this.timer.unref?.()
  }
  attachRouter(router: PeerRouter): void {
    this.router = router
    router.peersChanged()
  }
  close(): void {
    clearInterval(this.timer)
  }

  // ── Settings ───────────────────────────────────────────────────────────

  /** Links as Settings → Devices shows them; empty while the experiment is off. */
  links(): PeerLink[] {
    if (!this.deps.enabled()) return []
    return this.deps.store
      .links()
      .filter((link) => this.deps.transport.paired(link.deviceId))
      .map((link) => ({
        deviceId: link.deviceId,
        name: link.name,
        state: link.state,
        permission: link.permission,
        online: this.deps.transport.online(link.deviceId),
        mailbox: link.mailbox
      }))
  }
  /** Other Macs on the relay account that asked to link, while their invites are open. */
  introductionList(): PeerIntroduction[] {
    return this.deps.enabled() ? this.intros.list() : []
  }
  /**
   * Asks another Mac on this relay account to link, without pairing first: the relay passes
   * it a pairing invite for this Mac. When it accepts, it pairs and links at once.
   */
  async introduce(mailbox: string): Promise<void> {
    this.requireEnabled()
    await this.intros.introduce(mailbox)
  }
  /** Another Mac on the account left an introduction on the relay. */
  receiveIntroduction(mailbox: string, note: PeerIntroductionNote): void {
    if (this.deps.enabled()) this.intros.receive(mailbox, note)
  }
  /** Pairs with the Mac that left an introduction and links; returns the safety code. */
  async acceptIntroduction(
    id: string
  ): Promise<{ deviceId: string; name: string; safetyCode: string }> {
    this.requireEnabled()
    const found = this.intros.take(id)
    const paired = await this.deps.transport.pairInvite(found.invite)
    await this.link(paired.deviceId, { token: found.token, mailbox: found.mailbox })
    return paired
  }
  declineIntroduction(id: string): void {
    this.intros.decline(id)
  }
  /** The experiment was switched. */
  settingsChanged(): void {
    this.router?.peersChanged()
    if (this.deps.enabled()) this.connectionsChanged(true)
    this.deps.changed()
  }
  /** Asks a paired Mac this one connects to to link; it shows as waiting until accepted there. */
  async link(
    deviceId: string,
    introduced: { token: string; mailbox: string } | null = null
  ): Promise<void> {
    this.requireEnabled()
    const host = this.deps.transport.hosts().find((h) => h.deviceId === deviceId)
    if (!host) throw new OwltoError('invalid_request', 'Pair with this Mac first.')
    const reply = infoReplySchema.shape.state.parse(
      await this.deps.transport.request(deviceId, 'peer.link', {
        name: this.deps.transport.deviceName(),
        ...(introduced ? { token: introduced.token } : {})
      })
    )
    const existing = this.deps.store.link(deviceId)
    this.saveLink(
      deviceId,
      host.name,
      reply === 'active' ? 'active' : 'outgoing',
      existing,
      introduced?.mailbox
    )
  }
  /** Accepts a Mac that asked to link. */
  async accept(deviceId: string): Promise<void> {
    this.requireEnabled()
    const link = this.deps.store.link(deviceId)
    if (!link || link.state !== 'incoming')
      throw new OwltoError('request_unavailable', 'This Mac is not asking to link.')
    this.saveLink(deviceId, link.name, 'active', link)
    // The other Mac learns it now when connected, else at the next reconnect.
    void this.sync(deviceId)
  }
  /** Declines a request or ends a link, on both Macs when the other is connected. */
  async unlink(deviceId: string): Promise<void> {
    this.deps.store.removeLink(deviceId)
    this.router?.peersChanged()
    this.deps.changed()
    if (this.deps.transport.online(deviceId))
      await this.deps.transport.request(deviceId, 'peer.unlink', null).catch(() => {})
  }
  setPermission(deviceId: string, permission: PeerPermission): void {
    const link = this.deps.store.link(deviceId)
    if (!link) throw new OwltoError('request_unavailable', 'This Mac is not linked.')
    this.deps.store.saveLink({ ...link, permission, updatedAt: this.now().toISOString() })
    this.router?.peersChanged()
    this.deps.changed()
  }
  /** This Mac's open and recently settled asks, both directions, for the map. */
  recentAsks(): PeerAskSummary[] {
    if (!this.deps.enabled()) return []
    const now = this.now()
    const since = new Date(now.getTime() - PEER_ASK_RECENT_MS).toISOString()
    return peerAskSummaries(this.deps.store.asksSince(since), now)
  }
  /** The user allowed or declined an ask that waited for approval. */
  resolveAsk(input: ResolvePeerAsk): void {
    const ask = this.deps.store.ask(input.askId)
    if (!ask || ask.direction !== 'in' || ask.status !== 'approval')
      throw new OwltoError('request_unavailable', 'This ask was already handled.')
    const link = this.deps.store.link(ask.deviceId)
    if (!input.allow || !link) {
      this.declineAsk(ask, link?.name ?? '', 'The user on that Mac declined this ask.')
      return
    }
    this.startAsk(ask, link)
  }

  // ── Connections ────────────────────────────────────────────────────────

  /**
   * Remote Router connections changed. A linked Mac that came online gets its links
   * compared, waiting envelopes sent, and open asks checked.
   */
  connectionsChanged(all = false): void {
    if (!this.deps.enabled()) return
    for (const link of this.deps.store.links()) {
      const online = this.deps.transport.online(link.deviceId)
      const was = this.online.has(link.deviceId)
      if (online) this.online.add(link.deviceId)
      else this.online.delete(link.deviceId)
      if (online && (!was || all)) void this.sync(link.deviceId)
    }
  }
  /** Resends waiting envelopes and picks up permission changes made on the other Mac. */
  private retry(): void {
    if (!this.deps.enabled()) return
    for (const link of this.deps.store.links())
      if (this.deps.transport.online(link.deviceId)) void this.sync(link.deviceId)
  }
  /** Compares links, sends the outbox, and checks open asks with one device. */
  private async sync(deviceId: string): Promise<void> {
    try {
      const reply = infoReplySchema.parse(
        await this.deps.transport.request(deviceId, 'peer.info', null)
      )
      const link = this.deps.store.link(deviceId)
      if (!link) return
      const granted = reply.permission ?? 'projects'
      if (this.granted.get(deviceId) !== granted) {
        this.granted.set(deviceId, granted)
        this.router?.peersChanged()
      }
      if (reply.state === null) {
        // The other Mac forgot this link: it was declined or removed there.
        if (link.state !== 'incoming') {
          this.deps.store.removeLink(deviceId)
          this.router?.peersChanged()
          this.deps.changed()
        }
        return
      }
      if (link.state === 'outgoing' && reply.state === 'active')
        this.saveLink(deviceId, link.name, 'active', link)
      if (this.deps.store.link(deviceId)?.state !== 'active' || reply.state !== 'active') return
      await this.flush(deviceId)
      await this.checkAsks(deviceId)
    } catch {
      // Offline again or an older Owlto; the next reconnect tries again.
    }
  }
  /** Sends one device's outbox in order, stopping at the first failure. */
  private flush(deviceId: string): Promise<void> {
    const running = this.flushing.get(deviceId)
    if (running) return running
    const work = (async () => {
      for (const entry of this.deps.store.outbox(deviceId)) {
        try {
          await this.deps.transport.request(deviceId, 'peer.deliver', { envelope: entry.envelope })
        } catch {
          return
        }
        this.deps.store.confirm(entry.id)
        this.delivered(entry.envelope)
      }
    })().finally(() => this.flushing.delete(deviceId))
    this.flushing.set(deviceId, work)
    return work
  }
  /** An envelope reached the other Mac: an ask moves from sent to delivered. */
  private delivered(envelope: PeerEnvelope): void {
    if (envelope.kind !== 'ask') return
    const ask = this.deps.store.ask(envelope.id)
    if (ask?.status === 'sent') this.updateOutAsk(ask, 'delivered')
  }
  /** Asks the other Mac where this Mac's open asks stand, and resends lost ones. */
  private async checkAsks(deviceId: string): Promise<void> {
    const open = this.deps.store.asks('out', deviceId, OPEN_OUT)
    if (!open.length) return
    const reply = statusReplySchema.parse(
      await this.deps.transport.request(deviceId, 'peer.status', { askIds: open.map((a) => a.id) })
    )
    for (const ask of open) {
      const status = reply[ask.id]
      if (status === 'unknown' && !this.deps.store.queued(ask.id)) {
        const link = this.deps.store.link(deviceId)
        this.deps.store.enqueue(
          deviceId,
          { kind: 'ask', id: ask.id, at: ask.createdAt, text: ask.text, projectId: ask.projectId },
          this.now().toISOString()
        )
        if (link) void this.flush(deviceId)
      } else if (status === 'approval' || status === 'running') {
        if (ask.status !== status) this.updateOutAsk(ask, status)
      }
    }
  }

  // ── Requests from another Mac ──────────────────────────────────────────

  /** Answers a `peer.*` request from a paired device. */
  async handle(deviceId: string, method: PeerMethod, params: unknown): Promise<unknown> {
    if (!this.deps.enabled())
      throw new OwltoError('remote_unsupported', 'Cross-device collaboration is off on this Mac.')
    switch (method) {
      case 'peer.info': {
        const link = this.deps.store.link(deviceId)
        return { state: link?.state ?? null, permission: link?.permission ?? null }
      }
      case 'peer.link': {
        const input = z
          .object({ name: nameSchema, token: z.string().uuid().optional() })
          .parse(params)
        return this.linkRequested(deviceId, input.name, input.token ?? null)
      }
      case 'peer.unlink':
        if (this.deps.store.link(deviceId)) {
          this.deps.store.removeLink(deviceId)
          this.router?.peersChanged()
          this.deps.changed()
        }
        return null
      case 'peer.projects': {
        this.activeLink(deviceId)
        const input = z
          .object({ projectId: z.string().max(200).nullable() })
          .parse(params ?? { projectId: null })
        return input.projectId
          ? peerProjectDetail(this.router, input.projectId)
          : peerProjectList(this.router)
      }
      case 'peer.deliver': {
        const link = this.activeLink(deviceId)
        const { envelope } = z.object({ envelope: peerEnvelopeSchema }).parse(params)
        if (this.deps.store.markSeen(envelope.id, deviceId, this.now()))
          this.receive(link, envelope)
        return null
      }
      case 'peer.status': {
        this.activeLink(deviceId)
        const { askIds } = z.object({ askIds: z.array(z.string().uuid()).max(200) }).parse(params)
        const statuses: Record<string, string> = {}
        for (const id of askIds) {
          const ask = this.deps.store.ask(id)
          statuses[id] =
            ask && ask.direction === 'in' && ask.deviceId === deviceId ? ask.status : 'unknown'
          // A settled ask whose answer was lost on the way gets it again.
          if (ask?.reply && ask.deviceId === deviceId && !this.deps.store.queued(ask.reply.id)) {
            this.deps.store.enqueue(deviceId, ask.reply, this.now().toISOString())
            void this.flush(deviceId)
          }
        }
        return statuses
      }
    }
  }
  private linkRequested(
    deviceId: string,
    name: string,
    token: string | null
  ): PeerLinkRecord['state'] {
    if (!this.deps.transport.paired(deviceId))
      throw new OwltoError('remote_identity_changed', 'This device is not paired.')
    const link = this.deps.store.link(deviceId)
    if (link?.state === 'active') return 'active'
    // This Mac introduced itself: the user asked here, and accepted there.
    const mailbox = token ? this.intros.claim(token) : null
    if (mailbox) {
      this.saveLink(deviceId, name, 'active', link, mailbox)
      return 'active'
    }
    // Both Macs asked: that is consent on both sides.
    const state = link?.state === 'outgoing' ? 'active' : 'incoming'
    this.saveLink(deviceId, name, state, link)
    if (state === 'incoming')
      this.deps.notify?.({
        title: name,
        body: 'wants to link for cross-device collaboration.',
        routerId: null
      })
    return state
  }
  private activeLink(deviceId: string): PeerLinkRecord {
    const link = this.deps.store.link(deviceId)
    if (link?.state !== 'active')
      throw new OwltoError('remote_unsupported', 'This Mac is not linked for collaboration.')
    return link
  }
  /** Handles an envelope stored for the first time. */
  private receive(link: PeerLinkRecord, envelope: PeerEnvelope): void {
    const router = this.router
    if (!router) return
    const at = this.now().toISOString()
    const base = { at, deviceId: link.deviceId, name: link.name }
    switch (envelope.kind) {
      case 'message': {
        const routerId = this.threadFor(link)
        router.peerDeliver(
          routerId,
          peerItem(`peer:${envelope.id}`, envelope.text, link, 'in', 'message', null, null),
          { kind: 'peer_message', ...base, text: envelope.text },
          false
        )
        this.deps.notify?.({ title: link.name, body: envelope.text, routerId })
        return
      }
      case 'ask': {
        const ask: PeerAskRecord = {
          id: envelope.id,
          direction: 'in',
          deviceId: link.deviceId,
          routerId: this.threadFor(link),
          status: 'approval',
          text: envelope.text,
          projectId: envelope.projectId,
          reply: null,
          workers: [],
          createdAt: at,
          updatedAt: at
        }
        if (link.permission === 'projects') {
          this.deps.store.saveAsk(ask)
          this.declineAsk(ask, link.name, 'This Mac only shares its project list with yours.')
          return
        }
        if (link.permission === 'trusted') {
          this.startAsk(ask, link)
          return
        }
        this.deps.store.saveAsk(ask)
        router.peerDeliver(
          ask.routerId,
          peerItem(`peer:${ask.id}`, ask.text, link, 'in', 'ask', ask.id, 'approval'),
          null,
          false
        )
        this.deps.notify?.({ title: link.name, body: ask.text, routerId: ask.routerId })
        return
      }
      case 'reply': {
        const ask = this.deps.store.ask(envelope.askId)
        if (!ask || ask.direction !== 'out' || ask.deviceId !== link.deviceId) return
        const status: PeerAskStatus = envelope.status === 'progress' ? 'running' : envelope.status
        // A late progress reply never reopens an ask that is already settled.
        const settled = ['done', 'declined', 'failed', 'cancelled'].includes(ask.status)
        if (!settled || (ask.status !== 'cancelled' && status !== 'running'))
          this.updateOutAsk(ask, status)
        router.peerDeliver(
          ask.routerId,
          peerItem(
            `peer:${envelope.id}`,
            envelope.text,
            link,
            'in',
            'reply',
            ask.id,
            envelope.status
          ),
          {
            kind: 'peer_reply',
            ...base,
            askId: ask.id,
            status: envelope.status,
            text: envelope.text
          },
          envelope.status !== 'progress'
        )
        return
      }
      case 'cancel': {
        const ask = this.deps.store.ask(envelope.askId)
        if (!ask || ask.direction !== 'in' || ask.deviceId !== link.deviceId) return
        const wasRunning = ask.status === 'running'
        this.deps.store.saveAsk({ ...ask, status: 'cancelled', updatedAt: at })
        router.peerDeliver(
          ask.routerId,
          peerItem(`peer:${ask.id}`, ask.text, link, 'in', 'ask', ask.id, 'cancelled'),
          wasRunning ? { kind: 'peer_cancel', ...base, askId: ask.id } : null,
          wasRunning
        )
      }
    }
  }
  /** Hands an ask to this Mac's Router in the linked Mac's thread. */
  private startAsk(ask: PeerAskRecord, link: PeerLinkRecord): void {
    const at = this.now().toISOString()
    const started = { ...ask, status: 'running' as const, updatedAt: at }
    this.deps.store.saveAsk(started)
    this.router?.peerDeliver(
      ask.routerId,
      peerItem(`peer:${ask.id}`, ask.text, link, 'in', 'ask', ask.id, 'running'),
      {
        kind: 'peer_ask',
        at,
        deviceId: link.deviceId,
        name: link.name,
        askId: ask.id,
        text: ask.text,
        projectId: ask.projectId
      },
      true
    )
    this.send(link.deviceId, replyEnvelope(this.now(), ask.id, 'progress', 'Started.'))
  }
  private declineAsk(ask: PeerAskRecord, name: string, text: string): void {
    const reply = replyEnvelope(this.now(), ask.id, 'declined', text)
    this.deps.store.saveAsk({
      ...ask,
      status: 'declined',
      reply,
      updatedAt: this.now().toISOString()
    })
    if (name)
      this.router?.peerDeliver(
        ask.routerId,
        peerItem(
          `peer:${ask.id}`,
          ask.text,
          { deviceId: ask.deviceId, name },
          'in',
          'ask',
          ask.id,
          'declined'
        ),
        null,
        false
      )
    this.send(ask.deviceId, reply)
  }
  private updateOutAsk(ask: PeerAskRecord, status: PeerAskStatus): void {
    const updated = { ...ask, status, updatedAt: this.now().toISOString() }
    this.deps.store.saveAsk(updated)
    const link = this.deps.store.link(ask.deviceId)
    this.router?.peerDeliver(
      ask.routerId,
      peerItem(
        `peer:${ask.id}`,
        ask.text,
        { deviceId: ask.deviceId, name: link?.name ?? '' },
        'out',
        'ask',
        ask.id,
        status
      ),
      null,
      false
    )
  }
  private threadFor(link: PeerLinkRecord): string {
    if (!this.router) throw new OwltoError('storage_error')
    const threadId = this.router.peerThread(link.threadId, link.name)
    if (threadId !== link.threadId)
      this.deps.store.saveLink({ ...link, threadId, updatedAt: this.now().toISOString() })
    return threadId
  }
  /** Queues an envelope and sends it now when its device is online. */
  private send(deviceId: string, envelope: PeerEnvelope): 'delivered' | 'queued' {
    this.deps.store.enqueue(deviceId, envelope, this.now().toISOString())
    if (!this.deps.transport.online(deviceId)) return 'queued'
    void this.flush(deviceId)
    return 'delivered'
  }
  private saveLink(
    deviceId: string,
    name: string,
    state: PeerLinkRecord['state'],
    existing: PeerLinkRecord | null,
    mailbox?: string
  ): void {
    const at = this.now().toISOString()
    this.deps.store.saveLink({
      deviceId,
      name,
      state,
      permission: existing?.permission ?? 'projects',
      threadId: existing?.threadId ?? null,
      mailbox: mailbox ?? existing?.mailbox ?? null,
      createdAt: existing?.createdAt ?? at,
      updatedAt: at
    })
    this.router?.peersChanged()
    this.deps.changed()
  }
  private requireEnabled(): void {
    if (!this.deps.enabled())
      throw new OwltoError('request_unavailable', 'Turn on cross-device collaboration first.')
  }

  // ── The Router's side ──────────────────────────────────────────────────

  active(): { key: string; summary: string } | null {
    return this.routerSide.active()
  }
  tools(routerId: string) {
    return this.routerSide.tools(routerId)
  }
  batchFinished(batch: PeerBatch): void {
    this.routerSide.batchFinished(batch)
  }
}
