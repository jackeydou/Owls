import { z } from 'zod'
import type { AgentLatestVersions } from './agent-updates.js'
import {
  type AgentProvider,
  agentConfigsSchema,
  agentTiersSchema,
  defaultAgentConfigs,
  effortSchema,
  permissionSchema,
  providerSchema
} from './agents.js'
import type { FeatureFlagKey, FeatureFlagValue } from './analytics.js'
import type { AppStoreAPI } from './app-store.js'
import { type AssistantIdentity, defaultDeviceSettings, deviceSettingsSchema } from './assistant.js'
import {
  type Attachment,
  type AttachmentPreview,
  attachmentSchema,
  type StageAttachment
} from './attachments.js'
import type {
  Automation,
  AutomationEnable,
  AutomationSave,
  AutomationScope
} from './automations.js'
import { type BrowserAPI, browserSettingsSchema, defaultBrowserSettings } from './browser-panel.js'
import {
  type Board,
  type BoardSave,
  type Card,
  type CardCapture,
  type CardLibrary,
  type CardRemoveResult,
  type CardRetag,
  type CardRetagResult,
  type CardSave,
  cardIdSchema,
  cardRefSchema,
  type NotesStorage,
  type NotesStorageSwitch
} from './cards.js'
import { deviceIconSchema } from './device-icons.js'
import { handoffItemSchema } from './devices.js'
import type { FeedbackDiagnostics, FeedbackInput, FeedbackResult } from './feedback.js'
import {
  type FilePreviewResult,
  type FileRefsCheck,
  type FileTarget,
  fileTargetSchema,
  type OpenFileIn
} from './file-preview.js'
import type { GitHubAccount, WorkerGitHubStatus } from './github.js'
import {
  DEFAULT_GOAL_CHECK_MINUTES,
  type Goal,
  type GoalAction,
  goalCheckMinutesSchema
} from './goals.js'
import {
  defaultMemorySettings,
  type MemoryCategoryAction,
  type MemoryExportFormat,
  type MemoryListRequest,
  type MemoryOverview,
  type MemoryRemove,
  type MemoryRun,
  type MemorySave,
  type MemoryView,
  memorySettingsSchema
} from './memory.js'
import { mentionChipSchema } from './mentions.js'
import type { MenuCommand } from './menu.js'
import { defaultMiniappSettings, type MiniappsAPI, miniappSettingsSchema } from './miniapps.js'
import { type OpenInApp, type OpenWorkerIn, openInAppIdSchema } from './open-in.js'
import type { OpenArtifactsAccount } from './openartifacts.js'
import { peerItemSchema } from './peers.js'
import { defaultProfile, type Profile, type ProfileUpdate, profileSchema } from './profile.js'
import {
  type CloneProject,
  type CreateProject,
  defaultProjectSettings,
  fixedProjectSchema,
  type ProjectGitRefs,
  projectSettingsSchema,
  type SaveProject
} from './projects.js'
import { relayServerSchema } from './relay-server.js'
import type { RemoteAPI } from './remote.js'
import {
  type ArchiveThread,
  type CreateChannel,
  type CreateThread,
  channelSchema,
  defaultRouterSettings,
  type ForwardMessage,
  type PendingMessageAction,
  type PinThread,
  type RenameThread,
  type ResolveBatch,
  type RouterProviderInfo,
  type RouterWorker,
  routerEngineSchema,
  routerNativeSchema,
  routerSettingsSchema,
  routerStatusSchema,
  type SendRouterMessage,
  type SetRouterKey,
  type ThreadItemsRequest,
  type UpdateChannel,
  unknownBatchSchema,
  type WorkerAction
} from './router.js'
import {
  defaultSimulatorSettings,
  type SimulatorAPI,
  simulatorSettingsSchema
} from './simulator.js'
import { defaultThreadTitleSettings, threadTitleSettingsSchema } from './thread-titles.js'
import {
  defaultToolkitSettings,
  type ToolkitImportMcpJson,
  type ToolkitItem,
  type ToolkitSaveMcp,
  type ToolkitSetAgents,
  type ToolkitTestMcp,
  type ToolkitTestResult,
  toolkitSettingsSchema
} from './toolkit.js'
import { type UpdateSnapshot, updateChannelSchema } from './updates.js'
import type { AgentUsage, UsageOverview } from './usage.js'
import type { UsageStats, UsageStatsRequest } from './usage-stats.js'
import type { WorkflowsAPI } from './workflows.js'
import type { WorkspaceListing } from './workspace.js'

