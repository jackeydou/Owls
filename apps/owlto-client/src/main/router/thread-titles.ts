import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { SessionItem } from '../../shared/app.js'
import { dreamingProvider, type MemoryProvider } from '../../shared/memory.js'
import { cleanThreadTitle, type ThreadTitleSettings } from '../../shared/thread-titles.js'
import type { UsageEntry } from '../../shared/usage-stats.js'
import type { RouterEngine } from './engine.js'
import type { EphemeralEngineFactory } from './engines/factory.js'

/** Bump when THREAD_TITLE_INSTRUCTIONS changes. */
export const THREAD_TITLE_PROMPT_VERSION = 2

export const THREAD_TITLE_INSTRUCTIONS = `Write a short title for the user's message: what they want, at most 8 words (16 characters in Chinese or Japanese), in the message's language. Do not answer it. Reply with JSON only: {"title":"..."}`

const replySchema = z.object({ title: z.string() })

/**
 * The title in the agent's reply, which must be `{"title": "..."}`; a code fence around it
 * is allowed. Anything else is no title, so stray text never becomes one.
 */
export function parseTitleReply(text: string): string | null {
  const body = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  let value: unknown
  try {
    value = JSON.parse(body)
  } catch {
    return null
  }
  const parsed = replySchema.safeParse(value)
  return parsed.success ? cleanThreadTitle(parsed.data.title) : null
}

/** Longest part of the first message the agent reads. */
const MESSAGE_LIMIT = 4_000
const TIMEOUT_MS = 60_000

/** Summarizes a thread's first message into its title. */
export type ThreadTitles = {
  /** The title, or null when summarizing is off or the agent gave none. Never throws. */
  summarize(text: string, threadEngine: string): Promise<string | null>
}

export type ThreadTitlerDeps = {
  engine: EphemeralEngineFactory
  settings: () => ThreadTitleSettings
  recordUsage?: (entry: UsageEntry) => void
  timeoutMs?: number
}

/**
 * The agents that may write a title, in order: the user's pick (or the thread's own agent),
 * then the other one, for when the first is not connected. Each runs on its own model setting.
 */
export function titleAgents(
  settings: ThreadTitleSettings,
  threadEngine: string
): { provider: MemoryProvider; model: string | null }[] {
  const first = dreamingProvider(settings.provider, threadEngine)
  const other: MemoryProvider = first === 'claude-code' ? 'codex' : 'claude-code'
  return [first, other].map((provider) => ({
    provider,
    model: provider === 'claude-code' ? settings.claudeModel : settings.codexModel
  }))
}

/** Writes thread titles with one short turn on one of the user's agents. */
export class ThreadTitler implements ThreadTitles {
  constructor(private readonly deps: ThreadTitlerDeps) {}

  async summarize(text: string, threadEngine: string): Promise<string | null> {
    const settings = this.deps.settings()
    const message = text.trim()
    if (!settings.summarize || !message) return null
    // The first agent that is connected writes it; none connected means no title.
    for (const { provider, model } of titleAgents(settings, threadEngine)) {
      const engine = this.deps.engine({ provider, model, tools: [] })
      if (!('code' in engine)) return this.write(engine, provider, message)
    }
    return null
  }

  private async write(
    engine: RouterEngine,
    provider: MemoryProvider,
    message: string
  ): Promise<string | null> {
    const timer = setTimeout(() => engine.abort(), this.deps.timeoutMs ?? TIMEOUT_MS)
    timer.unref?.()
    const texts = new Map<string, string>()
    try {
      const outcome = await engine.run(
        {
          batchId: randomUUID(),
          text: Array.from(message).slice(0, MESSAGE_LIMIT).join(''),
          attachments: [],
          native: null
        },
        {
          item: (item: SessionItem) => {
            if (item.kind === 'assistant') texts.set(item.id, item.text)
          },
          usage: (usage) =>
            this.deps.recordUsage?.({
              ...usage,
              agent: provider,
              role: 'title',
              projectId: null,
              workerId: null
            })
        }
      )
      if (outcome.status === 'interrupted') return null
      return parseTitleReply([...texts.values()].filter(Boolean).join('\n'))
    } catch (error) {
      console.warn('[titles] could not summarize a thread title:', (error as Error).message)
      return null
    } finally {
      clearTimeout(timer)
    }
  }
}
