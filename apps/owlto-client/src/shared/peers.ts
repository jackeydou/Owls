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
}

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