export type { AgentProvider }
export { effortSchema, permissionSchema, providerSchema }
/** A device id: `dv_` and eight hex digits, made on the device's first start. */
export const deviceIdSchema = z.string().regex(/^dv_[0-9a-f]{8}$/)
export const failureSchema = z.object({
  code: z.enum([
    'not_installed',
    'not_connected',
    'busy',
    'invalid_request',
    'project_required',
    'model_unavailable',
    'effort_unavailable',
    'request_unavailable',
    'answer_required',
    'task_not_found',
    'unsupported_login',
    'protocol_error',
    'native_error',
    'unknown_result',
    'storage_error',
    'disconnected',
    'interrupted',
    'claude_not_installed',
    'claude_not_connected',
    'claude_disconnected',
    'cursor_not_installed',
    'cursor_not_connected',
    'cursor_disconnected',
    'antigravity_not_installed',
    'antigravity_not_connected',
    'antigravity_disconnected',
    /** An agent CLI's own update command failed; the message carries its last output. */
    'agent_update_failed',
    'router_model_unconfigured',
    'router_auth_failed',
    'router_unavailable',
    'secure_storage_unavailable',
    /** A Skills & MCP folder without a usable SKILL.md, or one too large to copy. */
    'toolkit_skill_invalid',
    /** Another skill or MCP server already has this name, or Owlto uses it. */
    'toolkit_name_taken',
    /** An MCP server's environment variable or header has no value yet. */
    'toolkit_secret_missing',
    /** Pasted MCP JSON with no server Owlto can read. */
    'toolkit_json_invalid',
    'github_unavailable',
    'worktree_failed',
    'project_url_invalid',
    'project_exists',
    'project_clone_failed',
    'project_clone_network',
    'project_clone_ssh_denied',
    'project_clone_sign_in',
    'project_clone_app_access',
    'project_clone_no_access',
    'project_git_missing',
    'avatar_unavailable',
    'thread_busy',
    /** Remote Router: the other device is not connected. */
    'remote_offline',
    'remote_timeout',
    /** Nothing answered at the address the user typed. */
    'remote_unreachable',
    /** A wrong or expired pairing code, or the other device is not pairing. */
    'remote_pairing_failed',
    /** A paired device answered with a different key, or forgot this one. */
    'remote_identity_changed',
    /** The other device runs a version of Owlto that speaks another remote protocol. */
    'remote_version',
    /** This action only works on the device itself. */
    'remote_unsupported',
    /** The relay needs this Mac to sign in, or its sign-in ended. */
    'remote_relay_login',
    /** The address is not an Owlto relay, or one this version cannot use. */
    'remote_relay_invalid',
    /** App Store Connect refused the key (401). */
    'asc_auth_failed',
    /** The key's role may not do this (403). */
    'asc_forbidden',
    'asc_rate_limited',
    /** Apple answered with another error; the message carries Apple's reason. */
    'asc_request_failed',
    /** App Store Connect could not be reached. */
    'asc_unavailable',
    /** The file is not an App Store Connect .p8 key. */
    'asc_invalid_key',
    /** The project's Apple account was not added on this Mac. */
    'asc_account_missing',
    /** The project has App Store Connect turned off or not set up. */
    'asc_not_enabled'
  ]),
  message: z.string()
})
export type Failure = z.infer<typeof failureSchema>
/** Where forwarded content came from. A record of its origin, not a live link to it. */
export const forwardOriginSchema = z.object({
  routerId: z.string(),
  /** The source thread's title when it was forwarded. */
  title: z.string().nullable(),
  workerId: z.string().nullable(),
  /** The forwarded worker's branch, which holds its commits. */
  branch: z.string().nullable()
})
export const itemSchema = z.object({
  id: z.string(),
  kind: z.enum([
    'user',
    'assistant',
    'reasoning',
    'command',
    'files',
    'plan',
    'tool',
    'notice',
    'worker',
    'forward',
    'peer',
    'handoff'
  ]),
  status: z.enum(['running', 'completed', 'failed', 'interrupted']),
  text: z.string(),
  detail: z.string(),
  turnId: z.string().nullable(),
  /** On a `worker` item, the worker dispatched; on a `user` item, the worker addressed. */
  workerId: z.string().optional(),
  /** On a `forward` item: where its frozen `text` came from. `detail` holds the user's note. */
  forward: forwardOriginSchema.optional(),
  /** On a `peer` item: the other Mac and what it sent or was sent (cross-device collaboration). */
  peer: peerItemSchema.optional(),
  /** On a `handoff` item: the Mac the Router suggests sending a message to. `text` holds why. */
  handoff: handoffItemSchema.optional(),
  /** On a `user` item: the cards the message carried, as they were named when sent. */
  cards: z.array(cardRefSchema).optional(),
  /** On a `user` item: the automation whose scheduled run it is. */
  automation: z.object({ id: z.string(), name: z.string() }).optional(),
  /** On a `user` item: the pull request whose GitHub activity it carries. */
  github: z.object({ url: z.string(), label: z.string() }).optional(),
  /** On a `user` item: the files the message carried. */
  attachments: z.array(attachmentSchema).optional(),
  /** On a `user` item for the Router: the coding agents the user picked for its workers. */
  agents: z.array(providerSchema).optional(),
  /** Written before a message could pick several agents; read as `agents: [agent]`. */
  agent: providerSchema.optional(),
  /** On a `user` item for the Router: the workers the user named with `@`. */
  mentions: z.array(z.string()).optional(),
  /** On a `user` item: the `@` chips in its text, in order; older items have none. */
  chips: z.array(mentionChipSchema).optional(),
  /**
   * On a worker session's `user` item: `user` when the user wrote it in the worker
   * panel. Without it, the Router sent the message.
   */
  author: z.literal('user').optional(),
  /** When the item first appeared, so the single-thread view can merge threads in time order. */
  at: z.string().optional(),
  /** On the message router's question: answers the user can pick instead of typing one. */
  choices: z.array(z.string()).optional(),
  /**
   * On a `user` item the message router delivered after a question: the same words already
   * show in the device's inbox, so the merged list leaves this copy out.
   */
  mirror: z.literal(true).optional()
})
export const questionSchema = z.object({
  id: z.string(),
  header: z.string(),
  question: z.string(),
  isSecret: z.boolean().default(false),
  options: z.array(z.object({ label: z.string(), description: z.string() })).nullable()
})
export const requestSchema = z.object({
  id: z.string(),
  kind: z.enum(['command', 'files', 'permissions', 'question']),
  title: z.string(),
  detail: z.string(),
  questions: z.array(questionSchema),
  status: z.enum(['pending', 'answering', 'resolved', 'unavailable']),
  turnId: z.string()
})
export const sessionSchema = z.object({
  id: z.string(),
  provider: providerSchema,
  threadId: z.string().nullable(),
  title: z.string(),
  cwd: z.string(),
  /** The registered project the session works for; null in the workspace folder. */
  projectPath: z.string().nullable().default(null),
  model: z.string().nullable(),
  effort: effortSchema.nullable(),
  permission: permissionSchema,
  status: z.enum(['idle', 'starting', 'running', 'waiting', 'interrupted', 'failed']),
  turnId: z.string().nullable(),
  error: failureSchema.nullable(),
  items: z.array(itemSchema),
  requests: z.array(requestSchema),
  diff: z.string(),
  tokens: z.number().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})
/**
 * A session without its conversation: everything lists, the map, and notices show. The
 * items and the diff are nearly all of a session's size, so they are read only when needed.
 */
export const sessionHeadSchema = sessionSchema.omit({ items: true, diff: true })
/** One conversation item in its thread. `rev` is null while it streams and is unsaved. */
export const threadItemSchema = z.object({
  item: itemSchema,
  position: z.number().int().nonnegative(),
  rev: z.number().int().nonnegative().nullable()
})
export const appLogoSchema = z.enum([
  'circle',
  'peek',
  'flip',
  'duo-white',
  'duo-night',
  'duo-cream',
  'lean-white',
  'lean-night',
  'lean-cream'
])
/** Also the artwork of the shipped bundle icon, which Finder keeps showing. */
export const defaultAppLogo = 'circle' satisfies z.infer<typeof appLogoSchema>
/** Width bounds, in CSS pixels, for each pane the user can drag wider or narrower. */
export const paneWidthBounds = {
  sidebar: { min: 200, max: 440, initial: 264 },
  /**
   * The right sidebar. It keeps one width for every tab (lists, files, browser, simulator,
   * an open worker), so switching tabs never makes it jump; only the user's drag changes it.
   */
  right: { min: 260, max: 1280, initial: 360 },
  panel: { min: 360, max: 960, initial: 480 },
  /** A channel's goals, beside its conversation while the right sidebar is closed. */
  goals: { min: 320, max: 800, initial: 440 }
} as const
export type ResizablePane = keyof typeof paneWidthBounds
/** A width the user dragged to, or null to follow the pane's current default. */
const paneWidthSchema = z.number().int().positive().nullable()
/** How the Notes page lays out its notes: tiles in a grid, or one row each. */
/** How the map reads the wheel: a trackpad scrolls to pan and pinches to zoom; a mouse wheel zooms. */
export const mapInputSchema = z.enum(['trackpad', 'mouse'])
export type MapInput = z.infer<typeof mapInputSchema>
export const notesViewSchema = z.enum(['cards', 'list'])
export type NotesView = z.infer<typeof notesViewSchema>
export const rightPanelSchema = z.enum([
  'projects',
  'scheduled',
  'cards',
  'files',
  'browser',
  'simulator',
  'appStore',
  'miniapps',
  'workflows'
])
export type RightPanel = z.infer<typeof rightPanelSchema>
/**
 * One of the right sidebar's open tabs, as saved for the next launch. Browser pages are left
 * out: main does not keep them across a restart.
 */
