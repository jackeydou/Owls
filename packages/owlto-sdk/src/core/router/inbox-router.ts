import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { Router, SessionItem, ThreadItem } from '../../shared/app.js'
import type { MemoryProvider } from '../../shared/memory.js'
import type { RouterWorker } from '../../shared/router.js'
import { CHANNEL_INSTRUCTIONS_LIMIT } from '../../shared/router.js'
import type { ThreadTitleSettings } from '../../shared/thread-titles.js'
import type { UsageEntry } from '../../shared/usage-stats.js'
import type { RouterEngine } from './engine.js'
import type { EphemeralEngineFactory } from './engines/factory.js'
import { titleAgents } from './thread-titles.js'

/** Bump when INBOX_ROUTER_INSTRUCTIONS or INBOX_SUMMARY_INSTRUCTIONS changes. */
export const INBOX_ROUTER_PROMPT_VERSION = 2

export const INBOX_ROUTER_INSTRUCTIONS = `You are Owlto's message router. The user writes every message to one conversation; you decide which of their threads it belongs to. Each thread has its own coordinator that does the work, so you never answer or do the task yourself.

You read your notes (MEMORY.md), summaries of recent days, today's routing log, the current thread, the open threads, and the new message. Then reply with JSON only, one of:
{"action":"forward","thread":"<thread id>"} when the message continues, answers, or refers to the work of one listed thread;
{"action":"new"} when it starts work none of the threads is about;
{"action":"ask","question":"...","options":["...","..."]} only when it points to earlier work and you cannot tell which thread.

People chat the way they talk: a message usually goes on with what they were just talking about. When a current thread is shown, forward to it unless the message clearly starts something unrelated. Follow-ups, short replies, corrections, feedback on the last reply, "also" or "again", and words like "this" or "that one" continue it, even when they share no words with it. Judge by meaning and the work at hand, not by matching words. After a long gap (hours), a message that is not clearly a follow-up is more likely new work.
A message that answers a thread waiting on the user, or names its pull request, branch, project, or worker, belongs to that thread.
Use "new" when the message is plainly about other work than the current thread and no other thread fits.
Ask only when the message clearly refers to earlier work and two or more threads fit it equally well, and the current thread does not settle it. That it could be new or could be old is not a reason to ask: go with the current thread. When you ask, write one short question in the message's language, with 2 to 4 short options (thread names or "new topic").
When a pending question is shown, the new message is the user's answer: decide for the original message using it, and ask again only if it is still unclear.`

export const INBOX_SUMMARY_INSTRUCTIONS = `You keep the notes of Owlto's message router, which places the user's messages in threads. You get your current MEMORY.md and one day's routing log. Reply with JSON only: {"summary":"...","memory":"..."}.
summary: Markdown, at most 15 lines: what the user worked on that day, grouped by thread (thread id and what it is about), and any routing the user had to clarify.
memory: the full new MEMORY.md, at most 3000 characters, Markdown. Keep only what helps route future messages: which thread or project holds which kind of work, the user's words for things, and patterns from questions you had to ask. Drop threads that look finished and stale facts. Never store secrets.`

/**
 * Added to a channel's routing prompt while the channel has no instructions: the router sets
 * the channel up itself, so no work thread has to.
 */
export const CHANNEL_SETUP_INSTRUCTIONS = `This channel is new and has no instructions yet. When it was created, Owlto asked the user what they want to do here. Besides the usual actions you may reply:
{"action":"instructions","instructions":"...","reply":"..."} when the message tells what the channel is for (its purpose, the kind of work or projects it covers, how the user wants work done or replies written here) rather than asking for a piece of work now. instructions: clear standing rules for every thread in the channel, in Markdown, in the user's language, from what they said only. reply: one or two lines to the user in their language saying what you saved and that they can change it from the channel menu.
If the message hints at a purpose too vaguely to write instructions, use "ask" with a short question. If it asks for a piece of work, route it as usual ("new" or "forward") and leave the instructions for later.`

