import { and, asc, eq, gte, inArray, lt, or, sql } from 'drizzle-orm'
import {
  OPEN_PEER_ASK_STATUSES,
  type PeerAskStatus,
  type PeerEnvelope,
  type PeerPermission,
  peerEnvelopeSchema
} from '../../shared/peers.js'
import {
  peerAsksTable,
  peerLinksTable,
  peerOutboxTable,
  peerSeenTable,
  peerThreadsTable
} from '../app/schema.js'
import type { OwltoStore } from '../app/store.js'

export type PeerLinkRecord = {
  deviceId: string
  name: string
  state: 'outgoing' | 'incoming' | 'active'
  permission: PeerPermission
  mailbox: string | null
  createdAt: string
  updatedAt: string
}
export type PeerAskRecord = {
  id: string
  direction: 'out' | 'in'
  deviceId: string
  routerId: string
  status: PeerAskStatus
  text: string
  /** The project on the receiving Mac the ask is about. */
  projectId: string | null
  /** `in`: the final reply sent, so a reconnect can send it again. */
  reply: PeerEnvelope | null
  /** `in`: workers this Mac's Router started or messaged for the ask. */
  workers: string[]
  createdAt: string
  updatedAt: string
}
/** A thread here and its partner thread on another Mac. */
export type PeerThreadPair = {
  deviceId: string
  threadId: string
  /** Null until that Mac first writes back. */
  remoteThreadId: string | null
  /** `local`: this thread reached out first. `remote`: the other Mac's thread did. */
  origin: 'local' | 'remote'
}
type StoredPair = PeerThreadPair & { createdAt: string }
export type OutboxEntry = { id: string; deviceId: string; envelope: PeerEnvelope }

/** Seen envelope ids older than this are forgotten; senders stop resending long before. */
const SEEN_TTL_MS = 30 * 24 * 60 * 60_000

/** Cross-device collaboration's rows: links, the outbox, asks, and envelopes already handled. */
export class PeerStore {
  constructor(private readonly db: OwltoStore['db']) {}

  links(): PeerLinkRecord[] {
    return this.db
      .select()
      .from(peerLinksTable)
      .all()
      .sort((a, b) => a.name.localeCompare(b.name) || a.deviceId.localeCompare(b.deviceId))
  }
  link(deviceId: string): PeerLinkRecord | null {
    return (
      this.db.select().from(peerLinksTable).where(eq(peerLinksTable.deviceId, deviceId)).get() ??
      null
    )
  }
  saveLink(link: PeerLinkRecord): void {
    const { deviceId, ...rest } = link
    this.db
      .insert(peerLinksTable)
      .values(link)
      .onConflictDoUpdate({ target: peerLinksTable.deviceId, set: rest })
      .run()
  }
  /** Forgets a link with its outbox and thread pairs; asks stay so their threads still read. */
  removeLink(deviceId: string): void {
    this.db.delete(peerLinksTable).where(eq(peerLinksTable.deviceId, deviceId)).run()
    this.db.delete(peerOutboxTable).where(eq(peerOutboxTable.deviceId, deviceId)).run()
    this.db.delete(peerThreadsTable).where(eq(peerThreadsTable.deviceId, deviceId)).run()
  }

  /** The pair of a thread here with one Mac. */
  pair(deviceId: string, threadId: string): StoredPair | null {
    const row = this.db
      .select()
      .from(peerThreadsTable)
      .where(and(eq(peerThreadsTable.deviceId, deviceId), eq(peerThreadsTable.threadId, threadId)))
      .get()
    return row ? toPair(row) : null
  }
  /** The thread here paired with a thread on another Mac. */
  pairOf(deviceId: string, remoteThreadId: string): StoredPair | null {
    const row = this.db
      .select()
      .from(peerThreadsTable)
      .where(
        and(
          eq(peerThreadsTable.deviceId, deviceId),
          eq(peerThreadsTable.remoteThreadId, remoteThreadId)
        )
      )
      .get()
    return row ? toPair(row) : null
  }
  /** Saves a pair; any other pair of either thread with that Mac ends. */
  savePair(pair: PeerThreadPair, at: string): void {
    const existing = this.pair(pair.deviceId, pair.threadId)
    this.db.transaction((tx) => {
      const sameDevice = eq(peerThreadsTable.deviceId, pair.deviceId)
      tx.delete(peerThreadsTable)
        .where(
          and(
            sameDevice,
            pair.remoteThreadId === null
              ? eq(peerThreadsTable.threadId, pair.threadId)
              : or(
                  eq(peerThreadsTable.threadId, pair.threadId),
                  eq(peerThreadsTable.remoteThreadId, pair.remoteThreadId)
                )
          )
        )
        .run()
      tx.insert(peerThreadsTable)
        .values({ ...pair, createdAt: existing?.createdAt ?? at, updatedAt: at })
        .run()
    })
  }