export const savedRightTabSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('list'), panel: rightPanelSchema }),
  z.object({
    kind: z.literal('worker'),
    workerId: z.string().min(1).max(128),
    /** The device that runs the worker: null is this Mac. */
    device: deviceIdSchema.nullable()
  }),
  z.object({ kind: z.literal('note'), cardId: cardIdSchema }),
  z.object({
    kind: z.literal('file'),
    target: fileTargetSchema,
    /** The device the file is read from: null is this Mac. */
    device: deviceIdSchema.nullable()
  })
])
export type SavedRightTab = z.infer<typeof savedRightTabSchema>
/** Past this many saved tabs, the oldest are not kept. */
export const SAVED_RIGHT_TAB_LIMIT = 40
/** The right sidebar's tabs, left to right, and which one shows. */
export const rightTabsSchema = z.object({
  tabs: z.array(savedRightTabSchema).max(SAVED_RIGHT_TAB_LIMIT),
  /** Index into `tabs`, or null when no saved tab was showing. */
  active: z.number().int().min(0).nullable()
})
export type RightTabs = z.infer<typeof rightTabsSchema>
export const layoutSettingsSchema = z.object({
  sidebarWidth: paneWidthSchema,
  /** The right sidebar, shared by all its tabs; replaced per-tab widths, so older rows reset. */
  rightWidth: paneWidthSchema.catch(null),
  panelWidth: paneWidthSchema,
  /** The channel goals split view; added later, so older rows use the default. */
  goalsWidth: paneWidthSchema.catch(null).default(null),
  /** Whether the right-hand sidebar is open; named for its first and once only content. */
  projectsOpen: z.boolean(),
  /** The right sidebar's open tabs; added later, so older rows open with none. */
  rightTabs: rightTabsSchema.catch({ tabs: [], active: null }).default({ tabs: [], active: null }),
  /** The Notes page's layout; added later, so older rows show cards. */
  notesView: notesViewSchema.catch('cards').default('cards'),
  /** The map's gesture mode; added later, so older rows use the trackpad. */
  mapInput: mapInputSchema.catch('trackpad').default('trackpad'),
  /**
   * The devices the merged thread list and the map show, by device id with this Mac's own:
   * null for all. Added later, so older rows show all.
   */
  threadDevices: z.array(deviceIdSchema).max(100).nullable().catch(null).default(null),
  /**
   * Single-thread mode's channel list, grouped by device: whether each device's group is
   * folded, by device id with this Mac's own. A device without an entry is open while online
   * and folded while offline. Added later, so older rows follow that default.
   */
  channelGroups: z.record(deviceIdSchema, z.boolean()).catch({}).default({})
})
export type LayoutSettings = z.infer<typeof layoutSettingsSchema>
/** Features the user turns on or off in Settings → Features. */
export const featureSettingsSchema = z.object({
  /** Shows the Memory page in Settings. Memory itself works either way. */
  memoryPage: z.boolean().catch(false),
  /** Notes: the Notes page and tab, saving to notes, and the agents' note tools and folder. */
  notes: z.boolean().catch(false),
  /** Mini apps: the Apps project, the app_* worker tools, and the Mini apps panel. */
  miniapps: z.boolean().catch(true),
  /**
   * Owlto Workflow: the agents' workflow tools, for every worker whatever its permission, and
   * the right sidebar's Owlto Workflow tab. Saved workflows and their runs stay either way.
   */
  workflows: z.boolean().catch(false),
  /** Channel goals: the goal panel, the channel agent's goal tools, and the regular check. Goals stay either way. */
  goals: z.boolean().catch(true),
  /**
   * Hides the sidebar's Threads section and its new-thread button, so the user writes only
   * to General and channels, where the message router places each message in a thread.
   */
  hideThreads: z.boolean().catch(false)
})
export type FeatureSettings = z.infer<typeof featureSettingsSchema>
export const defaultFeatureSettings: FeatureSettings = {
  memoryPage: false,
  notes: false,
  miniapps: true,
  workflows: false,
  goals: true,
  hideThreads: false
}
/** Features still being tried out; each is off until the user turns it on. */
export const experimentsSettingsSchema = z.object({
  /** A thread bar button that starts Dreaming on that thread right away. */
  manualDreaming: z.boolean().catch(false),
  /** Routers on paired Macs message each other and read each other's projects. */
  crossDevice: z.boolean().catch(false)
})
export type ExperimentsSettings = z.infer<typeof experimentsSettingsSchema>
export const defaultExperimentsSettings: ExperimentsSettings = {
  manualDreaming: false,
  crossDevice: false
}
export const defaultLayoutSettings: LayoutSettings = {
  sidebarWidth: null,
  rightWidth: null,
  panelWidth: null,
  goalsWidth: null,
  projectsOpen: false,
  rightTabs: { tabs: [], active: null },
  notesView: 'cards',
  mapInput: 'trackpad',
  threadDevices: null,
  channelGroups: {}
}
/** The hand-drawn skin keeps the original `doodle` preference across upgrades. */
export const skinSchema = z.enum(['standard', 'doodle'])
export type Skin = z.infer<typeof skinSchema>
/** The user guide's steps, in order. */
export const guideStepSchema = z.enum(['agents', 'projects', 'tiers', 'more'])
export const guideSchema = z
  .object({
    // The guide had a thread mode step before the two thread modes merged; it went on to projects.
    step: z.preprocess((step) => (step === 'mode' ? 'projects' : step), guideStepSchema),
    hidden: z.boolean(),
    reviewed: z.boolean()
  })
  .strict()