const ROUTER_TIMEOUT_MS = 30_000
const SUMMARY_TIMEOUT_MS = 120_000
const MESSAGE_LIMIT = 4_000
const MEMORY_LIMIT = 3_000
/** How much of a thread's last reply the router reads; follow-ups often refer to it. */
const REPLY_LIMIT = 400
/** Days back that maintenance still writes a missing summary for. */
const SUMMARY_DAYS = 7
/** Summaries the router reads besides today's log. */
const RECENT_SUMMARIES = 2
const MAINTAIN_EVERY_MS = 60 * 60 * 1000
const MAINTAIN_FIRST_MS = 2 * 60 * 1000

/** One open thread as the router sees it. */
export type InboxThread = {
  id: string
  title: string | null
  /** ISO time of its last change. */
  updatedAt: string
  status: Router['status']
  /** Where it came from besides the user's own messages. */
  origin: 'user' | 'peer' | 'automation'
  projects: string[]
  workers: { title: string; status: string; branch: string | null; pullRequest: number | null }[]
  /** The latest user message and Router reply, shortened. */
  lastUser: string | null
  /** ISO time of the latest user message: the newest one marks the thread the user is in. */
  lastUserAt: string | null
  lastReply: string | null
}

/** What the router decided for a message. */
export type InboxDecision =
  | { action: 'new' }
  | { action: 'forward'; threadId: string }
  | { action: 'ask'; question: string; options: string[] }
  /** Only in a channel without instructions: the message says what the channel is for. */
  | { action: 'instructions'; instructions: string; reply: string }

/** A message waiting on the user's answer to the router's question. */
export const pendingInboxSchema = z.object({
  commandId: z.string(),
  text: z.string(),
  question: z.string(),
  at: z.string(),
  /** The rest of the original send, kept so it reaches the thread as sent. */
  input: z.record(z.string(), z.unknown())
})
export type PendingInbox = z.infer<typeof pendingInboxSchema>

const decisionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('new') }),
  z.object({ action: z.literal('forward'), thread: z.string() }),
  z.object({
    action: z.literal('ask'),
    question: z.string().min(1),
    options: z.array(z.string()).default([])
  }),
  z.object({
    action: z.literal('instructions'),
    instructions: z.string().trim().min(1),
    reply: z.string().trim().min(1)
  })
])
const summarySchema = z.object({ summary: z.string(), memory: z.string() })

function jsonBody(text: string): unknown {
  const body = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

/**
 * The decision in the router's reply. A thread it names must be one it was shown; anything
 * else is no decision, so the caller falls back instead of acting on stray text.
 */
export function parseDecision(
  text: string,
  threadIds: ReadonlySet<string>,
  setup = false
): InboxDecision | null {
  const parsed = decisionSchema.safeParse(jsonBody(text))
  if (!parsed.success) return null
  const decision = parsed.data
  if (decision.action === 'instructions')
    return setup
      ? {
          action: 'instructions',
          instructions: decision.instructions.slice(0, CHANNEL_INSTRUCTIONS_LIMIT),
          reply: decision.reply.slice(0, 1000)
        }
      : null
  if (decision.action === 'forward')
    return threadIds.has(decision.thread) ? { action: 'forward', threadId: decision.thread } : null
  if (decision.action === 'ask') {
    const options = [...new Set(decision.options.map((o) => o.trim()).filter(Boolean))]
      .slice(0, 4)
      .map((o) => o.slice(0, 60))
    return { action: 'ask', question: decision.question.trim().slice(0, 500), options }
  }
  return decision
}

export function parseSummary(text: string): { summary: string; memory: string } | null {
  const parsed = summarySchema.safeParse(jsonBody(text))
  if (!parsed.success) return null
  return {
    summary: parsed.data.summary.trim(),
    memory: parsed.data.memory.trim().slice(0, MEMORY_LIMIT)
  }
}

const clip = (text: string | null, limit: number) =>
  text === null ? null : Array.from(text.replace(/\s+/g, ' ').trim()).slice(0, limit).join('')

/** The threads as the router reads them, newest first; the order is the caller's. */
export function renderThreads(threads: InboxThread[]): string {
  if (!threads.length) return 'No threads yet.'
  return threads
    .map((t) => {
      const lines = [
        `- thread ${t.id}: ${clip(t.title, 80) ?? '(untitled)'}`,
        `  last active ${t.updatedAt}; ${t.status}${t.origin === 'user' ? '' : `; from ${t.origin}`}${t.projects.length ? `; projects ${t.projects.join(', ')}` : ''}`
      ]
      for (const w of t.workers)
        lines.push(
          `  worker "${clip(w.title, 60)}" ${w.status}${w.branch ? ` branch ${w.branch}` : ''}${w.pullRequest ? ` PR #${w.pullRequest}` : ''}`
        )
      if (t.lastUser) lines.push(`  user said: ${clip(t.lastUser, 160)}`)
      if (t.lastReply) lines.push(`  coordinator said: ${clip(t.lastReply, REPLY_LIMIT)}`)
      return lines.join('\n')
    })
    .join('\n')
}

/**
 * The thread the user's latest message went to, and how long ago: the conversation in progress,
 * which a follow-up continues.
 */
export function currentThread(threads: InboxThread[]): InboxThread | null {
  let current: InboxThread | null = null
  for (const t of threads)
    if (t.lastUserAt && (!current?.lastUserAt || t.lastUserAt > current.lastUserAt)) current = t
  return current
}

export function renderCurrent(threads: InboxThread[], now: Date): string {
  const current = currentThread(threads)
  if (!current?.lastUserAt) return '(none)'
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(current.lastUserAt)) / 60_000))
  const ago =
    minutes < 1
      ? 'just now'
      : minutes < 120
        ? `${minutes} min ago`
        : `${Math.round(minutes / 60)} h ago`
  return `thread ${current.id}: ${clip(current.title, 80) ?? '(untitled)'}; the user last wrote there ${ago}`
}

