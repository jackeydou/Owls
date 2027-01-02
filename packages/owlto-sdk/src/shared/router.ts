import { z } from 'zod'
import { providerSchema } from './agents.js'
import { ATTACHMENT_LIMIT, attachmentSchema } from './attachments.js'
import { ATTACHED_CARD_LIMIT, cardIdSchema, messageQuoteSchema } from './cards.js'
import { MENTION_CHIP_LIMIT, mentionChipSchema } from './mentions.js'
import { ROUTER_INSTRUCTIONS_LIMIT } from './router-instructions.js'

const permissionValues = ['read-only', 'workspace-write', 'full-access'] as const
const providerValues = ['codex', 'claude-code', 'cursor', 'antigravity'] as const

export const routerEngineSchema = z.enum(['owlto', 'claude-code', 'codex', 'cursor', 'antigravity'])
/** Router engines that run on an agent driven over the Agent Client Protocol. */
export const ACP_ROUTER_ENGINES = ['cursor', 'antigravity'] as const
export type AcpRouterEngineId = (typeof ACP_ROUTER_ENGINES)[number]
export const isAcpRouterEngine = (engine: string): engine is AcpRouterEngineId =>
  (ACP_ROUTER_ENGINES as readonly string[]).includes(engine)
/** Model providers the Owlto engine accepts. `custom` is any OpenAI-compatible endpoint. */
export const owltoProviderSchema = z.enum([
  'anthropic',
  'custom',
  'deepseek',
  'google',
  'openai',
  'openrouter'
])
export const owltoThinkingSchema = z.enum(['off', 'minimal', 'low', 'medium', 'high'])
export const owltoModelSchema = z.object({
  provider: owltoProviderSchema,
  model: z.string().trim().min(1).max(200),
  thinking: owltoThinkingSchema.default('low'),
  baseUrl: z
    .string()
    .url()
    .max(2048)
    .refine((url) => /^https?:\/\//i.test(url), 'Use an http or https URL.')
    .nullable()
    .default(null)
})
/** A Router model name; null runs the agent's own default. */
export const routerModelSchema = z.string().trim().min(1).max(200).nullable()
/** Ready-made choices for how long a finished worker keeps its worktree; any other day count is custom. */
export const WORKTREE_CLEANUP_PRESETS = [3, 7, 15] as const
export const DEFAULT_WORKTREE_CLEANUP_DAYS = 7
export const WORKTREE_CLEANUP_MAX_DAYS = 365
export const worktreeCleanupDaysSchema = z.number().int().min(1).max(WORKTREE_CLEANUP_MAX_DAYS)
export const routerSettingsSchema = z.object({
  /**
   * The agent a new thread's Router starts on: the one picked for the last new thread.
   * Each thread keeps its own agent and model for life; this is only the next default.
   */
  engine: routerEngineSchema,
  /** The model the next new thread starts with; null uses the agent's default. */
  model: routerModelSchema.default(null),
  owlto: owltoModelSchema.nullable(),
  /** Workers that can write run in their own git worktree when the project is a repository. */
  worktrees: z.boolean(),
  /**
   * Days a finished worker's clean worktree stays on disk before its folder is removed;
   * the branch stays, so the worker can go on. Added later, so older rows get the default.
   */
  worktreeCleanupDays: worktreeCleanupDaysSchema
    .catch(DEFAULT_WORKTREE_CLEANUP_DAYS)
    .default(DEFAULT_WORKTREE_CLEANUP_DAYS),
  /**
   * The user's own Router instructions; null uses the defaults. Added later, so
   * older rows get the defaults.
   */
  instructions: z
    .string()
    .max(ROUTER_INSTRUCTIONS_LIMIT)
    .refine((text) => text.trim() !== '', 'Router instructions cannot be empty.')
    .nullable()
    .default(null)
})
/**
 * The built-in Router engine (Owlto's own model and API key) is hidden for now: Settings and
 * onboarding don't offer it and new installs start on Claude Code. A user already on it keeps it.
 */
export const BUILTIN_ROUTER_ENABLED = false
export const defaultRouterSettings: RouterSettings = {
  engine: BUILTIN_ROUTER_ENABLED ? 'owlto' : 'claude-code',
  model: null,
  owlto: null,
  worktrees: true,
  worktreeCleanupDays: DEFAULT_WORKTREE_CLEANUP_DAYS,
  instructions: null
}

/**
 * Longest report summary kept. It is a safety bound, not a style limit: the
 * Router's batch shows the start of a long summary and recall pages the rest,
 * so a summary cut here would be lost for good.
 */
export const WORKER_SUMMARY_LIMIT = 20_000
/** What a preview artifact shows: an HTML page rendered in Owlto, or an image. */
export const PREVIEW_FORMATS = ['html', 'image'] as const
export type PreviewFormat = (typeof PREVIEW_FORMATS)[number]
/** Longest preview title kept; the viewer shows it as the preview's name. */
export const PREVIEW_TITLE_LIMIT = 120
/** A file, URL, or short note the worker points the Router at. */
export const referenceArtifactSchema = z.object({
  kind: z.enum(['file', 'url', 'note']),
  ref: z.string().max(2000)
})
/**
 * A file the worker made for the user to look at, in its task artifacts folder. Owlto
 * checks the file is in that folder and matches `format` before it keeps the artifact.
 */
export const previewArtifactSchema = z.object({
  kind: z.literal('preview'),
  ref: z.string().max(2000),
  title: z.string().trim().min(1).max(PREVIEW_TITLE_LIMIT),
  format: z.enum(PREVIEW_FORMATS)
})
export type PreviewArtifact = z.infer<typeof previewArtifactSchema>
/**
 * A mini app the worker made or changed in the Apps folder; `ref` is its id. Owlto checks
 * the app exists and its last build passed before it takes a report tool call with one.
 */
export const appArtifactSchema = z.object({
  kind: z.literal('app'),
  ref: z.string().max(64),
  title: z.string().trim().min(1).max(PREVIEW_TITLE_LIMIT)
})
export type AppArtifact = z.infer<typeof appArtifactSchema>
/** How many of a worker's previews it keeps; the oldest go first. */
export const PREVIEW_HISTORY_LIMIT = 100
/** Most artifacts one report carries. */
export const WORKER_ARTIFACT_LIMIT = 20
export const workerArtifactSchema = z.union([
  referenceArtifactSchema,
  previewArtifactSchema,
  appArtifactSchema
])
export type WorkerArtifact = z.infer<typeof workerArtifactSchema>
/** One artifact as a batch or memory line shows it: `kind:ref`, with a preview's or app's title. */
export function artifactLine(artifact: WorkerArtifact): string {
  if (artifact.kind === 'app') return `app:${JSON.stringify(artifact.title)} ${artifact.ref}`
  if (artifact.kind !== 'preview') return `${artifact.kind}:${artifact.ref}`
  return `preview:${JSON.stringify(artifact.title)} (${artifact.format}) ${artifact.ref}`
}
export const workerReportSchema = z.object({
  status: z.enum(['done', 'blocked', 'needs_input', 'progress']),
  summary: z.string().max(WORKER_SUMMARY_LIMIT),
  artifacts: z.array(workerArtifactSchema).max(WORKER_ARTIFACT_LIMIT).default([])
})
/** A user message waiting for the worker's current turn to end. */
export const pendingWorkerMessageSchema = z.object({
  id: z.string(),
  text: z.string(),
  attachments: z.array(attachmentSchema).optional(),
  createdAt: z.string()
})
/**
 * How each agent takes a message in the middle of a turn. Claude Code (streaming
 * input) and Codex (`turn/steer`) fold it into the running turn; ACP has no such
 * call, so a Cursor or Antigravity turn is cancelled and the message starts the next one.
 */
export const STEER_MODES = {
  'claude-code': 'inject',
  codex: 'inject',
  cursor: 'restart',
  antigravity: 'restart'
} as const satisfies Record<(typeof providerValues)[number], 'inject' | 'restart'>
export type SteerMode = (typeof STEER_MODES)[keyof typeof STEER_MODES]
export const workerStatusSchema = z.enum([
  'queued',
  'starting',
  'running',
  'waiting',
  'reported',
  'idle',
  'stopped',
  'failed',
  'removed'
])
/** Where a worker's worktree starts: the checkout HEAD, the remote default, or its parent's branch. */
export const worktreeBaseSchema = z.enum(['head', 'default-branch', 'parent'])
/**
 * Where a worker runs. `checkout` is the project directory itself; a
 * `worktree` is a linked git worktree Owlto created for this worker (RFC 11.1).
 * `active` worktrees belong to a live worker; after removal one is `released`,
 * or `kept` because it still has uncommitted changes.
 */
export const workerWorkspaceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('checkout') }),
  z.object({
    kind: z.literal('worktree'),
    /** Top level of the project's repository, where git commands for this worktree run. */
    repo: z.string(),
    path: z.string(),
    /** The worker's working directory: `path` plus the project's subdirectory in the repository. */
    cwd: z.string(),
    branch: z.string(),
    base: worktreeBaseSchema,
    /** The parent worker's branch when `base` is `parent`. */
    baseBranch: z.string().nullable(),
    /** The commit the branch started from; null until the worktree exists. */
    baseCommit: z.string().nullable(),
    state: z.enum(['active', 'kept', 'released'])
  })
])
/**
 * The pull request a worker's branch opened. It names the repository instead of
 * a local path, so it outlives the worktree and means the same on any device.
 */