export const defaultGuide: z.infer<typeof guideSchema> = {
  step: 'agents',
  hidden: false,
  reviewed: false
}
export const onboardingStateSchema = z.enum(['pending', 'skipped', 'done'])
export type OnboardingState = z.infer<typeof onboardingStateSchema>
/** The key that sends a message: `enter`, or `mod-enter` (Command-Enter); the other one starts a new line. */
export const sendKeySchema = z.enum(['enter', 'mod-enter'])
export type SendKey = z.infer<typeof sendKeySchema>
/** Where notes live; see `settingsSchema.notesLocation`. */
export const notesLocationSchema = z.enum(['local', 'icloud'])
export type NotesLocation = z.infer<typeof notesLocationSchema>
export const settingsSchema = z.object({
  executablePath: z.string().nullable(),
  /** How new workers run on each coding agent; rows from before it start from the defaults. */
  agents: agentConfigsSchema.default(defaultAgentConfigs),
  theme: z.enum(['system', 'light', 'dark']),
  /** Added later, so older rows get `standard`. */
  skin: skinSchema.catch('standard').default('standard'),
  language: z.enum(['en', 'zh-CN']),
  /** Added later, so older rows send with Enter. */
  sendKey: sendKeySchema.catch('enter').default('enter'),
  /** Rows saved before the doodle owls name a logo that no longer exists; they get the default. */
  appLogo: appLogoSchema.catch(defaultAppLogo),
  sidebarCollapsed: z.boolean(),
  claudeExecutablePath: z.string().nullable(),
  /** Added with the Cursor agent, so older rows auto-detect it. */
  cursorExecutablePath: z.string().nullable().default(null),
  /** Added with the Antigravity agent, so older rows auto-detect it. */
  antigravityExecutablePath: z.string().nullable().default(null),
  router: routerSettingsSchema,
  /** Added after the first release of settings, so older rows get the defaults. */
  memory: memorySettingsSchema.default(defaultMemorySettings),
  /** Added with mini apps, so older rows get the defaults. */
  miniapps: miniappSettingsSchema.default(defaultMiniappSettings),
  /** Skills & MCP for coding agents' workers; added later, so older rows have none. Changed only through its own methods. */
  toolkit: toolkitSettingsSchema.catch(defaultToolkitSettings).default(defaultToolkitSettings),
  /** How new threads get their titles; added later, so older rows get the defaults. */
  titles: threadTitleSettingsSchema
    .catch(defaultThreadTitleSettings)
    .default(defaultThreadTitleSettings),
  /** Pane widths and the Projects sidebar; also added after the first release. */
  layout: layoutSettingsSchema.default(defaultLayoutSettings),
  /** Experimental features; added later, so older rows have them all off. */
  experiments: experimentsSettingsSchema.default(defaultExperimentsSettings),
  /** Feature switches; added later, so older rows get the defaults. */
  features: featureSettingsSchema.default(defaultFeatureSettings),
  /** Null means the default channel, stable, whichever build is installed. */
  updateChannel: updateChannelSchema.nullable().default(null),
  /**
   * Sends GitHub events on an agent's pull request (failing CI, requested changes,
   * new comments) to the worker that opened it; added later, so older rows have it on.
   */
  pullRequestFollowUps: z.boolean().catch(true).default(true),
  /**
   * Notifies the user and badges the dock icon when a worker waits for an approval
   * or an answer while Owlto is in the background; added later, so older rows have it on.
   */
  requestNotifications: z.boolean().catch(true).default(true),
  /** How often, in minutes, Owlto looks at active channel goals; added later, so older rows get hourly. */
  goalCheckMinutes: goalCheckMinutesSchema
    .catch(DEFAULT_GOAL_CHECK_MINUTES)
    .default(DEFAULT_GOAL_CHECK_MINUTES),
  /**
   * Sends anonymous usage data (installs, launches, feature use, no content) in release
   * builds that carry analytics; added later, so older rows have it on. Builds without
   * analytics ignore it.
   */
  usageData: z.boolean().catch(true).default(true),
  /**
   * Where workers run tasks that belong to no project. Null uses the default,
   * `~/Owlto/Workspace`; added later, so older rows get it.
   */
  workspacePath: z.string().nullable().default(null),
  /**
   * Workspace folders whose "make this repository a project" prompt the user
   * dismissed, by path; added later. Saved only through `dismissWorkspaceFolder`.
   */
  workspaceDismissed: z.array(z.string()).catch([]).default([]),
  /**
   * Where mini apps live, one folder each: the Apps project. Null uses the default,
   * `~/Owlto/Apps`; added later, so older rows get it. Saved only through `setAppsFolder`.
   */
  appsPath: z.string().nullable().catch(null).default(null),
  /**
   * The model tiers for the Workspace and every project that does not set its own. Empty
   * means one row per agent on its defaults; older rows start that way.
   */
  agentTiers: agentTiersSchema.catch([]).default([]),
  /**
   * Agents the user connected. Only these connect at startup: Owlto never connects
   * an agent the user did not pick. Saved only through connecting and disconnecting;
   * rows from before it are migrated in the main-process store.
   */
  connectedAgents: z.array(providerSchema).catch([]).default([]),
  /** The app "Open in" uses; null picks the first installed editor. Added later. */
  openInApp: openInAppIdSchema.nullable().catch(null).default(null),
  /** The user's name and avatar; added later, and saved only through `saveProfile`. */
  profile: profileSchema.catch(defaultProfile),
  /** Only new databases opt in. Missing on upgrades, even when onboarding is pending. */
  initialRouterPending: z.boolean().default(false),
  guide: guideSchema.catch(defaultGuide).default(defaultGuide),
  onboarding: onboardingStateSchema.catch('pending').default('pending'),
  /**
   * Lets paired devices drive this device's Router (Remote Router); added later, so
   * older rows have it off. Saved only through the remote settings.
   */
  remoteAccess: z.boolean().catch(false).default(false),
  /**
   * Lets paired devices reach this device through the Owlto relay when they are not on its
   * network; needs `remoteAccess`. Added later, so older rows have it off.
   */
  remoteRelay: z.boolean().catch(false).default(false),
  /**
   * A relay the user deployed themselves; null uses the Owlto relay. Added later, so older
   * rows use the Owlto relay. Saved only through the remote settings.
   */
  remoteRelayServer: relayServerSchema.nullable().catch(null).default(null),
  /**
   * Keeps this Mac from sleeping while remote access is on and it runs on power, so paired
   * devices can still reach it. Added later, so older rows have it off.
   */
  remoteKeepAwake: z.boolean().catch(false).default(false),
  /** Settings → Developer Tools → Browser: site rules and form asks. Added later, so older rows get the defaults. */
  browser: browserSettingsSchema.catch(defaultBrowserSettings).default(defaultBrowserSettings),
  /**
   * Where notes live: `local` is the notes folder on this Mac, `icloud` the Notes folder in
   * Owlto's iCloud Drive container. Added later, so older rows stay local. Saved only through
   * the notes storage switch, which moves the files.
   */
  notesLocation: notesLocationSchema.catch('local').default('local'),
  /** Where Owlto's browser saves downloads; null uses the data root. Saved only through its picker. */
  browserDownloadsPath: z.string().nullable().catch(null).default(null),
  /** The iOS Simulator panel: whether workers get its tools, and the devices they may use. */
  simulator: simulatorSettingsSchema
    .catch(defaultSimulatorSettings)
    .default(defaultSimulatorSettings),
  /**
   * The icon the user picked for each device, this Mac included, by device id; a device
   * without one gets `defaultDeviceIcon`. Added later, so older rows have none.
   */
  deviceIcons: z.record(deviceIdSchema, deviceIconSchema).catch({}).default({}),
  /**
   * This device: the name other devices and the Router know it by, and its avatar color.
   * Added later, so older rows keep the host name and default color.
   */
  device: deviceSettingsSchema.catch(defaultDeviceSettings).default(defaultDeviceSettings)
})
export const defaultAppSettings: z.infer<typeof settingsSchema> = {
  executablePath: null,
  agents: defaultAgentConfigs,
  theme: 'system',
  skin: 'standard',
  language: 'en',
  sendKey: 'enter',
  appLogo: defaultAppLogo,
  sidebarCollapsed: false,
  claudeExecutablePath: null,
  cursorExecutablePath: null,
  antigravityExecutablePath: null,
  router: defaultRouterSettings,
  memory: defaultMemorySettings,
  miniapps: defaultMiniappSettings,
  toolkit: defaultToolkitSettings,
  titles: defaultThreadTitleSettings,
  layout: defaultLayoutSettings,
  experiments: defaultExperimentsSettings,
  features: defaultFeatureSettings,
  updateChannel: null,
  pullRequestFollowUps: true,
  requestNotifications: true,
  goalCheckMinutes: DEFAULT_GOAL_CHECK_MINUTES,
  usageData: true,
  workspacePath: null,
  appsPath: null,
  workspaceDismissed: [],
  agentTiers: [],
  connectedAgents: [],
  openInApp: null,
  profile: defaultProfile,
  initialRouterPending: false,
  guide: defaultGuide,
  onboarding: 'pending',
  remoteAccess: false,
  remoteRelay: false,
  remoteRelayServer: null,
  remoteKeepAwake: false,
  browser: defaultBrowserSettings,
  browserDownloadsPath: null,
  notesLocation: 'local',
  simulator: defaultSimulatorSettings,
  deviceIcons: {},
  device: defaultDeviceSettings
}
/**
 * The thread mode a settings row was saved with, from before the two modes were merged:
 * true for single-thread mode, false for the thread list, null once the row is migrated.
 */
