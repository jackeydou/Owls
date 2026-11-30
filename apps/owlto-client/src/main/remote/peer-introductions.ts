import type { PeerIntroduction, PeerIntroductionNote } from '../../shared/peers.js'
import { PAIRING_CODE_TTL_MS } from '../../shared/remote.js'
import { OwltoError } from '../app/errors.js'

type Received = PeerIntroduction & { invite: string; token: string; expiresAt: number }

export type PeerIntroductionsDeps = {
  /** Opens a pairing invite and leaves it, with the token, for the Mac at `mailbox`. */
  introduce(mailbox: string, token: string): Promise<void>
  changed(): void
  notify?: (input: { title: string; body: string; routerId: string | null }) => void
  now(): Date
}

/**
 * Macs on one relay account linking without pairing first. One Mac leaves another a pairing
 * invite on the relay with a token; when the user there accepts, that Mac pairs from the
 * invite and asks to link with the token, which this Mac recognizes as its own request.
 * Both live only as long as the invite, so nothing is stored.
 */
export class PeerIntroductions {
  /** Introductions this Mac left, by token. */
  private readonly sent = new Map<string, { mailbox: string; expiresAt: number }>()
  /** Introductions other Macs left here, waiting for the user. */
  private readonly received = new Map<string, Received>()
  constructor(private readonly deps: PeerIntroductionsDeps) {}

  list(): PeerIntroduction[] {
    const now = this.deps.now().getTime()
    for (const [id, each] of this.received) if (each.expiresAt <= now) this.received.delete(id)
    return [...this.received.values()]
      .map(({ id, name, mailbox, at }) => ({ id, name, mailbox, at }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  }
  async introduce(mailbox: string): Promise<void> {
    const token = crypto.randomUUID()
    this.sent.set(token, { mailbox, expiresAt: this.expiry() })
    try {
      await this.deps.introduce(mailbox, token)
    } catch (error) {
      this.sent.delete(token)
      throw error
    }
  }
  /** A link request carried this token: the mailbox it was sent to, once, while open. */
  claim(token: string): string | null {
    const found = this.sent.get(token)
    this.sent.delete(token)
    return found && found.expiresAt > this.deps.now().getTime() ? found.mailbox : null
  }
  receive(mailbox: string, note: PeerIntroductionNote): void {
    for (const [id, each] of this.received) if (each.mailbox === mailbox) this.received.delete(id)
    const id = crypto.randomUUID()
    this.received.set(id, {
      id,
      name: note.name,
      mailbox,
      at: this.deps.now().toISOString(),
      invite: note.invite,
      token: note.token,
      expiresAt: this.expiry()
    })
    this.deps.notify?.({
      title: note.name,
      body: 'wants to link for cross-device collaboration.',
      routerId: null
    })
    this.deps.changed()
  }
  /** Takes an introduction the user accepted; fails once its invite has closed. */
  take(id: string): Received {
    const found = this.received.get(id)
    this.received.delete(id)
    if (!found || found.expiresAt <= this.deps.now().getTime()) {
      this.deps.changed()
      throw new OwltoError('request_unavailable', 'This request expired. Ask again from that Mac.')
    }
    return found
  }
  decline(id: string): void {
    this.received.delete(id)
    this.deps.changed()
  }
  private expiry(): number {
    return this.deps.now().getTime() + PAIRING_CODE_TTL_MS
  }
}