export const workerPullRequestLinkSchema = z.object({
  owner: z.string(),
  name: z.string(),
  branch: z.string(),
  number: z.number().int().positive()
})
export const workerSchema = z.object({
  id: z.string(),
  routerId: z.string(),
  /**
   * The project this worker runs in. Threads are global, so it is set per
   * dispatch. Null runs the worker in the user's workspace folder, for tasks
   * that belong to no project.
   */
  projectId: z.string().nullable(),
  sessionId: z.string(),
  provider: z.enum(providerValues),
  goal: z.string(),
  /** Short label for the map and references; null falls back to the goal's first line. */
  title: z.string().nullable(),
  /** The worker whose result led the Router to dispatch this one; null hangs off the Router. */
  parentId: z.string().nullable(),
  /** Background passed to the first turn; kept so a queued worker can start later. */
  context: z.string().nullable(),
  permission: z.enum(permissionValues),
  /** The message a queued worker sends when it starts: its first turn or a Router follow-up. */
  next: z.string().nullable(),
  /** Files the user attached to the messages waiting in `next`. */
  nextAttachments: z.array(attachmentSchema).optional(),
  /** True when only the user wrote what waits in `next`, so it is shown as theirs. */
  nextFromUser: z.boolean().optional(),
  /**
   * Messages the user wrote while the worker was busy, oldest first. They go out as
   * the next turn when the current one ends, or earlier when the user steers one in.
   */
  pending: z.array(pendingWorkerMessageSchema).optional(),
  status: workerStatusSchema,
  workspace: workerWorkspaceSchema,
  pullRequest: workerPullRequestLinkSchema.nullable(),
  report: workerReportSchema.nullable(),
  /**
   * The worker session's last item when `report` came in. The worker panel folds everything
   * up to it behind the report, so a later turn does not unfold it. Missing on older workers.
   */
  reportedThrough: z.string().nullable().optional(),
  /**
   * Every preview the worker reported, final or progress, checked when it came in and
   * newest last, one per file. The viewer finds previews here, so a later report does
   * not break the link to an earlier one while the thread exists.
   */
  previews: z.array(previewArtifactSchema).max(PREVIEW_HISTORY_LIMIT).optional(),
  /**
   * True when the user marked a failed or blocked worker as handled, so it stops
   * waiting on them in the projects list and the map. Cleared once the worker
   * runs again, so a new report that needs the user brings it back.
   */
  resolved: z.boolean().optional(),
  /** True when the last report did not match the schema and was rebuilt from raw text. */
  degraded: z.boolean(),
  /** Latest done report, failure, or stop in UTC. Retained while another turn runs. */
  completedAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string()
})
export const routerStatusSchema = z.enum(['idle', 'running', 'failed', 'interrupted'])
function acpNativeSchema<T extends AcpRouterEngineId>(engine: T) {
  return z.object({
    engine: z.literal(engine),
    sessionId: z.string().nullable(),
    promptVersion: z.number().int(),
    custom: z.string().optional()
  })
}
/** The engine session a Router last ran in, used to resume it or detect a switch. */
export const routerNativeSchema = z.discriminatedUnion('engine', [
  z.object({ engine: z.literal('owlto') }),
  z.object({ engine: z.literal('claude-code'), sessionId: z.string().nullable() }),
  /** Codex threads are tied to the instructions they started with, so the version is kept. */
  z.object({
    engine: z.literal('codex'),
    threadId: z.string().nullable(),
    promptVersion: z.number().int(),
    /** Set when the thread started with the user's own instructions from Settings. */
    custom: z.string().optional()
  }),
  /**
   * ACP agents get the Router instructions with the session's first prompt, so the
   * session is tied to them the same way a Codex thread is.
   */
  acpNativeSchema('cursor'),
  acpNativeSchema('antigravity')
])
/** A batch whose delivery is unknown after a crash; the user decides whether to resend it. */
export const unknownBatchSchema = z.object({
  id: z.string(),
  events: z.number().int().nonnegative(),
  createdAt: z.string()
})