export function legacyThreadMode(value: unknown): boolean | null {
  if (!value || typeof value !== 'object') return null
  const features = (value as { features?: unknown }).features
  if (!features || typeof features !== 'object') return false
  if ('hideThreads' in features) return null
  return (features as { singleThread?: unknown }).singleThread === true
}
/** Single-thread mode becomes hidden Threads, so those Macs look the way they did. */
export function migrateThreadMode(value: unknown): unknown {
  const single = legacyThreadMode(value)
  if (single === null) return value
  const row = value as { features?: Record<string, unknown> }
  return { ...row, features: { ...defaultFeatureSettings, ...row.features, hideThreads: single } }
}
/**
 * Rows from before `connectedAgents` remembered the opposite, the agents the user
 * disconnected, and connected every other one at startup. Those users keep the agents
 * they had: every agent they had not disconnected. New installs start with none.
 */
export function migrateConnectedAgents(value: unknown): unknown {
  if (!value || typeof value !== 'object' || 'connectedAgents' in value) return value
  const { disconnectedAgents, ...rest } = value as Record<string, unknown>
  const disconnected = Array.isArray(disconnectedAgents) ? disconnectedAgents : []
  // Only the agents that existed before `connectedAgents`; newer agents start disconnected.
  const legacy: AgentProvider[] = ['claude-code', 'codex', 'cursor']
  const connectedAgents = legacy.filter((p) => !disconnected.includes(p)).sort()
  return { ...rest, connectedAgents }
}
export const projectSchema = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  /** Added after projects were first stored, so older rows get the defaults. */
  settings: projectSettingsSchema.default(defaultProjectSettings),
  /** Set on a project Owlto keeps itself; added later, so older rows are ordinary projects. */
  fixed: fixedProjectSchema.nullable().catch(null).default(null)
})
export const settingsUpdateSchema = settingsSchema
  .omit({
    initialRouterPending: true,
    guide: true,
    onboarding: true,
    executablePath: true,
    claudeExecutablePath: true,
    cursorExecutablePath: true,
    antigravityExecutablePath: true,
    workspacePath: true,
    workspaceDismissed: true,
    appsPath: true,
    connectedAgents: true,
    profile: true,
    remoteAccess: true,
    remoteRelay: true,
    remoteRelayServer: true,
    remoteKeepAwake: true,
    browserDownloadsPath: true,
    notesLocation: true,
    toolkit: true
  })
  .partial({ router: true })
  .strict()
  // Guide navigation never writes a stale copy of model tiers or other preferences.
  .or(z.object({ guide: guideSchema, onboarding: onboardingStateSchema }).strict())
export const modelSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  isDefault: z.boolean(),
  efforts: z.array(effortSchema),
  defaultEffort: effortSchema.nullable(),
  autoMode: z.boolean()
})
/**
 * One thread: a conversation with its own Router, and its run state. Threads are
 * global. `projectId` is only where workers run when a dispatch names no project.
 * Its items are stored and sent separately (`threadItemSchema`).
 */
export const routerSchema = z.object({
  id: z.string(),
  /** The device that runs this thread's Router; set at creation and never changed. */
  deviceId: deviceIdSchema,
  /** From the first message; null until there is one. */
  title: z.string().nullable(),
  projectId: z.string().nullable(),
  /** The engine's working directory. Fixed for life: native sessions resume from it. */
  cwd: z.string(),
  /** The agent this thread's Router runs on, picked when it was created and never changed. */
  engine: routerEngineSchema.default('claude-code'),
  /** That agent's model; null runs the agent's default. Fixed with the engine. */
  model: z.string().nullable().default(null),
  status: routerStatusSchema,
  /** Change version of this record; see `saveThread` in the Router store. */
  rev: z.number().int().nonnegative(),
  itemCount: z.number().int().nonnegative(),
  /** The end of the latest Router reply, for views that do not load the items. */
  preview: z.string().nullable(),
  /** The project list this Router last read, so a batch repeats it only after a change. */
  projectsShown: z.string().nullable(),
  error: failureSchema.nullable(),
  tokens: z.number().nullable(),
  native: routerNativeSchema.nullable(),
  unknownBatches: z.array(unknownBatchSchema),
  /** When the user archived it, or null. Archived threads leave the sidebar but keep their items. */
  archivedAt: z.string().nullable().default(null),
  /** When the user pinned it, or null. Pinned threads sit in their own sidebar section. */
  pinnedAt: z.string().nullable().default(null),
  /**
   * The device's single-thread inbox: messages sent here go to the message router, which
   * places each in a thread. It holds only the router's questions; no Router runs in it.
   */
  inbox: z.boolean().default(false),
  /**
   * Started by the user from the sidebar's Threads section, so it is listed there and the
   * message router never places messages in it. False for threads of General and channels.
   */
  manual: z.boolean().default(false),
  /**
   * On an inbox: the channel it is, with the user's name and instructions for it. Null on the
   * device's own inbox, which is the main conversation.
   */
  channel: channelSchema.nullable().default(null),
  /** On a thread: the channel inbox whose message router started it; null outside channels. */
  channelId: z.string().nullable().default(null),
  /** The channel instructions this Router last read, so a batch repeats them only after a change. */
  channelShown: z.string().nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string()
})
export type Router = z.infer<typeof routerSchema>
export type SessionItem = z.infer<typeof itemSchema>
export type ThreadItem = z.infer<typeof threadItemSchema>
export type ForwardOrigin = z.infer<typeof forwardOriginSchema>
export type AgentRequest = z.infer<typeof requestSchema>
export type Session = z.infer<typeof sessionSchema>
/** A session without its conversation; `requests` holds only the ones still open. */
export type SessionHead = z.infer<typeof sessionHeadSchema>
/** A listed session: whole while it is active, its head otherwise. */
export type SessionEntry = Session | SessionHead
export const isFullSession = (session: SessionEntry): session is Session => 'items' in session
/** A turn is under way, so the session still changes. */
export const isActiveSession = (session: Pick<Session, 'status'>): boolean =>
  ['starting', 'running', 'waiting'].includes(session.status)
export const isOpenRequest = (request: Pick<AgentRequest, 'status'>): boolean =>
  request.status === 'pending' || request.status === 'answering'
