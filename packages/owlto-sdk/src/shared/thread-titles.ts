import { z } from 'zod'
import { memoryProviderSchema } from './memory.js'

/** Longest thread title kept, in characters. */
export const THREAD_TITLE_LIMIT = 60

/**
 * How a new thread gets its title: once, from the user's first message. With `summarize`
 * on, an agent writes a short title; until it answers, or when it cannot, the thread shows
 * the message's first line.
 */
export const threadTitleSettingsSchema = z.object({
  summarize: z.boolean().catch(true),
  /** null follows the thread's own Router agent. */
  provider: memoryProviderSchema.nullable().catch(null),
  /** null uses the agent's default model. */
  claudeModel: z.string().trim().min(1).max(200).nullable().catch(null),
  codexModel: z.string().trim().min(1).max(200).nullable().catch(null)
})
export type ThreadTitleSettings = z.infer<typeof threadTitleSettingsSchema>
export const defaultThreadTitleSettings: ThreadTitleSettings = {
  summarize: true,
  provider: null,
  claudeModel: null,
  codexModel: null
}

/** A thread title on one line, within the limit; null when nothing is left. */
export function cleanThreadTitle(text: string): string | null {
  const line = text.split('\n').find((l) => l.trim()) ?? ''
  const title = line
    .trim()
    // Models sometimes add a label, quotes, or Markdown around the title.
    .replace(/^(title|标题)\s*[:：]\s*/i, '')
    .replace(/^[#*`>\s-]+/, '')
    .replace(/[*`]+$/, '')
    .replace(/^["'“”‘’「『《]+|["'“”‘’」』》]+$/g, '')
    .replace(/[.。]$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  return title ? Array.from(title).slice(0, THREAD_TITLE_LIMIT).join('') : null
}
