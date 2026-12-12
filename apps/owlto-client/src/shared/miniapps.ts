import { z } from 'zod'
import { type AgentProvider, providerSchema } from './agents.js'
import type { AppSettings, Reply } from './app.js'
import { memoryProviderSchema } from './memory.js'

/**
 * Mini apps (spike): web apps an agent writes under the Apps folder, built by Owlto with
 * esbuild and run in a sandboxed frame from `owlto-miniapp://<appId>/`. They reach Owlto only
 * through postMessage to the page that frames them, which forwards calls to main.
 */

export const MINIAPP_SCHEME = 'owlto-miniapp'

/** A mini app's id: its folder name in the Apps folder, lowercase words joined by hyphens. */
export const MINIAPP_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const MINIAPP_ID_MAX_LENGTH = 64
export const miniappIdSchema = z.string().regex(MINIAPP_ID_PATTERN).max(MINIAPP_ID_MAX_LENGTH)
export const miniappCallSchema = z.object({
  appId: miniappIdSchema,
  method: z.string().min(1).max(64),
  args: z.unknown().optional(),
  /** Set by the framing page when the app asked to see the answer as it is written. */
  streamId: z.string().uuid().optional()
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
/** The answer so far of a streamed call, to the frame that made it. */
export const MINIAPP_PARTIAL_MESSAGE = 'owlto-miniapp:partial'
/** From the frame: the user pressed Escape and the app did not handle it. */
export const MINIAPP_ESCAPE_MESSAGE = 'owlto-miniapp:escape'

/** The event channel main sends `MiniappStreamText` on; spelled out in the preload. */
export const MINIAPP_STREAM_CHANNEL = 'owlto:miniapps-stream'
/** The whole answer so far of a streamed call, sent to the window that made it. */
export type MiniappStreamText = { streamId: string; text: string }

/** The event channel main sends `MiniappAppearance` on; spelled out in the preload. */
export const MINIAPP_APPEARANCE_CHANNEL = 'owlto:miniapps-appearance'

/**
 * Owlto's theme, resolved to light or dark, and its language. Main sends it to every app window
 * and panel, whose page passes it on to the app as the `theme` and `locale` events.
 */
export type MiniappAppearance = { theme: 'light' | 'dark'; locale: AppSettings['language'] }

/** The appearance for Owlto's settings; `system` follows macOS. */
export function miniappAppearance(
  settings: Pick<AppSettings, 'theme' | 'language'>,
  systemDark: boolean
): MiniappAppearance {
  const theme = settings.theme === 'system' ? (systemDark ? 'dark' : 'light') : settings.theme
  return { theme, locale: settings.language }
}

/** The event channel main sends `MiniappPanelOpen` on; the preload spells it out, as it
 * cannot load this file (zod). */
export const MINIAPP_PANEL_OPEN_CHANNEL = 'owlto:miniapps-panel-open'

/**
 * What a floating panel's page hears each time the panel shows, and passes on to the app:
 * the app the user was in, or null when the panel opened from Owlto.
 */
export type MiniappPanelOpen = { appId: string; app: MiniappSourceApp | null }

/**
 * How an app opens: in its own `window`, or as a floating `panel` that shows over every app,
 * centered on the screen with the pointer, and hides when the user clicks elsewhere or
 * presses Escape.
 */
export type MiniappSurfaceKind = 'window' | 'panel'

/**
 * A global hotkey, as an Electron accelerator: one to four modifiers in this order, then a
 * key, such as `Alt+Space` or `Command+Shift+G`. A function key may stand alone.
 */
export const MINIAPP_HOTKEY_MODIFIERS = ['Command', 'Control', 'Alt', 'Shift'] as const
const HOTKEY_KEY =
  /^(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|Space|Tab|Return|Backspace|Delete|Up|Down|Left|Right|Home|End|PageUp|PageDown|[-=,./;'`\\[\]])$/
const FUNCTION_KEY = /^F(?:[1-9]|1\d|2[0-4])$/

export function isMiniappHotkey(value: string): boolean {
  const parts = value.split('+')
  const key = parts.pop() ?? ''
  if (!HOTKEY_KEY.test(key)) return false
  // Each modifier at most once, in the order above.
  let last = -1
  for (const part of parts) {
    const index = (MINIAPP_HOTKEY_MODIFIERS as readonly string[]).indexOf(part)
    if (index <= last) return false
    last = index
  }
  return parts.length > 0 || FUNCTION_KEY.test(key)
}

export const miniappHotkeySchema = z
  .string()
  .max(64)
  .refine(isMiniappHotkey, 'Use one or more modifiers and a key, such as Alt+Space.')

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

/**
 * What a mini app must ask the user for before it may use it: AI, and the system calls that
 * read the selected text (`selection`), write into the app the user was in (`insert`), and
 * capture the screen (`screen`).
 */
export const miniappCapabilitySchema = z.enum(['ai', 'insert', 'screen', 'selection'])
export type MiniappCapability = z.infer<typeof miniappCapabilitySchema>
/** The capabilities that act on the rest of the Mac, which macOS must also allow Owlto. */
export const MINIAPP_SYSTEM_CAPABILITIES = ['selection', 'insert', 'screen'] as const

/**
 * What an app may declare in `permissions` in its `owlto.app.json`. An app can only use what
 * it declares: each capability above, and `network` for the hosts under `network.hosts`, each
 * of which the user approves in the app's settings.
 */
export const miniappPermissionSchema = z.enum(['ai', 'insert', 'network', 'screen', 'selection'])
export type MiniappPermission = z.infer<typeof miniappPermissionSchema>

/** The macOS privacy settings Owlto needs for system calls: Accessibility and Screen Recording. */
export type MiniappMacAccess = 'accessibility' | 'screen'
export const miniappMacAccessSchema = z.enum(['accessibility', 'screen'])

/** The app the user was in when Owlto showed a mini app; its system calls act on it. */
export type MiniappSourceApp = { name: string | null; bundleId: string | null }

/**
 * A host an app may reach over HTTPS: a domain name, optionally with a leading `*.` for its
 * subdomains. No scheme, port, or path, and no IP addresses or single-label names such as
 * localhost, so an app cannot reach the user's own machine or network by address.
 */
export const miniappHostSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(
    /^(\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
    'Use a domain name such as api.example.com or *.example.com, without https:// or a path.'
  )
/** Most hosts one app may declare. */
export const MINIAPP_HOST_LIMIT = 20

/** `owlto.app.json`. Owlto checks it before each build; other keys are left for later use. */
export const miniappManifestSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    permissions: z
      .array(miniappPermissionSchema)
      .max(10)
      .default([])
      .transform((list) => [...new Set(list)].sort()),
    network: z
      .object({ hosts: z.array(miniappHostSchema).max(MINIAPP_HOST_LIMIT).default([]) })
      .optional(),
    ai: z
      .object({
        /** The agent and model the app was written for; the user decides what it runs on. */
        suggested: z
          .object({
            agent: providerSchema,
            model: z.string().trim().min(1).max(200).nullable().default(null)
          })
          .optional()
      })
      .optional(),
    surfaces: z
      .object({
        window: z
          .object({
            size: z
              .object({ width: z.number().optional(), height: z.number().optional() })
              .optional()
          })
          .optional(),
        /** Declared, the app opens as a floating panel instead of a window. */
        panel: z
          .object({
            size: z
              .object({ width: z.number().optional(), height: z.number().optional() })
              .optional()
          })
          .optional()
      })
      .optional()
  })
  .superRefine((manifest, context) => {
    const hosts = manifest.network?.hosts ?? []
    if (hosts.length > 0 && !manifest.permissions.includes('network'))
      context.addIssue({
        code: 'custom',
        path: ['permissions'],
        message: 'Add "network" to permissions to reach the hosts under network.hosts.'
      })
  })
export type MiniappManifest = z.infer<typeof miniappManifestSchema>

/** Default AI call limits for one app. */
export const MINIAPP_PER_MINUTE_DEFAULT = 10
export const MINIAPP_PER_DAY_DEFAULT = 200

/** One app's own settings, kept by Owlto; the app cannot read or change them. */
export const miniappAppSettingsSchema = z.object({
  /** null follows the Apps project's agent and model. */
  aiProvider: providerSchema.nullable(),
  /** The model on `aiProvider`; null is that agent's default. Ignored when following. */
  aiModel: z.string().trim().min(1).max(200).nullable(),
  /** Most AI calls in any 60 seconds, and in any 24 hours. */
  perMinute: z.number().int().min(1).max(100),
  perDay: z.number().int().min(1).max(5000),
  /** The declared hosts the user lets the app reach. */
  hosts: z.array(miniappHostSchema).max(MINIAPP_HOST_LIMIT),
  /** The global hotkey that opens the app, or toggles its panel; null for none. */
  hotkey: miniappHotkeySchema.nullable()
})
export type MiniappAppSettings = z.infer<typeof miniappAppSettingsSchema>
export const defaultMiniappAppSettings: MiniappAppSettings = {
  aiProvider: null,
  aiModel: null,
  perMinute: MINIAPP_PER_MINUTE_DEFAULT,
  perDay: MINIAPP_PER_DAY_DEFAULT,
  hosts: [],
  hotkey: null
}
export const miniappAppSettingsUpdateSchema = miniappAppSettingsSchema.extend({
  appId: miniappIdSchema
})
export type MiniappAppSettingsUpdate = z.infer<typeof miniappAppSettingsUpdateSchema>

/** One finished `owlto.ai` call, for the app's call log. */
export type MiniappAiCall = {
  id: string
  method: 'ai.complete' | 'ai.json'
  agent: AgentProvider
  model: string | null
  startedAt: string
  durationMs: number
  status: 'ok' | 'error'
  /** Why it failed, as the app was told; null when it succeeded. */
  error: string | null
  inputTokens: number
  outputTokens: number
  costUsd: number | null
}

/** Everything the app settings dialog shows. */
export type MiniappDetail = {
  id: string
  name: string
  /** What the app declares, or null with `manifestProblem` when its manifest does not parse. */
  manifest: {
    permissions: MiniappPermission[]
    hosts: string[]
    suggested: { agent: AgentProvider; model: string | null } | null
  } | null
  manifestProblem: string | null
  /** How the app opens, from its manifest. */
  surface: MiniappSurfaceKind
  settings: MiniappAppSettings
  /**
   * Whether the saved hotkey works: `off` with none saved, `taken` when macOS or another app
   * already holds that combination.
   */
  hotkeyStatus: 'off' | 'on' | 'taken'
  /** What the user allowed the app, sorted. */
  granted: MiniappCapability[]
  /** Whether macOS gives Owlto the access system calls need. */
  macAccess: Record<MiniappMacAccess, boolean>
  /** AI calls in the last 60 seconds and the last 24 hours. */
  usage: { lastMinute: number; lastDay: number }
  /** The latest calls, newest first. */
  calls: MiniappAiCall[]
}

/** The event channel main sends `MiniappAsk` on; spelled out in the preload, like the one above. */
export const MINIAPP_ASK_CHANNEL = 'owlto:miniapps-ask'

/** A question for the user, shown in the app's window: may this app use `capability`? */
export type MiniappAsk = { askId: string; appId: string; capability: MiniappCapability }
export const miniappAnswerSchema = z.object({ askId: z.string().uuid(), allow: z.boolean() })
export type MiniappAnswer = z.infer<typeof miniappAnswerSchema>

/** The event channel main sends `MiniappAccessNeeded` on. */
export const MINIAPP_ACCESS_CHANNEL = 'owlto:miniapps-access-needed'
/** A system call failed because macOS does not give Owlto `access`; the window offers Settings. */
export type MiniappAccessNeeded = { appId: string; access: MiniappMacAccess }

/** Allows a capability the app declares, or takes it back so the app asks again next time. */
export const miniappGrantSchema = z.object({
  appId: miniappIdSchema,
  capability: miniappCapabilitySchema,
  allowed: z.boolean()
})
export type MiniappGrant = z.infer<typeof miniappGrantSchema>

/** Opening an app builds it first; a failed build leaves the window or panel closed. */
export type MiniappOpen = { opened: true } | { opened: false; build: MiniappBuild }

/** The mini app skill's folder name, and the `name` in its frontmatter. */
export const MINIAPP_SKILL_NAME = 'owlto-mini-app'

/**
 * Where Owlto installs the mini app skill for coding agents the user runs on their own: one
 * user-level skills folder each, named by the agents that read it. `agents` is
 * `~/.agents/skills`, which Codex and Cursor both read.
 */
export const miniappSkillTargetSchema = z.enum(['claude', 'agents', 'gemini'])
export type MiniappSkillTargetId = z.infer<typeof miniappSkillTargetSchema>

/**
 * The skill in one folder: `missing`; `current`, as Owlto would write it now; `outdated`,
 * written by Owlto for another version or other folders; `foreign`, a skill of the same name
 * Owlto did not write, which it never overwrites or removes.
 */
export type MiniappSkillState = 'missing' | 'current' | 'outdated' | 'foreign'

export type MiniappSkillTarget = {
  id: MiniappSkillTargetId
  /** The agents that read this folder, in a fixed order. */
  agents: AgentProvider[]
  /** The skill's folder, with the home folder shortened to `~`. */
  folder: string
  state: MiniappSkillState
}

/** The extension of a shared app file. */
export const MINIAPP_SHARE_EXTENSION = 'owltoapp'

/**
 * Why a shared app file was refused: `tooLarge`, past the size or file limits; `notShare`, not
 * a shared app file this version reads; `badPath`, a file outside the allowed source files;
 * `tampered`, the files do not match the digest; `badSignature`, the author's signature does
 * not match; `badManifest`, `owlto.app.json` does not parse; `missingEntry`, no
 * `owlto.app.json` or `src/main.tsx`; `notNewer`, an update to an installed app that is not
 * newer than the version installed.
 */
export type MiniappShareProblem =
  | 'tooLarge'
  | 'notShare'
  | 'badPath'
  | 'tampered'
  | 'badSignature'
  | 'badManifest'
  | 'missingEntry'
  | 'notNewer'

/** Who signed a shared app: the name they chose, and a short form of their key to compare. */
export type MiniappShareAuthor = { name: string | null; fingerprint: string }

/**
 * A newer version of an app installed from the same author's file: same shared id, same key.
 * It replaces the app's files and keeps its data and settings; what it newly asks for starts
 * not allowed.
 */
export type MiniappShareUpdate = {
  /** The installed app it replaces. */
  appId: string
  /** The installed app's name, which the new version may change. */
  name: string
  /** Permissions and hosts the installed version does not declare, sorted. */
  addedPermissions: MiniappPermission[]
  addedHosts: string[]
  /** Source files the new version adds, changes, and drops. */
  files: { added: number; changed: number; removed: number }
  /** The installed app's source was changed on this Mac since it was imported. */
  locallyModified: boolean
}

/** A shared app file that passed every check, before the user installs it. */
export type MiniappSharePreview = {
  /** Names this preview when the user installs it. */
  token: string
  name: string
  /** The id it installs under: its own, or a free one when that id is taken here. */
  appId: string
  /** The id the author gave it. */
  sharedId: string
  author: MiniappShareAuthor
  /** Whether this Mac's own key signed it. */
  mine: boolean
  /** What it declares, sorted; it starts with none of it allowed. */
  permissions: MiniappPermission[]
  hosts: string[]
  files: number
  bytes: number
  /** Set when it updates an installed app instead of installing a new one. */
  update: MiniappShareUpdate | null
}

/** Exporting an app: written, canceled in the save dialog, or stopped before the dialog. */
export type MiniappShareExport =
  | { kind: 'saved'; fileName: string }
  | { kind: 'canceled' }
  | { kind: 'buildFailed'; build: MiniappBuild }
  | { kind: 'invalid'; problem: MiniappShareProblem }

/** Picking a shared app file to import. */
export type MiniappShareOpen =
  | { kind: 'ready'; preview: MiniappSharePreview }
  | { kind: 'canceled' }
  | { kind: 'invalid'; problem: MiniappShareProblem }

/**
 * Installing a previewed app; a failed build leaves nothing installed, and a failed update
 * leaves the installed version as it was.
 */
export type MiniappShareImport =
  | { kind: 'imported'; appId: string }
  | { kind: 'updated'; appId: string }
  | { kind: 'buildFailed'; build: MiniappBuild }
  | { kind: 'expired' }

export const miniappShareTokenSchema = z.string().uuid()

/** `window.owlto.miniapps`. */
export interface MiniappsAPI {
  list(): Promise<Reply<MiniappSummary[]>>
  build(appId: string): Promise<Reply<MiniappBuild>>
  /** Builds the app and opens its window or panel, or brings the open one forward. */
  open(appId: string): Promise<Reply<MiniappOpen>>
  /** One call from a mini app, already checked to come from that app's frame. */
  call(input: MiniappCall): Promise<Reply<unknown>>
  /** The user's answer to a `MiniappAsk`. */
  answerAsk(answer: MiniappAnswer): Promise<Reply<void>>
  onAsk(listener: (ask: MiniappAsk) => void): () => void
  /** The answer so far of streamed calls this window made. */
  onStream(listener: (text: MiniappStreamText) => void): () => void
  /** One app's manifest, settings, AI permission, and call log. */
  detail(appId: string): Promise<Reply<MiniappDetail>>
  saveSettings(update: MiniappAppSettingsUpdate): Promise<Reply<MiniappDetail>>
  /**
   * Allows the app a capability it declares, or takes it back; taken back, it asks again the
   * next time it needs it.
   */
  setGrant(input: MiniappGrant): Promise<Reply<MiniappDetail>>
  /**
   * Deletes the app for good: its folder (source and build output) and everything Owlto keeps
   * for it (storage, permissions, settings, hotkey, call log). Returns the apps left.
   */
  remove(appId: string): Promise<Reply<MiniappSummary[]>>
  /** Opens the macOS privacy setting for `access`, first asking macOS to list Owlto there. */
  openSystemSettings(access: MiniappMacAccess): Promise<Reply<void>>
  /** Fires in an app's window or panel when a system call needs macOS access Owlto lacks. */
  onAccessNeeded(listener: (needed: MiniappAccessNeeded) => void): () => void
  /** Fires when apps were added or rebuilt, so a list can read them again. */
  onChanged(listener: () => void): () => void
  /** Owlto's theme and language, for an app window or panel to show its app in. */
  appearance(): Promise<Reply<MiniappAppearance>>
  /** Fires in app windows and panels when Owlto's theme or language changes. */
  onAppearance(listener: (appearance: MiniappAppearance) => void): () => void
  /** Hides the floating panel that calls it, such as on Escape. */
  hidePanel(): Promise<Reply<void>>
  /** Fires in a panel's page each time the panel shows. */
  onPanelOpen(listener: (open: MiniappPanelOpen) => void): () => void
  /** Where the mini app skill can go for coding agents, and whether it is there. */
  skillTargets(): Promise<Reply<MiniappSkillTarget[]>>
  /** Writes the skill into one target's folder, replacing an older copy Owlto wrote. */
  installSkill(target: MiniappSkillTargetId): Promise<Reply<MiniappSkillTarget[]>>
  /** Removes a copy of the skill Owlto wrote. */
  removeSkill(target: MiniappSkillTargetId): Promise<Reply<MiniappSkillTarget[]>>
  /**
   * Builds the app, then saves its source, signed with this Mac's key, as a shared app file
   * where the user picks. Never includes build output or anything Owlto keeps for the app.
   */
  exportShare(appId: string): Promise<Reply<MiniappShareExport>>
  /** Asks for a shared app file and checks it, without installing anything. */
  openShare(): Promise<Reply<MiniappShareOpen>>
  /** Installs the app last opened with `openShare`, with nothing allowed, and builds it. */
  importShare(token: string): Promise<Reply<MiniappShareImport>>
}