/** Drops a session's conversation and its settled requests. */
export function sessionHead(session: SessionEntry): SessionHead {
  const { items: _items, diff: _diff, ...head } = session as Session
  return { ...head, requests: head.requests.filter(isOpenRequest) }
}
export type AppSettings = z.infer<typeof settingsSchema>
export type AppLogo = z.infer<typeof appLogoSchema>
export type Project = z.infer<typeof projectSchema>
export type AgentModel = z.infer<typeof modelSchema>
export type Effort = z.infer<typeof effortSchema>
export type CodexAccount =
  | { kind: 'chatgpt'; email: string | null; plan: string | null }
  | { kind: 'api-key' }
  | { kind: 'external' }
  | { kind: 'signed-out' }
export type CodexConnection = {
  status: 'disconnected' | 'connecting' | 'ready' | 'error'
  executablePath: string | null
  version: string | null
  account: CodexAccount
  models: AgentModel[]
  error: Failure | null
}
export type ClaudeAccount =
  | { kind: 'claude'; email: string | null; plan: string | null }
  | { kind: 'api-key' }
  | { kind: 'external' }
  | { kind: 'unknown' }
export type ClaudeConnection = {
  status: CodexConnection['status']
  executablePath: string | null
  version: string | null
  account: ClaudeAccount
  models: AgentModel[]
  error: Failure | null
}
/** The account an agent driven over ACP (Cursor, Antigravity) reports through its CLI. */
export type AcpAccount =
  | { kind: 'signed-in'; email: string | null }
  | { kind: 'signed-out' }
  | { kind: 'unknown' }
/** A worker-only agent Owlto drives over the Agent Client Protocol. */
export type AcpAgentConnection = {
  status: CodexConnection['status']
  executablePath: string | null
  version: string | null
  account: AcpAccount
  models: AgentModel[]
  error: Failure | null
}
/** Any worker provider's connection; each provider keeps its own account shape. */
export type AgentConnection = CodexConnection | ClaudeConnection | AcpAgentConnection
export type AppSnapshot = {
  openGuide?: boolean
  /** Active sessions whole, the others as heads; `session` reads one whole. */
  sessions: SessionEntry[]
  projects: Project[]
  settings: AppSettings
  connection: CodexConnection
  claude: ClaudeConnection
  cursor: AcpAgentConnection
  antigravity: AcpAgentConnection
  routers: Router[]
  workers: RouterWorker[]
  github: GitHubAccount
  /** The user's OpenArtifacts connection on this device. Missing from an older host. */
  openArtifacts?: OpenArtifactsAccount
  /** This device's assistant, as other devices show it. Missing from an older host. */
  assistant?: AssistantIdentity
}
export type AppEvent =
  | { type: 'initial-router'; engine: AgentProvider }
  | { type: 'connection'; connection: CodexConnection }
  | { type: 'claude-connection'; connection: ClaudeConnection }
  | { type: 'cursor-connection'; connection: AcpAgentConnection }
  | { type: 'antigravity-connection'; connection: AcpAgentConnection }
  | { type: 'session'; session: Session }
  | { type: 'removed'; sessionId: string }
  | { type: 'router'; router: Router }
  /** A thread the user deleted, with the workers that went with it. */
  | { type: 'thread-removed'; routerId: string; workerIds: string[] }
  /** Items that changed, in position order. Streaming items carry `rev: null`. */
  | { type: 'thread-items'; routerId: string; items: ThreadItem[] }
  | { type: 'worker'; worker: RouterWorker }
  | { type: 'github-account'; account: GitHubAccount }
  | { type: 'openartifacts-account'; account: OpenArtifactsAccount }
  | { type: 'worker-github'; workerId: string; status: WorkerGitHubStatus }
  /** The profile changed outside the settings page, e.g. to the GitHub avatar. */
  | { type: 'profile'; profile: Profile }
  /**
   * The device hid or showed its Threads section. Other devices list its threads the way it
   * does; its own window reads the setting instead. Hosts since the two thread modes merged
   * always send `singleThread: true`; an older host sends only its mode.
   */
  | { type: 'conversation-mode'; singleThread: boolean; hideThreads?: boolean }
  /** The device's assistant got a new name or avatar, or the device a new name. */
  | { type: 'assistant'; assistant: AssistantIdentity }
  /**
   * A channel's goals changed. Sent to paired devices, which read them again with `goals`;
   * this device's own window hears `owlto:goals-changed` instead.
   */
  | { type: 'goals'; channelId: string }
/** A worker a notification points at; `routerId` is null for a session that is not a worker. */
export type OpenWorkerTarget = {
  sessionId: string
  workerId: string | null
  routerId: string | null
}
/** A folder Settings shows that the user may open in the file manager. */
export const folderTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('workspace') }),
  z.object({ kind: z.literal('apps') }),
  /** The single-thread message router's notes: MEMORY.md, daily summaries, its log. */
  z.object({ kind: z.literal('inboxRouter') }),
  z.object({ kind: z.literal('project'), projectId: z.string().min(1).max(200) })
])
export type FolderTarget = z.infer<typeof folderTargetSchema>

