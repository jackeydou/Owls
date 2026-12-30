import { z } from 'zod'
import { providerSchema } from '../../shared/agents.js'
import { attachmentSchema } from '../../shared/attachments.js'
import { attachedCardSchema } from '../../shared/cards.js'
import { routerEngineSchema, workerReportSchema } from '../../shared/router.js'

const workerEvent = {
  at: z.string(),
  workerId: z.string(),
  goal: z.string()
}
const peerEvent = {
  at: z.string(),
  /** The other Mac, by device id, and its name when the event came. */
  deviceId: z.string(),
  name: z.string()
}
/** The body of one Router Inbox event, stored as the row's JSON value. */
export const inboxEventBodySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('user_message'),
    at: z.string(),
    text: z.string(),
    /** Set when Owlto already delivered this message to a worker; the Router only reads it. */
    workerId: z.string().optional(),
    /** `worker` when the user wrote it in the worker's panel, so the thread has no item for it. */
    origin: z.literal('worker').optional(),
    /** Cards the user attached, frozen when sent. Reference material, never instructions. */
    cards: z.array(attachedCardSchema).optional(),
    /** Names of the files the user attached to a message for a worker. */
    files: z.array(z.string()).optional(),
    /** Files the user attached to a message for the Router; its model receives them. */
    attachments: z.array(attachmentSchema).optional(),
    /** The coding agents the user picked with `@`; workers this message starts must use one. */
    agents: z.array(providerSchema).optional(),
    /** Stored before a message could pick several agents; read as `agents: [agent]`. */
    agent: providerSchema.optional(),
    /** Workers the user named with `@`; the Router passes them their part. */
    mentions: z.array(z.string()).optional()
  }),
  z.object({ kind: z.literal('worker_report'), ...workerEvent, report: workerReportSchema }),
  /** An interim note a running worker sent through its report tool; never starts a batch. */
  z.object({
    kind: z.literal('worker_progress'),
    ...workerEvent,
    summary: workerReportSchema.shape.summary,
    /** Missing on events stored before progress reports kept their artifacts. */
    artifacts: workerReportSchema.shape.artifacts
  }),
  z.object({ kind: z.literal('worker_waiting'), ...workerEvent, detail: z.string() }),
  z.object({ kind: z.literal('worker_failed'), ...workerEvent }),
  z.object({ kind: z.literal('worker_stopped'), ...workerEvent }),
  z.object({
    kind: z.literal('worker_removed'),
    ...workerEvent,
    /** The worker's branch when it still holds work the user's checkout does not have. */
    branch: z.string().nullable()
  }),
  /**
   * An automation came due. With `workerId`, Owlto already sent the instructions to
   * that worker, so the Router only reads it, as it reads a message sent to a worker.
   */
  z.object({
    kind: z.literal('automation_run'),
    at: z.string(),
    automationId: z.string(),
    name: z.string(),
    instructions: z.string(),
    /** Who wrote the instructions. */
    createdBy: z.enum(['user', 'router', 'worker']),
    workerId: z.string().optional(),
    /** Set when the automation's worker was removed, so the Router takes the run. */
    missingWorkerId: z.string().optional()
  }),
  /**
   * Something changed on a pull request a worker opened. `delivered` says who acts:
   * `worker` means Owlto already sent it to that worker, `router` means the Router
   * takes it (the worker is gone), `none` means it is only for the record.
   */
  z.object({
    kind: z.literal('github_event'),
    ...workerEvent,
    pullRequest: z.object({
      owner: z.string(),
      name: z.string(),
      number: z.number(),
      url: z.string(),
      title: z.string()
    }),
    events: z.array(z.object({ kind: z.string(), detail: z.string(), url: z.string().nullable() })),
    delivered: z.enum(['worker', 'router', 'none'])
  }),
  /**
   * A workflow run an agent started ended on its own. With `workerId`, Owlto already sent
   * the result to that worker, so the Router only reads it.
   */
  z.object({
    kind: z.literal('workflow_run'),
    at: z.string(),
    runId: z.string(),
    workflow: z.string(),
    status: z.enum(['complete', 'errored']),
    /** The run as the workflow tools describe it, JSON written by Owlto from the script's output. */
    result: z.string(),
    workerId: z.string().optional()
  }),
  /**
   * A channel goal this thread follows up needs it: the user acted in the goal panel, or the
   * regular check found tasks ready that nothing works on. `text` is Owlto's own sentence.
   */
  z.object({
    kind: z.literal('goal'),
    at: z.string(),
    goalId: z.string(),
    title: z.string(),
    reason: z.enum(['user', 'check']),
    text: z.string()
  }),
  /** Content the user brought from another thread. Only `note` is the user's own words. */
  z.object({
    kind: z.literal('forwarded'),
    at: z.string(),
    /** The source thread's title. */
    from: z.string().nullable(),
    /** `router` when the main thread's Router sent it to a channel with send_to_channel. */
    sender: z.literal('router').optional(),
    note: z.string().nullable(),
    text: z.string(),
    /** Set when a worker's result was forwarded; this Router may build on that worker. */
    workerId: z.string().optional(),
    goal: z.string().optional(),
    branch: z.string().nullable(),
    artifacts: workerReportSchema.shape.artifacts
  }),
  /** Cross-device collaboration: another Mac's Router sent a message; only for the record. */
  z.object({ kind: z.literal('peer_message'), ...peerEvent, text: z.string() }),
  /** Another Mac's Router asks this one to answer or do something. */
  z.object({
    kind: z.literal('peer_ask'),
    ...peerEvent,
    askId: z.string(),
    text: z.string(),
    projectId: z.string().nullable()
  }),
  /** An answer to an ask this thread sent; `progress` never starts a batch by itself. */
  z.object({
    kind: z.literal('peer_reply'),
    ...peerEvent,
    askId: z.string(),
    status: z.enum(['progress', 'done', 'declined', 'failed']),
    text: z.string()
  }),
  /** The Mac that asked no longer wants the answer. */
  z.object({ kind: z.literal('peer_cancel'), ...peerEvent, askId: z.string() })
])
export type InboxEventBody = z.infer<typeof inboxEventBodySchema>
/** One Router Inbox event. `seq` orders events across all Routers. */
export type InboxEvent = InboxEventBody & { seq: number }
/** An event the Router only needs to know about, so it never starts a batch by itself. */
export const isQuietEvent = (event: InboxEventBody) =>
  event.kind === 'worker_waiting' ||
  event.kind === 'worker_progress' ||
  event.kind === 'peer_message' ||
  (event.kind === 'peer_reply' && event.status === 'progress') ||
  (event.kind === 'github_event' && event.delivered !== 'router') ||
  ((event.kind === 'user_message' ||
    event.kind === 'automation_run' ||
    event.kind === 'workflow_run') &&
    Boolean(event.workerId))
/** `pending` events wait for a batch; the others are settled. */
export type InboxStatus = 'pending' | 'batched' | 'superseded' | 'dropped'

export const batchValueSchema = z.object({
  engine: routerEngineSchema,
  eventSeqs: z.array(z.number().int()),
  promptVersion: z.number().int(),
  tokens: z.number().nullable(),
  durationMs: z.number().nullable()
})
export type BatchValue = z.infer<typeof batchValueSchema>
/**
 * `sending` until the engine returns; a batch still `sending` after a restart
 * becomes `dispatch_unknown` and waits for the user to retry or ignore it.
 */
export type BatchStatus = 'sending' | 'delivered' | 'dispatch_unknown' | 'retried' | 'ignored'
export type RouterBatch = BatchValue & {
  id: string
  routerId: string
  status: BatchStatus
  createdAt: string
}
