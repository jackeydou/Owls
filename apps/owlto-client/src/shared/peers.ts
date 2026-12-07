import { z } from 'zod'

/**
 * Cross-device collaboration: Routers on paired Macs send each other messages and asks,
 * and read each other's project list. Each Mac keeps its own threads, workers, and data;
 * only these envelopes cross. Off unless the experiment is on.
 */

/** What another device may do here, set on this device. */
export const PEER_PERMISSIONS = ['projects', 'conversation', 'trusted'] as const
export const peerPermissionSchema = z.enum(PEER_PERMISSIONS)
export type PeerPermission = z.infer<typeof peerPermissionSchema>
/** `outgoing`: this Mac asked and waits; `incoming`: the other Mac asked; `active`: linked. */
export type PeerLinkState = 'outgoing' | 'incoming' | 'active'

/** A linked or asking Mac, as Settings → Devices shows it. */
export type PeerLink = {
  deviceId: string
  name: string
  state: PeerLinkState
  /** What that Mac may do here. */
  permission: PeerPermission
  online: boolean
  /** Its relay mailbox when linked through the relay account, to match the account's Macs. */
  mailbox: string | null
}

/**
 * Another Mac on this relay account asked to link: accepting pairs with the invite it
 * left on the relay and links at once. Kept only while that invite is open.
 */
export type PeerIntroduction = { id: string; name: string; mailbox: string; at: string }
/** What one Mac leaves on the relay for another of the account's Macs. */
export const peerIntroductionNoteSchema = z.object({
  v: z.literal(1),
  kind: z.literal('peer-link'),
  name: z.string().trim().min(1).max(100),
  /** A pairing invite for the sender, as `formatRemoteInvite` writes it. */
  invite: z.string().min(1).max(2048),
  /** Shown back in `peer.link`, so the sender knows its own request came back. */
  token: z.string().uuid()
})
export type PeerIntroductionNote = z.infer<typeof peerIntroductionNoteSchema>
export const introducePeerSchema = z.object({ mailbox: z.string().min(1).max(200) }).strict()
export const peerIntroductionActionSchema = z.object({ id: z.string().uuid() }).strict()

export const peerLinkActionSchema = z.object({ deviceId: z.string().min(1).max(100) }).strict()
export const setPeerPermissionSchema = z
  .object({ deviceId: z.string().min(1).max(100), permission: peerPermissionSchema })
  .strict()
export const resolvePeerAskSchema = z
  .object({ askId: z.string().uuid(), allow: z.boolean() })
  .strict()
export type ResolvePeerAsk = z.infer<typeof resolvePeerAskSchema>

/** How far an ask got, as both sides track it. */
export const PEER_ASK_STATUSES = [
  'sent',
  'delivered',
  'approval',
  'running',
  'done',
  'declined',
  'failed',
  'cancelled'
] as const
export type PeerAskStatus = (typeof PEER_ASK_STATUSES)[number]
/** Asks still on their way, waiting, or at work. */
export const OPEN_PEER_ASK_STATUSES: readonly PeerAskStatus[] = [
  'sent',
  'delivered',
  'approval',
  'running'
]

/**
 * One ask as this Mac knows it, for drawing who asked whom: the map pairs the asking Mac's
 * `out` side with the other Mac's `in` side by `id`.
 */
export type PeerAskSummary = {
  id: string
  direction: 'out' | 'in'
  /** The other Mac. */
  deviceId: string
  /** `out`: the thread that asked. `in`: the thread that shows the ask. */
  routerId: string
  status: PeerAskStatus
  /** The ask's first line, shortened. */
  title: string
  /** The project on the receiving Mac the ask is about. */
  projectId: string | null
  /** `in`: workers this Mac's Router started for the ask, sorted. */
  workers: string[]
  createdAt: string
  updatedAt: string
}
/** How long a settled ask is still summarized. */
export const PEER_ASK_RECENT_MS = 24 * 60 * 60_000
const PEER_ASK_SUMMARY_LIMIT = 40
const PEER_ASK_TITLE_LIMIT = 80

/**
 * The asks worth drawing: every open one and those settled in the last day, at most the
 * newest 40, oldest first. Deterministic for a given `now`.
 */
export function peerAskSummaries(
  asks: readonly (Omit<PeerAskSummary, 'title'> & { text: string })[],
  now: Date
): PeerAskSummary[] {
  const since = new Date(now.getTime() - PEER_ASK_RECENT_MS).toISOString()
  return asks
    .filter((a) => OPEN_PEER_ASK_STATUSES.includes(a.status) || a.updatedAt >= since)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, PEER_ASK_SUMMARY_LIMIT)
    .reverse()
    .map((ask) => ({
      id: ask.id,
      direction: ask.direction,
      deviceId: ask.deviceId,
      routerId: ask.routerId,
      status: ask.status,
      title: askTitle(ask.text),
      projectId: ask.projectId,
      workers: [...ask.workers].sort(),
      createdAt: ask.createdAt,
      updatedAt: ask.updatedAt
    }))
}
function askTitle(text: string): string {
  const line =
    text
      .split('\n')
      .find((l) => l.trim())
      ?.trim() ?? ''
  return line.length > PEER_ASK_TITLE_LIMIT ? `${line.slice(0, PEER_ASK_TITLE_LIMIT - 1)}…` : line
}

/** The longest text one envelope carries; a relay queue item holds 64 KB in all. */
export const PEER_TEXT_LIMIT = 16_000

const textSchema = z.string().trim().min(1).max(PEER_TEXT_LIMIT)
/**
 * One message between Routers. `id` is unique, so a resent envelope is confirmed again but
 * handled once. `thread` is the sender's thread, so a reply finds its way back.
 */
export const peerEnvelopeSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('message'),
    id: z.string().uuid(),
    at: z.string(),
    text: textSchema
  }),
  z.object({
    kind: z.literal('ask'),
    id: z.string().uuid(),
    at: z.string(),
    text: textSchema,
    /** The project on the receiving Mac the ask is about, by id. */
    projectId: z.string().max(200).nullable()
  }),
  z.object({
    kind: z.literal('reply'),
    id: z.string().uuid(),
    at: z.string(),
    askId: z.string().uuid(),
    status: z.enum(['progress', 'done', 'declined', 'failed']),
    text: z.string().max(PEER_TEXT_LIMIT)
  }),
  z.object({
    kind: z.literal('cancel'),
    id: z.string().uuid(),
    at: z.string(),
    askId: z.string().uuid()
  })
])
export type PeerEnvelope = z.infer<typeof peerEnvelopeSchema>

/** On a thread item of kind `peer`: which Mac and what kind of envelope it shows. */
export const peerItemSchema = z.object({
  deviceId: z.string(),
  name: z.string(),
  /** `in`: the other Mac sent it; `out`: this Mac's Router sent it. */
  direction: z.enum(['in', 'out']),
  kind: z.enum(['message', 'ask', 'reply']),
  askId: z.string().nullable(),
  /** For an ask: how far it got. For a reply: progress, done, declined, or failed. */
  status: z.string().nullable()
})
export type PeerItem = z.infer<typeof peerItemSchema>