export type Reply<T> = { ok: true; value: T } | { ok: false; error: Failure }
export const respondSchema = z.object({
  sessionId: z.string().uuid(),
  requestId: z.string().uuid(),
  decision: z.enum(['accept', 'decline', 'cancel']),
  answers: z.record(z.string(), z.array(z.string())).optional()
})
export type CreateSession = {
  provider: AgentProvider
  cwd: string
  model: string | null
  effort: Effort | null
  permission: z.infer<typeof permissionSchema>
}
/** What a turn says. `text` may be empty when the message carries files. */
export type TurnInput = { text: string; attachments?: Attachment[]; author?: 'user' }
export type SendMessage = { sessionId: string; commandId: string } & TurnInput
export type RespondRequest = z.infer<typeof respondSchema>
/** Where each agent's CLI was found on this Mac, or null when it was not found. */
export type AgentDetection = Record<AgentProvider, { path: string | null }>
export interface OwltoAPI {
  snapshot(): Promise<Reply<AppSnapshot>>
  /** One session with its conversation; null once it is removed. */
  session(sessionId: string): Promise<Reply<Session | null>>
  connect(): Promise<Reply<CodexConnection>>
  selectExecutable(): Promise<Reply<CodexConnection | null>>
  connectClaude(): Promise<Reply<ClaudeConnection>>
  selectClaudeExecutable(): Promise<Reply<ClaudeConnection | null>>
  connectCursor(): Promise<Reply<AcpAgentConnection>>
  selectCursorExecutable(): Promise<Reply<AcpAgentConnection | null>>
  connectAntigravity(): Promise<Reply<AcpAgentConnection>>
  selectAntigravityExecutable(): Promise<Reply<AcpAgentConnection | null>>
  /** Disconnects one agent; it stays disconnected, across restarts, until connected again. */
  disconnectAgent(provider: AgentProvider): Promise<Reply<AgentConnection>>
  /** Looks for each agent's CLI on this Mac without starting or connecting it. */
  detectAgents(): Promise<Reply<AgentDetection>>
  signIn(): Promise<Reply<void>>
  cancelSignIn(): Promise<Reply<void>>
  saveSettings(settings: z.infer<typeof settingsUpdateSchema>): Promise<Reply<AppSettings>>
  /** Saves the user's name or avatar choice. */
  saveProfile(update: ProfileUpdate): Promise<Reply<AppSettings>>
  /** Replaces the avatar with the connected GitHub account's avatar. */
  applyGitHubAvatar(): Promise<Reply<AppSettings>>
  pickProject(): Promise<Reply<Project | null>>
  /** The user's home folder, so paths can be shown as `~/…`. */
  homeFolder(): Promise<Reply<string>>
  /** Opens a folder Settings shows in the file manager. */
  revealFolder(target: FolderTarget): Promise<Reply<void>>
  /** The folder new projects go into unless the user picks another. */
  projectsFolder(): Promise<Reply<string>>
  /** Opens the system folder picker for where a new project goes; null when canceled. */
  chooseProjectsFolder(): Promise<Reply<string | null>>
  /** Where workers run tasks that belong to no project. */
  workspaceFolder(): Promise<Reply<string>>
  /** The single-thread message router's folder; null when this host has no Router. */
  inboxRouterFolder(): Promise<Reply<string | null>>
  /** Opens the folder picker and saves the workspace folder; null when canceled. */
  selectWorkspaceFolder(): Promise<Reply<AppSettings | null>>
  /** Goes back to the default workspace folder. */
  resetWorkspaceFolder(): Promise<Reply<AppSettings>>
  /** Where mini apps live, one folder each: the Apps project's folder. */
  appsFolder(): Promise<Reply<string>>
  /** Opens the folder picker and moves the Apps project there; null when canceled. */
  selectAppsFolder(): Promise<Reply<AppSettings | null>>
  /** Moves the Apps project back to the default folder. */
  resetAppsFolder(): Promise<Reply<AppSettings>>
  /** The workspace's real path and top-level folders. */
  workspaceListing(): Promise<Reply<WorkspaceListing>>
  /** Registers a top-level workspace folder as its own project. */
  promoteWorkspaceFolder(path: string): Promise<Reply<Project>>
  /** Stops offering to make a workspace repository a project. */
  dismissWorkspaceFolder(path: string): Promise<Reply<AppSettings>>
  /** Forgets a project inside the workspace, so its work counts under the workspace again. */
  mergeIntoWorkspace(projectId: string): Promise<Reply<void>>
  cloneProject(input: CloneProject): Promise<Reply<Project>>
  createProject(input: CreateProject): Promise<Reply<Project>>
  /** Saves a project's name and settings; resolves to the saved project. */
  saveProject(input: SaveProject): Promise<Reply<Project>>
  /** The project repository's branches and remotes; null when it is not a git repository. */
  projectGitRefs(projectId: string): Promise<Reply<ProjectGitRefs | null>>
  respond(input: RespondRequest): Promise<Reply<void>>
  createThread(input: CreateThread): Promise<Reply<Router>>
  threadItems(input: ThreadItemsRequest): Promise<Reply<ThreadItem[]>>
  sendRouter(input: SendRouterMessage): Promise<Reply<void>>
  /** Keeps a copy of a pasted or picked file, ready to send with a worker message. */
  stageAttachment(input: StageAttachment): Promise<Reply<Attachment>>
  /** An image as a data URL, or a text file's first lines, for a thumbnail; null otherwise. */
  attachmentPreview(attachment: Attachment): Promise<Reply<AttachmentPreview>>
  /** Opens a sent attachment in the system's default app. */
  openAttachment(attachment: Attachment): Promise<Reply<void>>
  /** Resolves to the thread that received the content. */
  forward(input: ForwardMessage): Promise<Reply<Router>>
  interruptRouter(routerId: string): Promise<Reply<void>>
  archiveThread(input: ArchiveThread): Promise<Reply<void>>
  /** Sets the thread's title as the user typed it. */
  renameThread(input: RenameThread): Promise<Reply<void>>
  pinThread(input: PinThread): Promise<Reply<void>>
  /** Starts a single-thread channel; its Router asks the user what it is for. */
  createChannel(input: CreateChannel): Promise<Reply<Router>>
  /** Renames a channel or replaces its instructions as the user wrote them. */
  updateChannel(input: UpdateChannel): Promise<Reply<Router>>
  /** Asks the user to confirm, then deletes the thread; resolves true once it is gone. */
  deleteThread(routerId: string): Promise<Reply<boolean>>
  /** Asks the user before another Mac's channel is deleted; resolves true to go ahead. */
  confirmDeleteChannel(name: string): Promise<Reply<boolean>>
  resolveBatch(input: ResolveBatch): Promise<Reply<void>>
  discardWorktree(input: WorkerAction): Promise<Reply<void>>
  stopWorker(input: WorkerAction): Promise<Reply<void>>
  /** Marks a failed or blocked worker as handled, so it no longer waits on the user. */
  resolveWorker(input: WorkerAction): Promise<Reply<void>>
  /** Sends a message the user lined up while the worker was busy, without waiting for the turn to end. */
  steerPendingMessage(input: PendingMessageAction): Promise<Reply<void>>
  dropPendingMessage(input: PendingMessageAction): Promise<Reply<void>>
  removeWorker(input: WorkerAction): Promise<Reply<void>>
  /** Editors, the file manager, and terminals installed on this Mac, in menu order. */
  openInApps(): Promise<Reply<OpenInApp[]>>
  /** Opens a worker's folder (its worktree, project, or workspace) in an installed app. */
  openWorkerIn(input: OpenWorkerIn): Promise<Reply<void>>
  /** Reads a file a message points at for the right sidebar's file viewer. */
  previewFile(input: FileTarget): Promise<Reply<FilePreviewResult>>
  /** Which references in a message the file viewer would open, so only those show as links. */
  checkFileRefs(input: FileRefsCheck): Promise<Reply<boolean[]>>
  /** Opens a previewed file in an installed app; Finder reveals it in its folder. */
  openFileIn(input: OpenFileIn): Promise<Reply<void>>
  routerProviders(): Promise<Reply<RouterProviderInfo[]>>
  setRouterKey(input: SetRouterKey): Promise<Reply<void>>
  removeRouterKey(providerId: string): Promise<Reply<void>>
  gitHubSignIn(): Promise<Reply<GitHubAccount>>
  gitHubConnectCli(): Promise<Reply<GitHubAccount>>
  gitHubConnectToken(token: string): Promise<Reply<GitHubAccount>>
  gitHubCancelSignIn(): Promise<Reply<void>>
  gitHubSignOut(): Promise<Reply<void>>
  /** Starts the device sign-in on the user's OpenArtifacts server. */
  openArtifactsSignIn(server: string): Promise<Reply<OpenArtifactsAccount>>
  /** Connects with a publisher key, for a server without browser sign-in. */
  openArtifactsConnectKey(input: {
    server: string
    key: string
  }): Promise<Reply<OpenArtifactsAccount>>
  openArtifactsCancelSignIn(): Promise<Reply<void>>
  openArtifactsSignOut(): Promise<Reply<void>>
  watchWorkerGitHub(input: WorkerAction): Promise<Reply<void>>
  unwatchWorkerGitHub(input: WorkerAction): Promise<Reply<void>>
  /** The app and system facts feedback can attach, for the dialog's preview. */
  feedbackDiagnostics(): Promise<Reply<FeedbackDiagnostics>>
  /** Files feedback as a GitHub issue, as the user or through their browser. */
  sendFeedback(input: FeedbackInput): Promise<Reply<FeedbackResult>>
  /** The newest release of each agent CLI; kept for hours, `refresh` reads the sources again. */
  agentLatestVersions(refresh: boolean): Promise<Reply<AgentLatestVersions>>
  /** Runs a connected agent CLI's own update command, then reconnects it to read the new version. */
  updateAgent(provider: AgentProvider): Promise<Reply<void>>
  /** Only requested from the open Usage panel. */
  antigravityUsage(): Promise<Reply<AgentUsage>>
  /** Background plan usage; `refresh` skips the answer kept from the last minute. */
  agentUsage(refresh: boolean): Promise<Reply<UsageOverview>>
  /** Token usage recorded on this device over a range, for one agent or all, summed for the usage page. */
  usageStats(request: UsageStatsRequest): Promise<Reply<UsageStats>>
  /** This device's id (`dv_…`), shown in Settings → General → Updates for support. */
  deviceId(): Promise<Reply<string>>
  /** A PostHog feature flag for A/B tests; null in builds without analytics or with usage data off. */
  featureFlag(key: FeatureFlagKey): Promise<Reply<FeatureFlagValue>>
  onEvent(listener: (event: AppEvent) => void): () => void
  /** Commands chosen in the native application menu (macOS). */
  onMenuCommand(listener: (command: MenuCommand) => void): () => void
  /** The user clicked a worker's request notification; open that worker. */
  onOpenWorker(listener: (target: OpenWorkerTarget) => void): () => void
  memory: MemoryAPI
  cards: CardsAPI
  automations: AutomationsAPI
  goals: GoalsAPI
  updates: UpdatesAPI
  remote: RemoteAPI
  browser: BrowserAPI
  simulator: SimulatorAPI
  appStore: AppStoreAPI
  miniapps: MiniappsAPI
  toolkit: ToolkitAPI
  workflows: WorkflowsAPI
}
/** `window.owlto.toolkit`: Skills & MCP for coding agents' workers. Each method returns the saved settings. */
export interface ToolkitAPI {
  /** Asks for a folder with a SKILL.md and copies it into Owlto; null when the user cancels. */
  addSkill(): Promise<Reply<AppSettings | null>>
  /** Shows Owlto's copy of a skill in the file manager. */
  revealSkill(id: string): Promise<Reply<void>>
  saveMcp(input: ToolkitSaveMcp): Promise<Reply<AppSettings>>
  importMcpJson(input: ToolkitImportMcpJson): Promise<Reply<AppSettings>>
  testMcp(input: ToolkitTestMcp): Promise<Reply<ToolkitTestResult>>
  setAgents(input: ToolkitSetAgents): Promise<Reply<AppSettings>>
  remove(input: ToolkitItem): Promise<Reply<AppSettings>>
}
/** `window.owlto.automations`: tasks that wake the Router or a worker on a schedule. */
export interface AutomationsAPI {
  /** Every automation, or with a scope only the ones of one channel or the main conversation. */
  list(scope?: AutomationScope): Promise<Reply<Automation[]>>
  /** Creates an automation (no `id`) or edits one. */
  save(input: AutomationSave): Promise<Reply<Automation>>
  setEnabled(input: AutomationEnable): Promise<Reply<Automation>>
  remove(id: string): Promise<Reply<void>>
  /** Runs it now, off its schedule; resolves once the run reached its thread. */
  runNow(id: string): Promise<Reply<Automation>>
  onChanged(listener: () => void): () => void
}
/** `window.owlto.goals`: a channel's goals and their tasks, which its agent follows up. */
export interface GoalsAPI {
  /** One channel's goals, needs-you first. */
  list(channelId: string): Promise<Reply<Goal[]>>
  /** What the user does in the goal panel; null once the goal is deleted. */
  act(action: GoalAction): Promise<Reply<Goal | null>>
  /** A channel's goals changed; the listener gets its id. */
  onChanged(listener: (channelId: string) => void): () => void
}
/** `window.owlto.cards`: the user's notes, one Markdown file each, and boards. */
export interface CardsAPI {
  library(): Promise<Reply<CardLibrary>>
  save(input: CardSave): Promise<Reply<Card>>
  /** Saves a thread message or worker result as a new card. */
  capture(input: CardCapture): Promise<Reply<Card>>
  /**
   * Moves the notes' files to the Trash, one at a time, and says which went: see
   * `CardRemoveResult`. Every note is checked first, so a refusal moves nothing.
   */
  remove(cardIds: string[]): Promise<Reply<CardRemoveResult>>
  /** Renames a tag on every note (merging into an existing tag of that name), or removes it. */
  retag(input: CardRetag): Promise<Reply<CardRetagResult>>
  saveBoard(input: BoardSave): Promise<Reply<Board>>
  removeBoard(boardId: string): Promise<Reply<void>>
  /** Shows a note's Markdown file in Finder. */
  reveal(cardId: string): Promise<Reply<void>>
  /** Where notes live, and whether iCloud can hold them. */
  storage(): Promise<Reply<NotesStorage>>
  /** Moves notes into iCloud, or copies them back to this Mac; saves `notesLocation`. */
  /** Opens the notes folder in the file manager. */
  revealStorage(): Promise<Reply<void>>
  setStorage(location: NotesLocation): Promise<Reply<NotesStorageSwitch>>
  onChanged(listener: () => void): () => void
}
/** `window.owlto.updates`. The channel is a setting, saved through `saveSettings`. */
export interface UpdatesAPI {
  snapshot(): Promise<Reply<UpdateSnapshot>>
  /** Resolves once the feed has been read; a newer release then keeps downloading. */
  check(): Promise<Reply<UpdateSnapshot>>
  /** Quits and installs a downloaded update, after asking about running tasks. */
  install(): Promise<Reply<void>>
  onChanged(listener: (snapshot: UpdateSnapshot) => void): () => void
}
/** `window.owlto.memory` (RFC_OWLTO_MEMORY 9). */
export interface MemoryAPI {
  list(input: MemoryListRequest): Promise<Reply<MemoryView[]>>
  overview(): Promise<Reply<MemoryOverview>>
  save(input: MemorySave): Promise<Reply<MemoryView>>
  remove(input: MemoryRemove): Promise<Reply<void>>
  category(input: MemoryCategoryAction): Promise<Reply<void>>
  /** Starts Dreaming over every thread with new content; resolves once it is queued. */
  runNow(): Promise<Reply<void>>
  /**
   * Dreams over one thread now and resolves when that run ends: the run, or null when the
   * thread has nothing Dreaming has not read. Needs the manual Dreaming experiment.
   */
  dreamThread(threadId: string): Promise<Reply<MemoryRun | null>>
  runs(): Promise<Reply<MemoryRun[]>>
  /** Opens a save dialog; resolves to false when the user canceled it. */
  export(format: MemoryExportFormat): Promise<Reply<boolean>>
  onChanged(listener: () => void): () => void
}