export const createThreadSchema = z.object({
  /** Where workers run by default; null leaves the Router to name a project per dispatch. */
  projectId: z.string().min(1).max(200).nullable(),
  /**
   * A thread the user starts in the sidebar's Threads section. Without it, a thread with no
   * project is General, so the message goes to the message router.
   */
  manual: z.boolean().optional()
})
/** How long a channel's name and instructions may be. */
export const CHANNEL_NAME_LIMIT = 60
export const CHANNEL_INSTRUCTIONS_LIMIT = 8000
/**
 * A channel in single-thread mode: a conversation of its own whose threads all run with the
 * user's instructions for it. Stored on the channel's inbox record.
 */
export const channelSchema = z.object({
  name: z.string(),
  /** Null until the user and the Router agree on them in the channel's first thread. */
  instructions: z.string().nullable()
})
export const createChannelSchema = z.object({
  name: z.string().trim().min(1).max(CHANNEL_NAME_LIMIT),
  /** The first question the channel shows, in the window's language. */
  greeting: z.string().trim().min(1).max(500)
})
export const updateChannelSchema = z
  .object({
    /** The channel's inbox record. */
    routerId: z.string().uuid(),
    name: z.string().trim().min(1).max(CHANNEL_NAME_LIMIT).optional(),
    instructions: z.string().trim().max(CHANNEL_INSTRUCTIONS_LIMIT).optional()
  })
  .refine((input) => input.name !== undefined || input.instructions !== undefined, {
    message: 'Nothing to change.'
  })
