import { randomUUID } from 'node:crypto'
import type { SessionItem } from '../../shared/app.js'
import { dreamingProvider, type MemoryProvider } from '../../shared/memory.js'
import { cleanThreadTitle, type ThreadTitleSettings } from '../../shared/thread-titles.js'
import type { UsageEntry } from '../../shared/usage-stats.js'
import type { EphemeralEngineFactory } from './engines/factory.js'

/** Bump when THREAD_TITLE_INSTRUCTIONS changes. */
export const THREAD_TITLE_PROMPT_VERSION = 1

export const THREAD_TITLE_INSTRUCTIONS = `You name conversations. You get the first message a user wrote in a new conversation, and you reply with a short title for it: what the user wants, in at most 8 words (at most 16 characters for Chinese or Japanese), in the language of the message. Reply with the title only: no quotes, no label, no Markdown, no ending period. Do not answer or carry out the message, do not ask questions, and do not use any tool.`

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

/** The agent and model that write titles: the user's pick, or the thread's own agent. */
export function titleAgent(
  settings: ThreadTitleSettings,
  threadEngine: string
): { provider: MemoryProvider; model: string | null } {
  const provider = dreamingProvider(settings.provider, threadEngine)
  return {
    provider,
    model: provider === 'claude-code' ? settings.claudeModel : settings.codexModel
  }
}

/** Writes thread titles with one short turn on one of the user's agents. */
export class ThreadTitler implements ThreadTitles {
  constructor(private readonly deps: ThreadTitlerDeps) {}

  async summarize(text: string, threadEngine: string): Promise<string | null> {
    const settings = this.deps.settings()
    const message = text.trim()
    if (!settings.summarize || !message) return null
    const { provider, model } = titleAgent(settings, threadEngine)
    const engine = this.deps.engine({ provider, model, tools: [] })
    if ('code' in engine) return null
    const timer = setTimeout(() => engine.abort(), this.deps.timeoutMs ?? TIMEOUT_MS)
    timer.unref?.()
    const texts = new Map<string, string>()
    try {
      const outcome = await engine.run(
        {
          batchId: randomUUID(),
          text: `The user's first message:\n<message>\n${Array.from(message).slice(0, MESSAGE_LIMIT).join('')}\n</message>\n\nReply with its title only.`,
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
      return cleanThreadTitle([...texts.values()].filter(Boolean).join('\n'))
    } catch (error) {
      console.warn('[titles] could not summarize a thread title:', (error as Error).message)
      return null
    } finally {
      clearTimeout(timer)
    }
  }
}
