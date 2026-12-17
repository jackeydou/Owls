import { randomUUID } from 'node:crypto'
import {
  type AppEvent,
  type AppSettings,
  type AppSnapshot,
  type Router,
  type SessionItem,
  settingsUpdateSchema,
  type ThreadItem
} from '@owlto/sdk/shared/app.js'
import {
  dividers,
  MERGED_PAGE,
  mergedThreads,
  mergeThreads,
  openQuestion
} from '@owlto/sdk/shared/conversation.js'
import { z } from 'zod'

/** One CLI call through the server's control socket. */
export type Call = <T>(method: string, input?: unknown) => Promise<T>
/** Subscribes to app events; returns the unsubscribe. */
export type Listen = (listener: (event: AppEvent) => void) => () => void

/** The two ways the server can talk, as the CLI names them. */
export type ThreadMode = 'single' | 'threads'

export function threadMode(settings: AppSettings): ThreadMode {
  return settings.features.singleThread ? 'single' : 'threads'
}

/**
 * The settings with single-thread mode set, in the shape the `settings` method accepts: every
 * preference the user edits, without the fields only the host writes.
 */
export function modeUpdate(settings: AppSettings, mode: ThreadMode): unknown {
  const [editable] = settingsUpdateSchema.options
  return z.object(editable.shape).parse({
    ...settings,
    features: { ...settings.features, singleThread: mode === 'single' }
  })
}

/** This server's conversation, or null when single-thread mode is off or nothing was sent yet. */
export function localInbox(snapshot: AppSnapshot, deviceId: string): Router | null {
  return snapshot.routers.find((r) => r.inbox && !r.channel && r.deviceId === deviceId) ?? null
}

const time = (at: string) =>
  new Date(at).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })

function itemLines(item: SessionItem): string[] {
  if (item.kind === 'user') return [`> ${item.text}`]
  if (item.kind === 'assistant') {
    const lines = [item.status === 'failed' ? `(failed) ${item.text}` : item.text]
    item.choices?.forEach((choice, i) => {
      lines.push(`  ${i + 1}. ${choice}`)
    })
    return lines
  }
  if (item.kind === 'worker') return [`[worker] ${item.text}`]
  if (item.kind === 'notice') return [`(${item.text})`]
  return []
}

/**
 * The conversation as the Web UI shows it, in plain text: the inbox and the latest threads in
 * time order, with a wavy line, the time, and the thread's id wherever the list moves to
 * another thread, so the reader can `owlto read` or `owlto send` to it.
 */
export function conversationText(
  inbox: Router | null,
  routers: Router[],
  items: Record<string, ThreadItem[]>,
  limit: number
): string {
  const { threads } = mergedThreads(routers, inbox ?? undefined, limit)
  const segments = mergeThreads(threads, items)
  const breaks = dividers(segments)
  const out: string[] = []
  segments.forEach((segment, i) => {
    if (breaks[i] || (i === 0 && !segment.router.inbox))
      out.push(`~~~~~~ ${time(segment.at)}  ${segment.router.id}`)
    for (const item of segment.items) {
      const lines = itemLines(item)
      if (lines.length) out.push(...lines, '')
    }
    // A thread's problem shows once, under its latest run.
    if (segment.last && segment.router.error)
      out.push(`(failed) ${segment.router.error.message}`, '')
  })
  return out.join('\n').trimEnd()
}

/** Loads and prints the conversation's latest `limit` threads. */
export async function readConversation(call: Call, limit = MERGED_PAGE): Promise<string> {
  const [snapshot, deviceId] = await Promise.all([
    call<AppSnapshot>('snapshot'),
    call<string>('device-id')
  ])
  const inbox = localInbox(snapshot, deviceId)
  if (!inbox && threadMode(snapshot.settings) === 'threads')
    throw new Error('Single-thread mode is off. Turn it on with `owlto mode single`.')
  const { threads } = mergedThreads(snapshot.routers, inbox ?? undefined, limit)
  const lists = await Promise.all(
    threads.map((r) => call<ThreadItem[]>('router-items', { routerId: r.id, after: 0 }))
  )
  const items = Object.fromEntries(threads.map((r, i) => [r.id, lists[i] ?? []]))
  return conversationText(inbox, snapshot.routers, items, limit) || '(The conversation is empty.)'
}

/** Where the message router put a message: a thread, or a question back to the user. */
export type Placement =
  | { kind: 'thread'; routerId: string }
  | { kind: 'question'; question: string; choices: string[] }
  | { kind: 'failed'; message: string }

/**
 * A number answers the router's open question with that choice, the way the Web UI's buttons
 * do; anything else is sent as written.
 */
export function answerText(text: string, items: ThreadItem[]): string {
  const question = openQuestion(items)
  const pick = /^\d+$/.test(text) ? Number(text) : 0
  return question?.choices?.[pick - 1] ?? text
}

/**
 * Sends a message to the conversation and waits until the message router places it: the
 * thread that got it, or the question it asked instead.
 */
export async function say(call: Call, listen: Listen, text: string): Promise<Placement> {
  const snapshot = await call<AppSnapshot>('snapshot')
  if (threadMode(snapshot.settings) === 'threads')
    throw new Error(
      'Single-thread mode is off. Turn it on with `owlto mode single`, or start a thread with `owlto new`.'
    )
  // Without a project, the host answers with this device's inbox in single-thread mode.
  const inbox = await call<Router>('router-create', { projectId: null })
  const before = await call<ThreadItem[]>('router-items', { routerId: inbox.id, after: 0 })
  const commandId = randomUUID()
  const placed = new Promise<Placement>((resolvePlaced) => {
    const off = listen((event) => {
      const done = (placement: Placement) => {
        off()
        resolvePlaced(placement)
      }
      if (event.type === 'thread-items' && event.routerId !== inbox.id) {
        // The message, or after a question the first message with the answer, lands here.
        const landed = event.items.some(
          ({ item, rev }) =>
            rev !== null && item.kind === 'user' && (item.id === commandId || item.mirror)
        )
        if (landed) done({ kind: 'thread', routerId: event.routerId })
        return
      }
      if (event.type !== 'thread-items') return
      const reply = event.items.find(
        ({ item, rev, position }) =>
          rev !== null && item.kind === 'assistant' && position >= before.length
      )
      if (reply?.item.status === 'failed') done({ kind: 'failed', message: reply.item.text })
      else if (reply)
        done({ kind: 'question', question: reply.item.text, choices: reply.item.choices ?? [] })
    })
  })
  await call('router-send', {
    routerId: inbox.id,
    commandId,
    text: answerText(text, before),
    attachments: [],
    cardIds: []
  })
  return placed
}

export function placementText(placement: Placement, routers: Router[]): string {
  if (placement.kind === 'failed') return `The message router failed: ${placement.message}`
  if (placement.kind === 'question') {
    const lines = [placement.question]
    placement.choices.forEach((choice, i) => {
      lines.push(`  ${i + 1}. ${choice}`)
    })
    if (placement.choices.length) lines.push('', 'Answer with `owlto say <number>` or in words.')
    return lines.join('\n')
  }
  const thread = routers.find((r) => r.id === placement.routerId)
  return `→ ${placement.routerId}  ${thread?.title ?? ''}\nFollow it with \`owlto conversation\` or \`owlto read ${placement.routerId}\`.`
}
