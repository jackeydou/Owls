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

export type AccountPairingDeps = {
  /** Whether this Mac can hand out invites now: listening, on the relay, signed in. */
  ready(): boolean
  /** Whether the user has a pairing code open, which an invite would replace. */
  busy(): boolean
  macs(): Promise<RemoteRelayMac[]>
  /** Mailboxes of account Macs that already pair with this one as clients. */
  clientMailboxes(): Set<string>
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
 */
export class AccountPairing {
  private running = false
  private closed = false
  private readonly tried = new Map<string, number>()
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
      const macs = await this.deps.macs().catch(() => [])
      const waiting = macs
        .filter((mac) => !mac.thisMac && mac.online)
        .map((mac) => mac.mailbox)
        .sort()
      for (const mailbox of waiting) {
        if (this.closed || !this.deps.ready() || this.deps.busy()) return
        if (this.deps.clientMailboxes().has(mailbox)) continue
        const last = this.tried.get(mailbox)
        if (last !== undefined && this.now() - last < RETRY_MS) continue
        this.tried.set(mailbox, this.now())
        try {
          await this.deps.introduce(mailbox)
        } catch {
          continue
        }
        if (this.closed) return
        for (let waited = 0; waited < WAIT_MS; waited += STEP_MS) {
          if (this.closed) return
          if (this.deps.clientMailboxes().has(mailbox) || this.deps.busy()) break
          await this.sleep(STEP_MS)
        }
      }
    } finally {
      this.running = false
    }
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
