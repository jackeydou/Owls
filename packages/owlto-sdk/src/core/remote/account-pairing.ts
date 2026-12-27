import { z } from 'zod'
import type { RemoteRelayMac } from '../../shared/remote.js'

/** What one Mac leaves on the relay for another Mac on the same relay account. */
export const accountPairNoteSchema = z.object({
  v: z.literal(1),
  kind: z.literal('account-pair'),
  name: z.string().trim().min(1).max(100),
  /** A relay pairing invite for the sender, as `formatRemoteInvite` writes it. */
  invite: z.string().min(1).max(2048)
})
export type AccountPairNote = z.infer<typeof accountPairNoteSchema>

/**
 * Asks an account Mac for a new invite: the sender is paired with it but lost its relay route.
 * The relay names the sender's mailbox. Versions before this note ignore it.
 */
export const accountPairRequestSchema = z.object({
  v: z.literal(1),
  kind: z.literal('account-pair-request')
})
export type AccountPairRequest = z.infer<typeof accountPairRequestSchema>

export type AccountPairingDeps = {
  /** Whether this Mac can hand out invites now: listening, on the relay, signed in. */
  ready(): boolean
  /** Whether the user has a pairing code open, which an invite would replace. */
  busy(): boolean
  macs(): Promise<RemoteRelayMac[]>
  /** Mailboxes of account Macs that already pair with this one as clients. */
  clientMailboxes(): Set<string>
  /** Whether the invite left for the Mac at `mailbox` still waits to be used. */
  inviteOpen(mailbox: string): boolean
  /** Mailboxes of paired Macs this one can no longer reach through the relay. */
  lostMailboxes(): Set<string>
  /** Asks the Mac at `mailbox` to leave this one a new invite. */
  requestInvite(mailbox: string): Promise<void>
  /** Opens a silent invite for the Mac at `mailbox` and leaves it there on the relay. */
  introduce(mailbox: string): Promise<void>
  /** Pairs with another account Mac from the invite it left. */
  pairInvite(invite: string): Promise<void>
}

/** How often to look for account Macs that cannot use this one yet. */
const CHECK_MS = 2 * 60_000
/** How long to wait before leaving the same Mac another invite. */
const RETRY_MS = 10 * 60_000
/** How long to wait for a Mac to pair from an invite before trying the next one. */
const WAIT_MS = 30_000
const STEP_MS = 1_000

/**
 * Macs on one relay account find each other on their own. Each Mac leaves every other online
 * account Mac that cannot use it yet a pairing invite through the relay, which checks that
 * both are on the account; the other Mac pairs from it without asking. Since both Macs do
 * this, each ends up able to use the other. The pairing code has one slot, so invites go out
 * one at a time, and never while the user has a code open.
 *
 * A Mac that lost its route to a paired Mac cannot fix that alone, and the other one sees it
 * as paired already, so it asks for a new invite.
 */
export class AccountPairing {
  private running = false
  private closed = false
  /** A reason to check came up while a check ran. */
  private again = false
  private readonly tried = new Map<string, number>()
  private readonly requested = new Map<string, number>()
  /** Paired Macs that asked for a new invite. */
  private readonly wanted = new Set<string>()
  private timer: NodeJS.Timeout | null = null
  constructor(
    private readonly deps: AccountPairingDeps,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((resolve) => setTimeout(resolve, ms))
  ) {}

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.check(), CHECK_MS)
    this.timer.unref?.()
  }
  close(): void {
    this.closed = true
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
  /** Leaves invites for account Macs that cannot use this one yet. */
  async check(): Promise<void> {
    if (this.closed || this.running || !this.deps.ready()) return
    this.running = true
    try {
      // Read first: looking up the Macs also retries hosts, which would hide the lost ones.
      const lost = this.deps.lostMailboxes()
      const macs = await this.deps.macs().catch(() => [])
      const waiting = macs
        .filter((mac) => !mac.thisMac && mac.online)
        .map((mac) => mac.mailbox)
        .sort()
      for (const mailbox of waiting) {
        if (this.closed) return
        if (!lost.has(mailbox) || !this.due(this.requested, mailbox)) continue
        await this.deps.requestInvite(mailbox).catch(() => {})
      }
      for (const mailbox of waiting) {
        if (this.closed || !this.deps.ready() || this.deps.busy()) return
        if (this.wanted.delete(mailbox)) this.tried.set(mailbox, this.now())
        else if (this.deps.clientMailboxes().has(mailbox) || !this.due(this.tried, mailbox))
          continue
        try {
          await this.deps.introduce(mailbox)
        } catch {
          continue
        }
        if (this.closed) return
        for (let waited = 0; waited < WAIT_MS; waited += STEP_MS) {
          if (this.closed) return
          if (!this.deps.inviteOpen(mailbox) || this.deps.busy()) break
          await this.sleep(STEP_MS)
        }
      }
    } finally {
      this.running = false
      if (this.again) {
        this.again = false
        void this.check()
      }
    }
  }
  /** Checks now, or once more after the check that is running. */
  recheck(): void {
    if (this.running) this.again = true
    else void this.check()
  }
  /** A paired Mac lost its route to this one: leave it a new invite. */
  inviteRequested(mailbox: string): void {
    this.wanted.add(mailbox)
    this.recheck()
  }
  /** Whether `RETRY_MS` passed since the last attempt for this Mac; notes a new one if so. */
  private due(attempts: Map<string, number>, mailbox: string): boolean {
    const last = attempts.get(mailbox)
    if (last !== undefined && this.now() - last < RETRY_MS) return false
    attempts.set(mailbox, this.now())
    return true
  }
  /**
   * Another account Mac left an invite: pair from it, which lets this Mac use that one. Then
   * that Mac gets an invite back, so it can use this one too without waiting for the timer.
   */
  async received(note: AccountPairNote): Promise<void> {
    if (this.closed) return
    await this.deps.pairInvite(note.invite).catch(() => {})
    await this.check()
  }
}
