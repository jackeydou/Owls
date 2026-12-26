import { performance } from 'node:perf_hooks'
import { z } from 'zod'
import { type Failure, failureSchema } from '../../shared/app.js'
import type { SecureChannel } from './handshake.js'

/**
 * Requests, replies, and events over a secure channel. Both sides may send any of them;
 * which requests a side answers is up to its handler.
 */
const messageSchema = z.union([
  z.object({
    t: z.literal('req'),
    id: z.number().int().nonnegative(),
    method: z.string().max(64),
    params: z.unknown()
  }),
  z.object({
    t: z.literal('res'),
    id: z.number().int().nonnegative(),
    ok: z.literal(true),
    value: z.unknown()
  }),
  z.object({
    t: z.literal('res'),
    id: z.number().int().nonnegative(),
    ok: z.literal(false),
    error: failureSchema
  }),
  z.object({ t: z.literal('event'), event: z.unknown() }),
  z.object({ t: z.literal('ping') }),
  z.object({ t: z.literal('pong') })
])

export class RemoteCallError extends Error {
  constructor(readonly failure: Failure) {
    super(failure.message)
  }
}

const REQUEST_TIMEOUT_MS = 60_000

export type RpcHandlers = {
  /** Answers a request; a thrown error becomes a failure reply. */
  request(method: string, params: unknown): Promise<unknown>
  event(event: unknown): void
}

export class RpcConnection {
  private nextId = 1
  private pending = new Map<
    number,
    { resolve(value: unknown): void; reject(error: Error): void; timer: NodeJS.Timeout }
  >()
  private lastHeard = performance.now()
  /** When the unanswered ping went out; null when none is outstanding. */
  private pingSentAt: number | null = null
  private readonly heartbeat: NodeJS.Timeout
  private closed = false
  private closeListeners: (() => void)[] = []
  /** Callers of `probe` waiting to hear anything from the peer. */
  private probes: ((alive: boolean) => void)[] = []
  constructor(
    private readonly channel: SecureChannel,
    private readonly handlers: RpcHandlers,
    private readonly toFailure: (error: unknown) => Failure
  ) {
    channel.onMessage((raw) => this.receive(raw))
    channel.onClose(() => this.finish())
    // Pings only after a quiet spell, so a busy link sends none, and the side that heard
    // the other's ping stays quiet: one exchange per quiet interval, not one per side.
    const { pingMs, idleMs } = channel.keepalive
    this.heartbeat = setInterval(
      () => {
        const now = performance.now()
        // An unanswered ping means the peer went away (asleep, or off the network). It is
        // counted from the ping, not from the last message: macOS App Nap can hold this timer
        // back for minutes, and a quiet link must not look dead because of that.
        if (this.pingSentAt !== null) {
          if (now - this.pingSentAt > idleMs - pingMs) this.close()
          return
        }
        if (now - this.lastHeard < pingMs) return
        this.pingSentAt = now
        this.channel.send({ t: 'ping' })
      },
      Math.max(1_000, Math.floor(pingMs / 4))
    )
    this.heartbeat.unref?.()
  }
  private receive(raw: unknown): void {
    this.lastHeard = performance.now()
    this.pingSentAt = null
    this.settleProbes(true)
    const parsed = messageSchema.safeParse(raw)
    if (!parsed.success) return
    const message = parsed.data
    if (message.t === 'ping') this.channel.send({ t: 'pong' })
    else if (message.t === 'event') this.handlers.event(message.event)
    else if (message.t === 'req') void this.answer(message.id, message.method, message.params)
    else if (message.t === 'res') {
      const pending = this.pending.get(message.id)
      if (!pending) return
      this.pending.delete(message.id)
      clearTimeout(pending.timer)
      if (message.ok) pending.resolve(message.value)
      else pending.reject(new RemoteCallError(message.error))
    }
  }
  private async answer(id: number, method: string, params: unknown): Promise<void> {
    try {
      const value = await this.handlers.request(method, params)
      if (!this.closed) this.channel.send({ t: 'res', id, ok: true, value: value ?? null })
    } catch (error) {
      if (!this.closed) this.channel.send({ t: 'res', id, ok: false, error: this.toFailure(error) })
    }
  }
  request(method: string, params: unknown): Promise<unknown> {
    if (this.closed)
      return Promise.reject(
        new RemoteCallError({ code: 'remote_offline', message: 'The device is not connected.' })
      )
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(
          new RemoteCallError({ code: 'remote_timeout', message: 'The device did not answer.' })
        )
      }, REQUEST_TIMEOUT_MS)
      this.pending.set(id, { resolve, reject, timer })
      this.channel.send({ t: 'req', id, method, params: params ?? null })
    })
  }
  event(event: unknown): void {
    if (!this.closed) this.channel.send({ t: 'event', event })
  }
  /**
   * Checks that the peer still answers: sends a ping and closes the connection when nothing
   * comes back within `timeoutMs`. A link can look open long after its peer went away, since
   * a quiet relay pipe only pings every few minutes.
   */
  probe(timeoutMs: number): Promise<boolean> {
    if (this.closed) return Promise.resolve(false)
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.closed) return
        this.close()
      }, timeoutMs)
      this.probes.push((alive) => {
        clearTimeout(timer)
        resolve(alive)
      })
      if (this.probes.length === 1) this.channel.send({ t: 'ping' })
    })
  }
  private settleProbes(alive: boolean): void {
    const waiting = this.probes
    this.probes = []
    for (const settle of waiting) settle(alive)
  }
  onClose(listener: () => void): void {
    if (this.closed) listener()
    else this.closeListeners.push(listener)
  }
  close(): void {
    this.channel.close()
    this.finish()
  }
  private finish(): void {
    if (this.closed) return
    this.closed = true
    clearInterval(this.heartbeat)
    this.settleProbes(false)
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer)
      reject(new RemoteCallError({ code: 'remote_offline', message: 'The device disconnected.' }))
    }
    this.pending.clear()
    for (const listener of this.closeListeners) listener()
    this.closeListeners = []
  }
}
