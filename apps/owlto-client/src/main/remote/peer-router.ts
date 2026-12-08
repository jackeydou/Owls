import {
  PEER_TEXT_LIMIT,
  type PeerAskStatus,
  type PeerEnvelope,
  type PeerPermission
} from '../../shared/peers.js'
import { type PeerBatch, type RouterPeers, routerPeerTools } from '../router/peer-tools.js'
import { RouterToolError } from '../router/tools.js'
import { OPEN_OUT, peerItem, permissionText, replyEnvelope } from './peer-items.js'
import type { PeerRouter, PeerTransport } from './peer-service.js'
import type { PeerAskRecord, PeerLinkRecord, PeerStore } from './peer-store.js'

/** What the Router's side needs from `PeerService`. */
export type PeerCore = {
  store: PeerStore
  transport: PeerTransport
  enabled(): boolean
  now(): Date
  router(): PeerRouter | null
  /** What a linked Mac lets this one do, as it last said; unknown before the first sync. */
  granted(deviceId: string): PeerPermission | undefined
  /** Queues an envelope and sends it now when its device is online. */
  send(deviceId: string, envelope: PeerEnvelope): 'delivered' | 'queued'
  /** Where an envelope from a thread here goes; a thread that reaches out first is paired. */
  address(deviceId: string, threadId: string): { thread: string; to: string | null }
  updateOutAsk(ask: PeerAskRecord, status: PeerAskStatus): void
}

/**
 * Cross-device collaboration as the Router uses it: the context line, the peer tools, and
 * answers to asks this Mac received, sent on their own when the Router does not reply.
 */
export class PeerRouterSide implements RouterPeers {
  /** Asks the Router answered itself during the current batch, so they get no automatic reply. */
  private readonly answered = new Set<string>()
  constructor(private readonly core: PeerCore) {}