/** The threads as the router is shown them, from their records, items, and workers. */
export function inboxThreads(
  routers: Router[],
  items: (router: Router) => ThreadItem[],
  workers: (router: Router) => RouterWorker[],
  projectName: (projectId: string) => string | null
): InboxThread[] {
  return routers.map((router) => {
    const list = items(router).map((entry) => entry.item)
    const lastUser = list.findLast((i) => i.kind === 'user' && !i.automation && !i.github)
    const lastReply = list.findLast((i) => i.kind === 'assistant' && i.status === 'completed')
    const origin = list.some((i) => i.kind === 'peer')
      ? 'peer'
      : list.some((i) => i.automation)
        ? 'automation'
        : 'user'
    const own = workers(router)
    return {
      id: router.id,
      title: router.title,
      updatedAt: router.updatedAt,
      status: router.status,
      origin,
      projects: [
        ...new Set(
          [router.projectId, ...own.map((w) => w.projectId)].flatMap((id) =>
            id ? (projectName(id) ?? []) : []
          )
        )
      ].sort(),
      workers: own
        .slice()
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
        .slice(0, 5)
        .map((w) => ({
          title: w.title ?? w.goal.split('\n')[0] ?? '',
          status: w.status,
          branch:
            w.workspace.kind === 'worktree' ? w.workspace.branch : (w.pullRequest?.branch ?? null),
          pullRequest: w.pullRequest?.number ?? null
        })),
      lastUser: lastUser?.text ?? null,
      lastUserAt: lastUser?.at ?? null,
      lastReply: lastReply?.text ?? null
    }
  })
}

export type RoutingRequest = {
  message: string
  threads: InboxThread[]
  pending: PendingInbox | null
  /** Set when the message was written in a channel: the threads are that channel's. */
  channel?: { name: string; instructions: string | null }
}