export const threadItemsSchema = z.object({
  routerId: z.string().uuid(),
  /** Returns items changed after this version; 0 for the whole thread. */
  after: z.number().int().nonnegative().default(0)
})
/** Most workers one message to the Router can name with `@`. */
export const MENTIONED_WORKER_LIMIT = 20
/** Longest message the user can send in a thread, quotes included. */
export const ROUTER_MESSAGE_LIMIT = 32_000
export const sendRouterSchema = z
  .object({
    routerId: z.string().uuid(),
    commandId: z.string().uuid(),
    text: z.string().trim().max(ROUTER_MESSAGE_LIMIT),
    /** Delivers the message straight to this worker instead of the Router's model. */
    workerId: z.string().min(1).max(64).optional(),
    /**
     * `worker` when the user wrote the message in the worker's own panel or on the map, where
     * the worker's conversation shows it; the Router thread then keeps no copy. Without it the
     * message was written in the thread, which shows it.
     */
    origin: z.literal('worker').optional(),
    /**
     * The coding agents the user picked with `@` for any worker this message starts. The
     * Router must dispatch on one of them; main refuses any other agent in that batch.
     */
    agents: z
      .array(providerSchema)
      .max(providerSchema.options.length)
      .refine((list) => new Set(list).size === list.length, 'Duplicate agent')
      .default([]),
    /** Workers the user named with `@` in a message for the Router, which passes them their part. */
    mentions: z.array(z.string().min(1).max(64)).max(MENTIONED_WORKER_LIMIT).default([]),
    /** Every `@` chip in the text, in order, so the thread can show each one where it was typed. */
    chips: z.array(mentionChipSchema).max(MENTION_CHIP_LIMIT).default([]),
    /** Cards the message carries as reference material; main freezes their text when it sends. */
    cardIds: z.array(cardIdSchema).max(ATTACHED_CARD_LIMIT).default([]),
    /** Files staged with `stageAttachment`, for the Router's model or the addressed worker. */
    attachments: z.array(attachmentSchema).max(ATTACHMENT_LIMIT).default([])
  })
  .refine((input) => input.text || input.attachments.length, {
    message: 'Write a message or attach a file.',
    path: ['text']
  })
  .refine((input) => !(input.workerId && (input.agents.length || input.mentions.length)), {
    message: 'A message to a worker cannot pick agents or name other workers.',
    path: ['workerId']
  })
  .refine((input) => !input.origin || input.workerId, {
    message: 'Only a message to a worker can come from its panel.',
    path: ['origin']
  })