  /** Paired Macs that do not ignore this one; a Mac that set it to off stays out of sight. */
  private activeLinks(): PeerLinkRecord[] {
    return this.core.store
      .links()
      .filter(
        (link) =>
          this.core.transport.paired(link.deviceId) && this.core.granted(link.deviceId) !== 'off'
      )
  }
  /** What a linked Mac lets this one do; it shares its project list until it says otherwise. */
  private allows(deviceId: string): Exclude<PeerPermission, 'off'> {
    const granted = this.core.granted(deviceId)
    return granted && granted !== 'off' ? granted : 'projects'
  }
  /** Null while off or unlinked, so the Router sees nothing of peers. */
  active(): { key: string; summary: string } | null {
    if (!this.core.enabled()) return null
    const links = this.activeLinks()
    if (!links.length) return null
    const granted = (l: PeerLinkRecord) => this.allows(l.deviceId)
    const lines = links.map((l) => `- ${l.name} (${l.deviceId}): ${permissionText(granted(l))}`)
    return {
      key: JSON.stringify(links.map((l) => [l.deviceId, l.name, granted(l)])),
      summary: `Linked Macs for cross-device collaboration: ${links.length}. Each runs its own Router, projects, and workers; reach them with the peer tools.\n${lines.join('\n')}`
    }
  }
  tools(routerId: string) {
    return routerPeerTools({
      listPeers: () => ({
        peers: this.activeLinks().map((l) => ({
          id: l.deviceId,
          name: l.name,
          online: this.core.transport.online(l.deviceId),
          allows: this.allows(l.deviceId)
        }))
      }),
      listPeerProjects: async (input) => {
        const link = this.toolLink(input.peer)
        return { projects: await this.toolRequest(link, { projectId: null }) }
      },
      getPeerProject: async (input) => {
        const link = this.toolLink(input.peer)
        return { project: await this.toolRequest(link, { projectId: input.projectId }) }
      },
      sendToPeer: (input) => {
        const link = this.toolLink(input.peer)
        const envelope: PeerEnvelope = {
          kind: 'message',
          id: crypto.randomUUID(),
          at: this.core.now().toISOString(),
          ...this.core.address(link.deviceId, routerId),
          text: input.text
        }
        this.core
          .router()
          ?.peerDeliver(
            routerId,
            peerItem(`peer:${envelope.id}`, input.text, link, 'out', 'message', null, null),
            null,
            false
          )
        return { status: this.core.send(link.deviceId, envelope) }
      },
      askPeer: (input) => {
        const link = this.toolLink(input.peer)
        // A thread another Mac's thread reached out to answers it; asking back could loop.
        if (this.core.store.pair(link.deviceId, routerId)?.origin === 'remote')
          throw new RouterToolError(
            'permission_not_allowed',
            `This thread answers asks from ${link.name}; use reply_to_peer or send_to_peer here.`
          )
        const at = this.core.now().toISOString()
        const envelope: PeerEnvelope = {
          kind: 'ask',
          id: crypto.randomUUID(),
          at,
          ...this.core.address(link.deviceId, routerId),
          text: input.text,
          projectId: input.projectId ?? null
        }
        const ask: PeerAskRecord = {
          id: envelope.id,
          direction: 'out',
          deviceId: link.deviceId,
          routerId,
          status: 'sent',
          text: input.text,
          projectId: input.projectId ?? null,
          reply: null,
          workers: [],
          createdAt: at,
          updatedAt: at
        }
        this.core.store.saveAsk(ask)
        this.core
          .router()
          ?.peerDeliver(
            routerId,
            peerItem(`peer:${ask.id}`, ask.text, link, 'out', 'ask', ask.id, 'sent'),
            null,
            false
          )
        return { askId: ask.id, status: this.core.send(link.deviceId, envelope) }
      },
      replyToPeer: (input) => {
        const ask = this.core.store.ask(input.askId)
        if (!ask || ask.direction !== 'in' || ask.routerId !== routerId)
          throw new RouterToolError('not_found', 'No ask with this id in this thread.')
        if (ask.status !== 'running')
          throw new RouterToolError('invalid_request', `This ask is already ${ask.status}.`)
        this.answered.add(ask.id)
        return { status: this.answer(ask, input.status, input.text) }
      },
      cancelPeerAsk: (input) => {
        const ask = this.core.store.ask(input.askId)
        if (!ask || ask.direction !== 'out' || ask.routerId !== routerId)
          throw new RouterToolError('not_found', 'No ask with this id from this thread.')
        if (!OPEN_OUT.includes(ask.status))
          throw new RouterToolError('invalid_request', `This ask is already ${ask.status}.`)
        this.core.updateOutAsk(ask, 'cancelled')
        const envelope: PeerEnvelope = {
          kind: 'cancel',
          id: crypto.randomUUID(),
          at: this.core.now().toISOString(),
          askId: ask.id
        }
        return { status: this.core.send(ask.deviceId, envelope) }
      }
    })
  }
  /**
   * Answers asks the batch worked on that the Router did not answer itself: with its reply
   * as progress while workers it started or messaged for them are at work, else as the final
   * answer. A worker handed more work keeps the ask open until it reports.
   */
  batchFinished(batch: PeerBatch): void {
    if (!this.core.enabled()) return
    for (const ask of this.core.store.openAsksIn(batch.routerId)) {
      if (ask.status !== 'running') continue
      const read =
        batch.askIds.includes(ask.id) || ask.workers.some((w) => batch.reportedWorkers.includes(w))
      if (!read) continue
      const workers = [...new Set([...ask.workers, ...batch.engagedWorkers])].sort()
      const current =
        workers.length === ask.workers.length
          ? ask
          : { ...ask, workers, updatedAt: this.core.now().toISOString() }
      if (current !== ask) this.core.store.saveAsk(current)
      if (this.answered.delete(ask.id)) continue
      if (workers.some((w) => batch.busyWorkers.includes(w))) {
        if (batch.text) this.answer(current, 'progress', batch.text)
      } else if (batch.failed) {
        this.answer(current, 'failed', 'The Router on this Mac stopped before it could answer.')
      } else {
        this.answer(current, 'done', batch.text ?? 'Finished without a written answer.')
      }
    }
    // A reply sent for an ask that is settled now needs no record.
    for (const id of this.answered)
      if (this.core.store.ask(id)?.status !== 'running') this.answered.delete(id)
  }
  /** Sends an answer to an ask this Mac received and records it. */
  private answer(
    ask: PeerAskRecord,
    status: 'progress' | 'done' | 'declined' | 'failed',
    text: string
  ): 'delivered' | 'queued' {
    const reply = replyEnvelope(this.core.now(), ask, status, text.slice(0, PEER_TEXT_LIMIT))
    const settled = status !== 'progress'
    const next: PeerAskStatus = settled ? status : 'running'
    this.core.store.saveAsk({
      ...ask,
      status: next,
      reply: settled ? reply : ask.reply,
      updatedAt: this.core.now().toISOString()
    })
    const link = this.core.store.link(ask.deviceId)
    if (link && settled)
      this.core
        .router()
        ?.peerDeliver(
          ask.routerId,
          peerItem(`peer:${ask.id}`, ask.text, link, 'in', 'ask', ask.id, next),
          null,
          false
        )
    return this.core.send(ask.deviceId, reply)
  }
  private toolLink(peer: string): PeerLinkRecord {
    const links = this.activeLinks()
    const link =
      links.find((l) => l.deviceId === peer) ??
      links.find((l) => l.name.toLowerCase() === peer.toLowerCase())
    if (!link) throw new RouterToolError('not_found', 'No linked Mac by that id or name.')
    return link
  }
  private async toolRequest(link: PeerLinkRecord, params: { projectId: string | null }) {
    if (!this.core.transport.online(link.deviceId))
      throw new RouterToolError('tool_failed', `${link.name} is offline.`)
    try {
      return await this.core.transport.request(link.deviceId, 'peer.projects', params)
    } catch (error) {
      throw new RouterToolError(
        'tool_failed',
        error instanceof Error ? error.message : `${link.name} did not answer.`
      )
    }
  }
}
