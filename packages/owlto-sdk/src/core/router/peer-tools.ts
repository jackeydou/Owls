import { z } from 'zod'
import { PEER_TEXT_LIMIT } from '../../shared/peers.js'
import { defineTool, type RouterTool } from './tools.js'

/**
 * Cross-device collaboration as the Router sees it. `active` is null while the experiment
 * is off or no Mac is linked; the Router then gets neither the tools nor the context line.
 */
export type RouterPeers = {
  active(): { key: string; summary: string } | null
  tools(routerId: string): RouterTool[]
  /** A batch ended; asks it worked on that the Router did not answer get its reply. */
  batchFinished(batch: PeerBatch): void
}
/** What one Router batch in a thread read and did. */
export type PeerBatch = {
  routerId: string
  /** Asks whose events the batch read. */
  askIds: string[]
  /** Workers whose report, failure, stop, or removal the batch read. */
  reportedWorkers: string[]
  /** Workers the batch started or sent a message to, sorted. */
  engagedWorkers: string[]
  /** This thread's workers still at work after the batch. */
  busyWorkers: string[]
  /** The Router's last reply in the batch. */
  text: string | null
  failed: boolean
}

const peer = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .describe('The linked Mac, by the id or name list_peers returns.')
const text = z.string().trim().min(1).max(PEER_TEXT_LIMIT)

export const listPeersInput = z.object({}).strict()
export const listPeerProjectsInput = z.object({ peer }).strict()
export const getPeerProjectInput = z
  .object({
    peer,
    projectId: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe('The project id list_peer_projects returned.')
  })
  .strict()
export const sendToPeerInput = z
  .object({ peer, text: text.describe('The message, in Markdown. It is shown, not acted on.') })
  .strict()
export const askPeerInput = z
  .object({
    peer,
    text: text.describe(
      "What the other Mac's Router should answer or do, in Markdown, complete enough to act on without this thread."
    ),
    projectId: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe('The project on that Mac it is about, from list_peer_projects.')
  })
  .strict()
export const replyToPeerInput = z
  .object({
    askId: z.string().uuid().describe('The askId of the peer_ask event you answer.'),
    status: z
      .enum(['progress', 'done', 'declined', 'failed'])
      .describe(
        'progress for an interim update; done when the ask is answered or finished; declined when you will not do it; failed when it could not be done.'
      ),
    text: z.string().trim().min(1).max(PEER_TEXT_LIMIT).describe('The reply, in Markdown.')
  })
  .strict()

export const cancelPeerAskInput = z
  .object({ askId: z.string().uuid().describe('The askId ask_peer returned.') })
  .strict()

export type PeerToolHandlers = {
  listPeers(): unknown
  listPeerProjects(input: z.infer<typeof listPeerProjectsInput>): unknown
  getPeerProject(input: z.infer<typeof getPeerProjectInput>): unknown
  sendToPeer(input: z.infer<typeof sendToPeerInput>): unknown
  askPeer(input: z.infer<typeof askPeerInput>): unknown
  replyToPeer(input: z.infer<typeof replyToPeerInput>): unknown
  cancelPeerAsk(input: z.infer<typeof cancelPeerAskInput>): unknown
}

/** The peer tools, sorted by name with the rest of the Router's tools. */
export function routerPeerTools(handlers: PeerToolHandlers): RouterTool[] {
  return [
    defineTool(
      'ask_peer',
      'Ask peer',
      "Ask the Router on another of the user's Macs to answer something or do something there: its threads, its workers' progress, its notes, or work in its projects. It goes to the thread there paired with this one, so follow-up asks from this thread share that thread's context; the first ask starts it. Returns at once with an askId and whether it was delivered or waits for that Mac to come online; the answer arrives later as a peer_reply event in this thread. Do not wait or poll for it.",
      askPeerInput,
      handlers.askPeer
    ),
    defineTool(
      'cancel_peer_ask',
      'Cancel peer ask',
      'Withdraw an ask this thread sent with ask_peer that is still open, when the answer is no longer needed. The other Mac stops work started only for it.',
      cancelPeerAskInput,
      handlers.cancelPeerAsk
    ),
    defineTool(
      'get_peer_project',
      'Get peer project',
      "Read one project's settings on another linked Mac: its name, description, repository, base branch, and agents. Fails when that Mac is offline.",
      getPeerProjectInput,
      handlers.getPeerProject
    ),
    defineTool(
      'list_peer_projects',
      'List peer projects',
      'List the projects on another linked Mac (id, name, description, repository), to decide which Mac a task belongs to. Fails when that Mac is offline. For anything beyond the project list, use ask_peer.',
      listPeerProjectsInput,
      handlers.listPeerProjects
    ),
    defineTool(
      'list_peers',
      'List peers',
      "List the user's other Macs linked for cross-device collaboration: id, name, whether each is online now, and what it lets you do (projects: read its project list and send messages; conversation or trusted: also ask_peer).",
      listPeersInput,
      handlers.listPeers
    ),
    defineTool(
      'reply_to_peer',
      'Reply to peer',
      'Answer a peer_ask event from another Mac yourself. Optional: when you do not call it, your reply at the end of the batch goes back on its own, as progress while workers you started or messaged for the ask are still at work and as done once they have finished. Use it to decline, to report a failure, or to send a reply other than your last message.',
      replyToPeerInput,
      handlers.replyToPeer
    ),
    defineTool(
      'send_to_peer',
      'Send to peer',
      "Send a short message to another linked Mac's Router, shown in the thread there paired with this one: the thread that asked this one, the one this thread's asks went to, or a new one the first time. It does not start work there and gets no reply; use ask_peer for that. Also use it to pass on what you learn after answering an ask. Returns whether it was delivered or waits for that Mac to come online.",
      sendToPeerInput,
      handlers.sendToPeer
    )
  ]
}