/** Local calendar day, as the log and summary file names use it. */
export function dayOf(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
const timeOf = (date: Date) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`

export type InboxRouterDeps = {
  /** Runs the routing prompt; the summary engine runs the notes prompt. */
  engine: EphemeralEngineFactory
  summaryEngine: EphemeralEngineFactory
  /** The agent and model are the user's pick for thread titles. */
  settings: () => ThreadTitleSettings
  /** The agent new threads run on; the router follows it when no agent is picked. */
  threadEngine: () => string
  /** The router's own folder: MEMORY.md, summaries/, log/, pending.json. */
  folder: string
  recordUsage?: (entry: UsageEntry) => void
  now?: () => Date
  timeoutMs?: number
}

/**
 * The single-thread message router: one short model turn per message that places it in a
 * thread, plus its own notes folder it keeps up to date once a day.
 */
export class InboxRouter {
  private timer: ReturnType<typeof setTimeout> | null = null
  private maintaining: Promise<void> | null = null
  private closed = false
  /** Each channel's own router: same agent, its own notes, log, and pending question. */
  private readonly channels = new Map<string, InboxRouter>()

  constructor(private readonly deps: InboxRouterDeps) {}

  /** MEMORY.md, summaries/, log/, and pending.json live here. */
  get folder(): string {
    return this.deps.folder
  }

  /** The router of one channel, by its inbox id, keeping its notes in channels/<id>. */
  channel(id: string): InboxRouter {
    let found = this.channels.get(id)
    if (!found) {
      found = new InboxRouter({ ...this.deps, folder: join(this.deps.folder, 'channels', id) })
      this.channels.set(id, found)
      if (this.timer) found.start()
    }
    return found
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }
  private path(...parts: string[]): string {
    return join(this.deps.folder, ...parts)
  }
  private async read(...parts: string[]): Promise<string | null> {
    try {
      return await readFile(this.path(...parts), 'utf8')
    } catch {
      return null
    }
  }
  private async write(text: string, ...parts: string[]): Promise<void> {
    const file = this.path(...parts)
    await mkdir(join(file, '..'), { recursive: true })
    await writeFile(file, text)
  }

  /** The agent's decision, or null when no agent is connected, it timed out, or replied badly. */
  async decide(request: RoutingRequest): Promise<InboxDecision | null> {
    const text = await this.prompt(request)
    const ids = new Set(request.threads.map((t) => t.id))
    for (const { provider, model } of this.agents()) {
      const engine = this.deps.engine({ provider, model, tools: [] })
      if ('code' in engine) continue
      const reply = await this.run(engine, provider, text, this.deps.timeoutMs ?? ROUTER_TIMEOUT_MS)
      return reply === null
        ? null
        : parseDecision(reply, ids, request.channel?.instructions === null)
    }
    return null
  }

  private agents(): { provider: MemoryProvider; model: string | null }[] {
    // The picked agent first, else the one new threads run on, then the other.
    return titleAgents(this.deps.settings(), this.deps.threadEngine())
  }

  private async prompt(request: RoutingRequest): Promise<string> {
    const now = this.now()
    const memory = (await this.read('MEMORY.md'))?.trim() || '(empty)'
    const summaries: string[] = []
    for (const day of await this.summaryDays()) {
      if (summaries.length >= RECENT_SUMMARIES) break
      const text = await this.read('summaries', `${day}.md`)
      if (text?.trim()) summaries.push(`### ${day}\n${text.trim()}`)
    }
    const log = (await this.read('log', `${dayOf(now)}.md`))?.trim()
    const parts = [
      `Now: ${now.toISOString()}`,
      `## MEMORY.md\n${memory}`,
      `## Recent days\n${summaries.join('\n\n') || '(none)'}`,
      `## Today's routing log\n${log ? log.split('\n').slice(-30).join('\n') : '(empty)'}`,
      `## Current thread\n${renderCurrent(request.threads, now)}`,
      `## Threads\n${renderThreads(request.threads)}`
    ]
    if (request.channel)
      parts.splice(
        1,
        0,
        `## Channel\nThe user wrote in their channel "${clip(request.channel.name, 80)}"; the threads are this channel's.${request.channel.instructions ? `\nWhat the channel is for:\n${Array.from(request.channel.instructions).slice(0, MEMORY_LIMIT).join('')}` : `\n${CHANNEL_SETUP_INSTRUCTIONS}`}`
      )
    if (request.pending)
      parts.push(
        `## Pending question\nThe user earlier wrote: ${clip(request.pending.text, 1000)}\nYou asked: ${request.pending.question}`
      )
    parts.push(
      `## ${request.pending ? "The user's answer" : 'New message'}\n${Array.from(request.message).slice(0, MESSAGE_LIMIT).join('')}`
    )
    return parts.join('\n\n')
  }

  private async summaryDays(): Promise<string[]> {
    try {
      return (await readdir(this.path('summaries')))
        .filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f))
        .map((f) => f.slice(0, 10))
        .sort()
        .reverse()
    } catch {
      return []
    }
  }

  /** Adds one line to today's routing log; the daily summary is written from it. */
  async record(line: string): Promise<void> {
    const now = this.now()
    const file = this.path('log', `${dayOf(now)}.md`)
    const previous = (await this.read('log', `${dayOf(now)}.md`)) ?? ''
    await mkdir(join(file, '..'), { recursive: true })
    await writeFile(file, `${previous}- ${timeOf(now)} ${line.replace(/\s+/g, ' ').trim()}\n`)
  }

  async pending(): Promise<PendingInbox | null> {
    const text = await this.read('pending.json')
    if (!text) return null
    const parsed = pendingInboxSchema.safeParse(jsonBody(text))
    return parsed.success ? parsed.data : null
  }
  async setPending(pending: PendingInbox | null): Promise<void> {
    if (pending) return this.write(JSON.stringify(pending, null, 2), 'pending.json')
    await rm(this.path('pending.json'), { force: true })
  }

  /** Writes missing summaries for the last days and updates MEMORY.md, every hour. */
  start(): void {
    if (this.timer || this.closed) return
    for (const channel of this.channels.values()) channel.start()
    const tick = (ms: number) => {
      this.timer = setTimeout(() => {
        void this.maintain().finally(() => {
          if (!this.closed) tick(MAINTAIN_EVERY_MS)
        })
      }, ms)
      this.timer.unref?.()
    }
    tick(MAINTAIN_FIRST_MS)
  }
  close(): void {
    for (const channel of this.channels.values()) channel.close()
    this.closed = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  /** One pass, oldest day first; a day whose summary fails is tried again next pass. */
  maintain(): Promise<void> {
    this.maintaining ??= this.maintainDays().finally(() => {
      this.maintaining = null
    })
    return this.maintaining
  }

  private async maintainDays(): Promise<void> {
    const today = dayOf(this.now())
    let logs: string[]
    try {
      logs = (await readdir(this.path('log')))
        .filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f))
        .map((f) => f.slice(0, 10))
    } catch {
      return
    }
    const done = new Set(await this.summaryDays())
    const days = logs
      .filter((day) => day < today && !done.has(day))
      .sort()
      .slice(-SUMMARY_DAYS)
    for (const day of days) {
      if (this.closed) return
      const log = (await this.read('log', `${day}.md`))?.trim()
      if (!log) continue
      const memory = (await this.read('MEMORY.md'))?.trim() || '(empty)'
      const reply = await this.summarize(
        `## MEMORY.md\n${memory}\n\n## Routing log for ${day}\n${log}`
      )
      if (!reply) return
      await this.write(`${reply.summary}\n`, 'summaries', `${day}.md`)
      if (reply.memory) await this.write(`${reply.memory}\n`, 'MEMORY.md')
    }
  }

  private async summarize(text: string): Promise<{ summary: string; memory: string } | null> {
    for (const { provider, model } of this.agents()) {
      const engine = this.deps.summaryEngine({ provider, model, tools: [] })
      if ('code' in engine) continue
      const reply = await this.run(engine, provider, text, SUMMARY_TIMEOUT_MS)
      return reply === null ? null : parseSummary(reply)
    }
    return null
  }

  private async run(
    engine: RouterEngine,
    provider: MemoryProvider,
    text: string,
    timeoutMs: number
  ): Promise<string | null> {
    const timer = setTimeout(() => engine.abort(), timeoutMs)
    timer.unref?.()
    const texts = new Map<string, string>()
    try {
      const outcome = await engine.run(
        { batchId: randomUUID(), text, attachments: [], native: null },
        {
          item: (item: SessionItem) => {
            if (item.kind === 'assistant') texts.set(item.id, item.text)
          },
          usage: (usage) =>
            this.deps.recordUsage?.({
              ...usage,
              agent: provider,
              role: 'inbox',
              projectId: null,
              workerId: null
            })
        }
      )
      if (outcome.status !== 'completed') return null
      return [...texts.values()].filter(Boolean).join('\n')
    } catch (error) {
      console.warn('[inbox] the message router could not run:', (error as Error).message)
      return null
    } finally {
      clearTimeout(timer)
    }
  }
}
