import { z } from 'zod'
import type { Reply } from './app.js'
import { memoryProviderSchema } from './memory.js'

/**
 * Mini apps (spike): web apps an agent writes under the Apps folder, built by Owlto with
 * esbuild and run in a sandboxed frame from `owlto-miniapp://<appId>/`. They reach Owlto only
 * through postMessage to the page that frames them, which forwards calls to main.
 */

export const MINIAPP_SCHEME = 'owlto-miniapp'
/** The hotkey that shows the Quick Window during the spike; a setting replaces it later. */
export const QUICK_WINDOW_SHORTCUT = 'CommandOrControl+Shift+Space'

export const miniappIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(64)
export const miniappCallSchema = z.object({
  appId: miniappIdSchema,
  method: z.string().min(1).max(64),
  args: z.unknown().optional()
})
export type MiniappCall = z.infer<typeof miniappCallSchema>

export const miniappUrl = (appId: string) => `${MINIAPP_SCHEME}://${appId}/index.html`

export type MiniappSummary = {
  id: string
  name: string
  /** When the last successful build finished, or null before the first one. */
  builtAt: string | null
}
export type MiniappBuild = {
  appId: string
  ok: boolean
  durationMs: number
  /** esbuild's warnings and errors, as it printed them. */
  log: string
}

/** Messages between a mini app's frame and the page that frames it. */
export const MINIAPP_CALL_MESSAGE = 'owlto-miniapp:call'
export const MINIAPP_RESULT_MESSAGE = 'owlto-miniapp:result'
export const MINIAPP_EVENT_MESSAGE = 'owlto-miniapp:event'

/** The event channel main sends `QuickWindowOpen` on; the preload spells it out, as it
 * cannot load this file (zod). */
export const QUICK_WINDOW_OPEN_CHANNEL = 'owlto:miniapps-quick-open'

/** What the Quick Window's page hears when the hotkey shows it. */
export type QuickWindowOpen = {
  appId: string
  /** Milliseconds since the epoch when main saw the hotkey. */
  pressedAt: number
}

/** Which of the user's agents answers mini apps' `owlto.ai` calls, and on which model. */
export const miniappSettingsSchema = z.object({
  /** null follows the Router's agent. */
  aiProvider: memoryProviderSchema.nullable().catch(null),
  /** null uses the agent's default model. */
  aiClaudeModel: z.string().trim().min(1).max(200).nullable().catch(null),
  aiCodexModel: z.string().trim().min(1).max(200).nullable().catch(null)
})
export type MiniappSettings = z.infer<typeof miniappSettingsSchema>
export const defaultMiniappSettings: MiniappSettings = {
  aiProvider: null,
  aiClaudeModel: null,
  aiCodexModel: null
}

/** What a mini app must ask the user for before it may use it. */
export const miniappCapabilitySchema = z.enum(['ai'])
export type MiniappCapability = z.infer<typeof miniappCapabilitySchema>

/** The event channel main sends `MiniappAsk` on; spelled out in the preload, like the one above. */
export const MINIAPP_ASK_CHANNEL = 'owlto:miniapps-ask'

/** A question for the user, shown in the app's window: may this app use `capability`? */
export type MiniappAsk = { askId: string; appId: string; capability: MiniappCapability }
export const miniappAnswerSchema = z.object({ askId: z.string().uuid(), allow: z.boolean() })
export type MiniappAnswer = z.infer<typeof miniappAnswerSchema>

/** Opening an app builds it first; a failed build leaves the window closed. */
export type MiniappOpen = { opened: true } | { opened: false; build: MiniappBuild }

/** `window.owlto.miniapps`. */
export interface MiniappsAPI {
  list(): Promise<Reply<MiniappSummary[]>>
  build(appId: string): Promise<Reply<MiniappBuild>>
  /** Builds the app and opens its window, or brings the open one forward. */
  open(appId: string): Promise<Reply<MiniappOpen>>
  /** One call from a mini app, already checked to come from that app's frame. */
  call(input: MiniappCall): Promise<Reply<unknown>>
  /** The user's answer to a `MiniappAsk`. */
  answerAsk(answer: MiniappAnswer): Promise<Reply<void>>
  onAsk(listener: (ask: MiniappAsk) => void): () => void
  /** Fires when apps were added or rebuilt, so a list can read them again. */
  onChanged(listener: () => void): () => void
  /** Hides the Quick Window, such as on Escape. */
  hideQuickWindow(): Promise<Reply<void>>
  onQuickWindowOpen(listener: (open: QuickWindowOpen) => void): () => void
}