export const forwardSchema = z.object({
  commandId: z.string().uuid(),
  source: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('item'),
      routerId: z.string().uuid(),
      itemId: z.string().min(1).max(200),
      /** Text the user selected in the message, sent in place of the whole message. */
      quote: messageQuoteSchema.optional()
    }),
    z.object({
      kind: z.literal('worker'),
      routerId: z.string().uuid(),
      workerId: z.string().min(1).max(64)
    })
  ]),
  target: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('thread'), routerId: z.string().uuid() }),
    z.object({ kind: z.literal('new'), projectId: z.string().min(1).max(200).nullable() })
  ]),
  /** What the user wants done with it; the only part the Router takes as an instruction. */
  note: z.string().trim().max(8000).nullable().default(null)
})
export const resolveBatchSchema = z.object({
  routerId: z.string().uuid(),
  batchId: z.string().min(1).max(64),
  decision: z.enum(['retry', 'ignore'])
})
export const archiveThreadSchema = z.object({
  routerId: z.string().uuid(),
  archived: z.boolean()
})
export const THREAD_TITLE_LIMIT = 120
export const renameThreadSchema = z.object({
  routerId: z.string().uuid(),
  title: z.string().trim().min(1).max(THREAD_TITLE_LIMIT)
})
export const pinThreadSchema = z.object({
  routerId: z.string().uuid(),
  pinned: z.boolean()
})
export const workerActionSchema = z.object({
  routerId: z.string().uuid(),
  workerId: z.string().min(1).max(64)
})
/** Steers or drops one of a worker's pending messages. */
export const pendingMessageActionSchema = workerActionSchema.extend({
  messageId: z.string().min(1).max(64)
})
export const setRouterKeySchema = z.object({
  providerId: owltoProviderSchema,
  key: z.string().trim().min(1).max(4096)
})

export type RouterEngineId = z.infer<typeof routerEngineSchema>
export type OwltoProviderId = z.infer<typeof owltoProviderSchema>
export type OwltoThinking = z.infer<typeof owltoThinkingSchema>
export type OwltoModelSettings = z.infer<typeof owltoModelSchema>
export type RouterSettings = z.infer<typeof routerSettingsSchema>
export type WorkerReport = z.infer<typeof workerReportSchema>
export type WorkerStatus = z.infer<typeof workerStatusSchema>
export type WorktreeBase = z.infer<typeof worktreeBaseSchema>
export type WorkerWorkspace = z.infer<typeof workerWorkspaceSchema>
export type WorkerAction = z.infer<typeof workerActionSchema>
export type PendingWorkerMessage = z.infer<typeof pendingWorkerMessageSchema>
export type PendingMessageAction = z.infer<typeof pendingMessageActionSchema>
export type WorkerPullRequestLink = z.infer<typeof workerPullRequestLinkSchema>
export type RouterWorker = z.infer<typeof workerSchema>
export type RouterStatus = z.infer<typeof routerStatusSchema>
export type RouterNative = z.infer<typeof routerNativeSchema>
export type UnknownBatch = z.infer<typeof unknownBatchSchema>
export type ResolveBatch = z.infer<typeof resolveBatchSchema>
export type ArchiveThread = z.infer<typeof archiveThreadSchema>
export type RenameThread = z.infer<typeof renameThreadSchema>
export type PinThread = z.infer<typeof pinThreadSchema>
export type SendRouterMessage = z.infer<typeof sendRouterSchema>
export type CreateThread = z.infer<typeof createThreadSchema>
export type Channel = z.infer<typeof channelSchema>
export type CreateChannel = z.infer<typeof createChannelSchema>
export type UpdateChannel = z.infer<typeof updateChannelSchema>
export type ThreadItemsRequest = z.input<typeof threadItemsSchema>
export type ForwardMessage = z.input<typeof forwardSchema>
export type SetRouterKey = z.infer<typeof setRouterKeySchema>
export type RouterProviderInfo = {
  id: OwltoProviderId
  name: string
  /** Whether Owlto has a stored key for this provider. `custom` endpoints may run without one. */
  configured: boolean
  models: { id: string; name: string }[]
}