  enqueue(deviceId: string, envelope: PeerEnvelope, at: string): void {
    this.db
      .insert(peerOutboxTable)
      .values({ id: envelope.id, deviceId, value: envelope, createdAt: at })
      .onConflictDoNothing()
      .run()
  }
  /** One device's waiting envelopes, oldest first. Rows that no longer parse are dropped. */
  outbox(deviceId: string): OutboxEntry[] {
    const rows = this.db
      .select()
      .from(peerOutboxTable)
      .where(eq(peerOutboxTable.deviceId, deviceId))
      // rowid follows insertion, so envelopes queued in the same millisecond keep their order.
      .orderBy(sql`rowid`)
      .all()
    const entries: OutboxEntry[] = []
    for (const row of rows) {
      const parsed = peerEnvelopeSchema.safeParse(row.value)
      if (parsed.success) entries.push({ id: row.id, deviceId, envelope: parsed.data })
      else this.confirm(row.id)
    }
    return entries
  }
  queued(id: string): boolean {
    return Boolean(this.db.select().from(peerOutboxTable).where(eq(peerOutboxTable.id, id)).get())
  }
  /** The other device stored the envelope: it leaves the outbox. */
  confirm(id: string): void {
    this.db.delete(peerOutboxTable).where(eq(peerOutboxTable.id, id)).run()
  }

  /** Records an envelope id; false when it was already handled. */
  markSeen(id: string, deviceId: string, at: Date): boolean {
    this.db
      .delete(peerSeenTable)
      .where(lt(peerSeenTable.at, new Date(at.getTime() - SEEN_TTL_MS).toISOString()))
      .run()
    const result = this.db
      .insert(peerSeenTable)
      .values({ id, deviceId, at: at.toISOString() })
      .onConflictDoNothing()
      .run()
    return result.changes > 0
  }

  ask(id: string): PeerAskRecord | null {
    const row = this.db.select().from(peerAsksTable).where(eq(peerAsksTable.id, id)).get()
    return row ? toAsk(row) : null
  }
  asks(
    direction: 'out' | 'in',
    deviceId: string,
    statuses: readonly PeerAskStatus[]
  ): PeerAskRecord[] {
    return this.db
      .select()
      .from(peerAsksTable)
      .where(
        and(
          eq(peerAsksTable.direction, direction),
          eq(peerAsksTable.deviceId, deviceId),
          inArray(peerAsksTable.status, [...statuses])
        )
      )
      .orderBy(asc(peerAsksTable.createdAt), asc(peerAsksTable.id))
      .all()
      .map(toAsk)
  }
  /** Every open ask and those updated since `since`, either direction, oldest first. */
  asksSince(since: string): PeerAskRecord[] {
    return this.db
      .select()
      .from(peerAsksTable)
      .where(
        or(
          inArray(peerAsksTable.status, [...OPEN_PEER_ASK_STATUSES]),
          gte(peerAsksTable.updatedAt, since)
        )
      )
      .orderBy(asc(peerAsksTable.createdAt), asc(peerAsksTable.id))
      .all()
      .map(toAsk)
  }
  /** Asks a thread received that are still open, oldest first. */
  openAsksIn(routerId: string): PeerAskRecord[] {
    return this.db
      .select()
      .from(peerAsksTable)
      .where(
        and(
          eq(peerAsksTable.direction, 'in'),
          eq(peerAsksTable.routerId, routerId),
          inArray(peerAsksTable.status, ['approval', 'running'])
        )
      )
      .orderBy(asc(peerAsksTable.createdAt), asc(peerAsksTable.id))
      .all()
      .map(toAsk)
  }
  saveAsk(ask: PeerAskRecord): void {
    const { id, ...rest } = ask
    this.db
      .insert(peerAsksTable)
      .values(ask)
      .onConflictDoUpdate({ target: peerAsksTable.id, set: rest })
      .run()
  }
}

function toPair(row: typeof peerThreadsTable.$inferSelect): StoredPair {
  return {
    deviceId: row.deviceId,
    threadId: row.threadId,
    remoteThreadId: row.remoteThreadId,
    origin: row.origin,
    createdAt: row.createdAt
  }
}

function toAsk(row: typeof peerAsksTable.$inferSelect): PeerAskRecord {
  const reply = row.reply ? peerEnvelopeSchema.safeParse(row.reply) : null
  const workers = Array.isArray(row.workers)
    ? row.workers.filter((w): w is string => typeof w === 'string')
    : []
  return { ...row, reply: reply?.success ? reply.data : null, workers }
}
