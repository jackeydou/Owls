import { existsSync, mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import type { z } from 'zod'
import type { AgentLatestVersions } from '../../shared/agent-updates.js'
import type {
  AcpAgentConnection,
  AgentConnection,
  AgentDetection,
  AgentProvider,
  AppSettings,
  AppSnapshot,
  ClaudeConnection,
  CodexConnection,
  FolderTarget,
  Project,
  RespondRequest,
  Router,
  SendMessage,
  Session,
  ThreadItem,
  TurnInput
} from '../../shared/app.js'
import type { AssistantIdentity } from '../../shared/assistant.js'
import type { Attachment, AttachmentPreview, StageAttachment } from '../../shared/attachments.js'
import type {
  Automation,
  AutomationEnable,
  AutomationSave,
  AutomationScope
} from '../../shared/automations.js'
import type {
  Board,
  boardSaveSchema,
  Card,
  CardLibrary,
  CardRemoveResult,
  CardRetagResult,
  cardCaptureSchema,
  cardRetagSchema,
  cardSaveSchema
} from '../../shared/cards.js'
import type { FeedbackDiagnostics, FeedbackInput, FeedbackResult } from '../../shared/feedback.js'
import type {
  FileBase,
  FilePreviewResult,
  FileRefsCheck,
  FileTarget
} from '../../shared/file-preview.js'
import type { GitHubAccount } from '../../shared/github.js'
import type { Goal, GoalAction } from '../../shared/goals.js'
import type {
  MemoryCategoryAction,
  MemoryExportFormat,
  MemoryListRequest,
  MemoryOverview,
  MemoryRemove,
  MemoryRun,
  MemorySave,
  MemoryView
} from '../../shared/memory.js'
import { MINIAPP_SKILL_NAME } from '../../shared/miniapps.js'
import type { OpenArtifactsAccount } from '../../shared/openartifacts.js'
import type {
  CloneProject,
  CreateProject,
  ProjectGitRefs,
  SaveProject
} from '../../shared/projects.js'
import type {
  ArchiveThread,
  CreateChannel,
  CreateThread,
  ForwardMessage,
  PendingMessageAction,
  PinThread,
  RenameThread,
  ResolveBatch,
  RouterProviderInfo,
  RouterWorker,
  SendRouterMessage,
  SetRouterKey,
  ThreadItemsRequest,
  UpdateChannel,
  WorkerAction
} from '../../shared/router.js'
import { type UsageOverview, unavailableUsage } from '../../shared/usage.js'
import type { UsageStats, UsageStatsRequest } from '../../shared/usage-stats.js'
import { isInPlay } from '../../shared/worker-state.js'
import { type WorkspaceListing, workerHome } from '../../shared/workspace.js'
import type { AcpAgentService } from '../acp/service.js'
import type { PullRequestWatcher } from '../automations/pull-request-events.js'
import { type AutomationService, automationsInScope } from '../automations/service.js'
import type { CardService } from '../cards/service.js'
import type { ClaudeService } from '../claude/service.js'
import type { CodexService } from '../codex/service.js'
import type { GitHubAuth } from '../github/auth.js'
import type { FeedbackSender } from '../github/feedback.js'
import { GoalError, type GoalService } from '../goals/service.js'
import type { DreamingRunner } from '../memory/dreaming.js'
import type { MemoryService } from '../memory/service.js'
import type { MemorySweeper } from '../memory/sweep.js'
import type { DreamingTriggers } from '../memory/triggers.js'
import type { OpenArtifactsAuth } from '../openartifacts/auth.js'
import type { RouterService, WorkerHost } from '../router/service.js'
import type { WorkerGitHub } from '../router/worker-github.js'
import type { Toolkit } from '../toolkit/service.js'
import type { UsageLedger } from '../usage/ledger.js'
import { detectAgents } from './agent-detection.js'
import type { AgentRuntime } from './agent-runtime.js'
import { AgentVersionChecker, runAgentUpdate } from './agent-versions.js'
import { AttachmentStore } from './attachments.js'
import { atOrUnder } from './contained-file.js'
import { OwltoError } from './errors.js'
import {
  containingRoot,
  fileRefOpens,
  type MovedFolder,
  type PreviewRoot,
  previewFileRef
} from './file-preview.js'
import type { UserProfile } from './profile.js'
import { cloneGitHubProject, createQuickProject } from './project-sources.js'
import {
  isWorkspaceProject,
  listWorkspaceFolders,
  realWorkspace,
  workspaceChild
} from './workspace-folders.js'

const USAGE_TTL_MS = 60_000
const USAGE_ORDER: AgentProvider[] = ['claude-code', 'codex', 'cursor']

type CardSaveInput = z.infer<typeof cardSaveSchema>
type CardCaptureInput = z.infer<typeof cardCaptureSchema>
type CardRetagInput = z.infer<typeof cardRetagSchema>
type BoardSaveInput = z.infer<typeof boardSaveSchema>

/**
 * Owns the desktop workspace and routes each worker session to the runtime that
 * created it. Sessions never switch runtimes after creation.
 */
export class OwltoHost {
  private router: RouterService | null = null
  private github: {
    auth: GitHubAuth
    workers: WorkerGitHub
    feedback: FeedbackSender
    /** Turns changes on agent pull requests into follow-ups. */
    watcher: PullRequestWatcher
  } | null = null
  private openArtifacts: OpenArtifactsAuth | null = null
  private skillsAndMcp: Toolkit | null = null
  private memory: {
    service: MemoryService
    dreaming: DreamingRunner
    triggers: DreamingTriggers
    sweeper: MemorySweeper
  } | null = null
  private cards: CardService | null = null
  private automations: AutomationService | null = null
  private goals: GoalService | null = null
  private profile: UserProfile | null = null
  private assistantOf: (() => AssistantIdentity) | null = null
  private ledger: UsageLedger | null = null
  /** The default Apps folder, set by `attachApps`. */
  private appsHome: string | null = null
  private readonly runtimes: Record<AgentProvider, AgentRuntime>
  private readonly attachments: AttachmentStore
  private usageCache: { at: number; value: Promise<UsageOverview>; pending: boolean } | null = null
  private readonly agentVersions = new AgentVersionChecker()
  constructor(
    private readonly codex: CodexService,
    private readonly claude: ClaudeService,
    private readonly cursor: AcpAgentService,
    private readonly antigravity: AcpAgentService,
    private readonly threadHome: string,
    private readonly projectsHome: string,
    /** The workspace folder used while the user has not picked one. */
    private readonly workspaceHome: string,
    /** Where attached files are kept; next to the Router thread folders by default. */
    attachmentsRoot = join(dirname(threadHome), 'attachments')
  ) {
    this.runtimes = { codex, 'claude-code': claude, cursor, antigravity }
    this.attachments = new AttachmentStore(attachmentsRoot)
  }
  /** Connects the Routers, which start every session of this host. */
  attachRouter(router: RouterService): void {
    this.router = router
    for (const runtime of Object.values(this.runtimes)) runtime.setTurnProfiles(router)
  }
  /** Records every worker turn's token usage, with the project its worker runs in. */
  attachUsage(ledger: UsageLedger): void {
    this.ledger = ledger
    for (const [provider, runtime] of Object.entries(this.runtimes) as [
      AgentProvider,
      AgentRuntime
    ][])
      runtime.setUsageRecorder((sessionId, usage) => {
        const worker = this.router?.snapshot().workers.find((w) => w.sessionId === sessionId)
        ledger.record({
          ...usage,
          agent: provider,
          role: 'worker',
          projectId: worker?.projectId ?? null,
          workerId: worker?.id ?? null
        })
      })
  }
  usageStats({ range, agent }: UsageStatsRequest): UsageStats {
    if (!this.ledger) throw new OwltoError('request_unavailable', 'Usage stats are not available.')
    const workers = new Map(this.router?.snapshot().workers.map((w) => [w.id, w]))
    const { projects } = this.codex.snapshot()
    const workspace = realWorkspace(this.workspaceFolder())
    return this.ledger.stats(range, agent, (workerId) => {
      const worker = workers.get(workerId)
      return worker ? workerHome(worker, projects, workspace) : null
    })
  }
  attachGitHub(github: NonNullable<OwltoHost['github']>): void {
    this.github = github
  }
  attachOpenArtifacts(auth: OpenArtifactsAuth): void {
    this.openArtifacts = auth
  }
  attachToolkit(toolkit: Toolkit): void {
    this.skillsAndMcp = toolkit
  }
  /** The Skills & MCP the user added for coding agents' workers. */
  toolkit(): Toolkit {
    if (!this.skillsAndMcp)
      throw new OwltoError('request_unavailable', 'Skills and MCP are not available.')
    return this.skillsAndMcp
  }
  attachMemory(memory: NonNullable<OwltoHost['memory']>): void {
    this.memory = memory
  }
  attachCards(cards: CardService): void {
    this.cards = cards
  }
  attachAutomations(automations: AutomationService): void {
    this.automations = automations
  }
  automationList(scope?: AutomationScope): Automation[] {
    const all = this.requireAutomations().list()
    return scope ? automationsInScope(all, this.router?.snapshot().routers ?? [], scope) : all
  }
  automationSave(input: AutomationSave): Automation {
    const projectId = input.projectId
    if (projectId && !this.codex.snapshot().projects.some((p) => p.id === projectId))
      throw new OwltoError('project_required', 'This project no longer exists.')
    return this.requireAutomations().save(input)
  }
  automationEnable(input: AutomationEnable): Automation {
    return this.requireAutomations().setEnabled(input.id, input.enabled)
  }
  automationRemove(id: string): void {
    this.requireAutomations().remove(id)
  }
  automationRun(id: string): Promise<Automation> {
    return this.requireAutomations().runNow(id)
  }
  attachGoals(goals: GoalService): void {
    this.goals = goals
  }
  /** One channel's goals, needs-you first; empty for a channel on another device. */
  goalList(input: { channelId: string }): Goal[] {
    return this.goals?.list(input.channelId) ?? []
  }
  goalAct(action: GoalAction): Goal | null {
    if (!this.goals) throw new OwltoError('router_unavailable', 'Goals are not available.')
    try {
      return this.goals.act(action)
    } catch (error) {
      if (error instanceof GoalError) throw new OwltoError('request_unavailable', error.message)
      throw error
    }
  }
  private requireAutomations(): AutomationService {
    if (!this.automations)
      throw new OwltoError('router_unavailable', 'Automations are not available.')
    return this.automations
  }
  /** How this device's assistant is worked out: its settings, its id, and its name. */
  attachAssistant(assistant: () => AssistantIdentity): void {
    this.assistantOf = assistant
  }
  /** This device's assistant; null before the app attaches it, such as in tests. */
  assistant(): AssistantIdentity | null {
    return this.assistantOf?.() ?? null
  }
  attachProfile(profile: UserProfile): void {
    this.profile = profile
  }
  saveProfile(input: unknown): AppSettings {
    return this.requireProfile().update(input)
  }
  applyGitHubAvatar(): Promise<AppSettings> {
    return this.requireProfile().applyGitHubAvatar()
  }
  /** A worker session's items, from whichever runtime owns it. */
  sessionItems(sessionId: string): Session['items'] {
    return this.session(sessionId)?.items ?? []
  }
  /** One session with its conversation, which `snapshot` leaves out once its turn ended. */
  session(sessionId: string): Session | null {
    const runtime = Object.values(this.runtimes).find((r) => r.owns(sessionId))
    return runtime?.session(sessionId) ?? null
  }
  /** The narrow view of this host that Routers use to start workers. */
  workerHost(): WorkerHost {
    return {
      projects: () => this.codex.snapshot().projects,
      threadHome: () => {
        mkdirSync(this.threadHome, { recursive: true })
        return this.threadHome
      },
      workspace: () => {
        const folder = this.workspaceFolder()
        mkdirSync(folder, { recursive: true })
        return folder
      },
      settings: () => this.codex.snapshot().settings,
      assistant: () => this.assistant(),
      providerReady: (provider: AgentProvider) => {
        const connection = this.runtimes[provider].connectionState()
        return connection.status === 'ready' && connection.account.kind !== 'signed-out'
      },
      agentModels: (provider: AgentProvider) => this.runtimes[provider].connectionState().models,
      createSession: (input, worker) => this.runtimes[input.provider].createSession(input, worker),
      remove: (sessionId) => this.archive(sessionId),
      send: (input) => this.send(input),
      steer: (sessionId, input) => this.steer(sessionId, input),
      interrupt: (sessionId) => this.interrupt(sessionId),
      respond: (input) => this.respond(input),
      attachmentFiles: (list) => this.attachments.files(list)
    }
  }
  /**
   * Everything a window lists. Sessions whose turn ended come without their conversation,
   * which `session` reads when one is opened.
   */
  snapshot(): AppSnapshot {
    const codex = this.codex.snapshot()
    const router = this.router?.snapshot() ?? { routers: [], workers: [] }
    return {
      ...codex,
      sessions: [
        ...codex.sessions,
        ...this.claude.sessionList(),
        ...this.cursor.sessionList(),
        ...this.antigravity.sessionList()
      ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      claude: this.claude.connectionState(),
      cursor: this.cursor.connectionState(),
      antigravity: this.antigravity.connectionState(),
      github: this.github?.auth.account() ?? { status: 'signed-out', failure: null },
      openArtifacts: this.openArtifacts?.account() ?? { status: 'signed-out', failure: null },
      ...router,
      ...(this.assistantOf ? { assistant: this.assistantOf() } : {})
    }
  }
  codexConnection(): CodexConnection {
    return this.codex.connectionState()
  }
  claudeConnection(): ClaudeConnection {
    return this.claude.connectionState()
  }
  cursorConnection(): AcpAgentConnection {
    return this.cursor.connectionState()
  }
  antigravityConnection(): AcpAgentConnection {
    return this.antigravity.connectionState()
  }
  private connectRuntime<T>(provider: AgentProvider, start: () => Promise<T>): Promise<T> {
    const connection = start()
    this.rememberConnected(provider, true)
    return connection
  }
  connect(): Promise<CodexConnection> {
    return this.connectRuntime('codex', () => this.codex.connect())
  }
  connectClaude(): Promise<ClaudeConnection> {
    return this.connectRuntime('claude-code', () => this.claude.connect())
  }
  connectCursor(): Promise<AcpAgentConnection> {
    return this.connectRuntime('cursor', () => this.cursor.connect())
  }
  connectAntigravity(): Promise<AcpAgentConnection> {
    return this.connectRuntime('antigravity', () => this.antigravity.connect())
  }
  /**
   * Reconnects only the agents the user connected before; a new install connects none.
   * Called once the login shell's PATH is in, which detection waits for too.
   */
  connectAtStartup(): void {
    const connected = new Set(this.codex.snapshot().settings.connectedAgents)
    if (connected.has('codex') && this.codex.connectionState().status === 'disconnected')
      void this.codex.connect()
    if (connected.has('claude-code')) void this.claude.connect()
    if (connected.has('cursor')) void this.cursor.connect()
    if (connected.has('antigravity')) void this.antigravity.connect()
    this.markPathReady()
  }
  private markPathReady: () => void = () => {}
  private readonly pathReady = new Promise<void>((resolve) => {
    this.markPathReady = resolve
  })
  /** Which agent CLIs are on this Mac, found without connecting any of them. */
  async detectAgents(): Promise<AgentDetection> {
    await this.pathReady
    return detectAgents(this.codex.snapshot().settings)
  }
  disconnectAgent(provider: AgentProvider): AgentConnection {
    const connection = this.runtimes[provider].disconnect()
    this.rememberConnected(provider, false)
    return connection
  }
  private rememberConnected(provider: AgentProvider, connected: boolean): void {
    const settings = this.codex.snapshot().settings
    if (settings.connectedAgents.includes(provider) === connected) return
    const rest = settings.connectedAgents.filter((p) => p !== provider)
    const connectedAgents = (connected ? [...rest, provider] : rest).sort()
    this.codex.saveSettings({ ...settings, connectedAgents })
    // Skills copied into an agent's own folder follow whether it is connected.
    void this.skillsAndMcp?.rebuild()
  }
  saveSettings(settings: AppSettings): AppSettings {
    const previous = this.codex.snapshot().settings
    if (
      settings.claudeExecutablePath !== previous.claudeExecutablePath &&
      this.claude.hasActiveTasks()
    ) {
      throw new OwltoError('busy', 'Stop active tasks before changing the Claude Code executable.')
    }
    if (
      settings.cursorExecutablePath !== previous.cursorExecutablePath &&
      this.cursor.hasActiveTasks()
    ) {
      throw new OwltoError('busy', 'Stop active tasks before changing the Grok Build executable.')
    }
    if (
      settings.antigravityExecutablePath !== previous.antigravityExecutablePath &&
      this.antigravity.hasActiveTasks()
    ) {
      throw new OwltoError('busy', 'Stop active tasks before changing the Antigravity executable.')
    }
    const routerChanged = JSON.stringify(settings.router) !== JSON.stringify(previous.router)
    if (routerChanged && this.router?.isRunning())
      throw new OwltoError('busy', 'Wait for the Router to finish before changing it.')
    // An explicit pick while another agent is still connecting wins across restarts.
    const picked =
      settings.router.engine !== previous.router.engine ||
      settings.router.model !== previous.router.model
    const saved = this.codex.saveSettings(
      picked && settings.initialRouterPending
        ? { ...settings, initialRouterPending: false }
        : settings
    )
    if (routerChanged) this.router?.settingsChanged()
    // The workflow skill comes and goes with its feature switch.
    if (settings.features.workflows !== previous.features.workflows)
      void this.skillsAndMcp?.rebuild()
    return saved
  }
  /**
   * A thread without a project is the device's inbox, General, unless the user starts it in
   * the Threads section: the next message, from this Mac, a phone, or another Mac's
   * hand-off, goes to the message router.
   */
  createThread(input: CreateThread): Router {
    const router = this.requireRouter()
    if (!input.projectId && !input.manual) return router.inbox()
    return router.createThread(input)
  }
  threadItems(input: ThreadItemsRequest): ThreadItem[] {
    return this.requireRouter().items(input.routerId, input.after)
  }
  /** Freezes the attached cards first, so a missing card refuses the whole message. */
  async sendRouter(input: SendRouterMessage): Promise<void> {
    const cards = input.cardIds.length ? this.requireCards().attach(input.cardIds) : []
    // A missing file refuses the message before anything reaches the worker.
    if (input.attachments.length) await this.attachments.files(input.attachments)
    return this.requireRouter().send(input, cards)
  }
  forward(input: ForwardMessage): Router {
    return this.requireRouter().forward(input)
  }
  interruptRouter(routerId: string): void {
    this.requireRouter().interrupt(routerId)
  }
  deleteThread(routerId: string): void {
    this.requireRouter().deleteThread(routerId)
  }
  archiveThread(input: ArchiveThread): void {
    this.requireRouter().archive(input)
  }
  renameThread(input: RenameThread): void {
    this.requireRouter().rename(input)
  }
  pinThread(input: PinThread): void {
    this.requireRouter().pin(input)
  }
  createChannel(input: CreateChannel): Router {
    return this.requireRouter().createChannel(input)
  }
  updateChannel(input: UpdateChannel): Router {
    return this.requireRouter().updateChannel(input)
  }
  deleteChannel(routerId: string): void {
    this.requireRouter().deleteChannel(routerId)
  }
  resolveBatch(input: ResolveBatch): void {
    this.requireRouter().resolveBatch(input)
  }
  discardWorktree(input: WorkerAction): Promise<void> {
    return this.requireRouter().discardWorktree(input)
  }
  stopWorker(input: WorkerAction): Promise<void> {
    return this.requireRouter().stopWorker(input)
  }
  steerPending(input: PendingMessageAction): Promise<void> {
    return this.requireRouter().steerPending(input)
  }
  dropPending(input: PendingMessageAction): void {
    this.requireRouter().dropPending(input)
  }
  resolveWorker(input: WorkerAction): void {
    this.requireRouter().resolveWorker(input)
  }
  removeWorker(input: WorkerAction): void {
    this.requireRouter().removeWorker(input)
  }
  /**
   * The folder a worker works in: its worktree, or its project or the workspace folder.
   * A parked worktree is checked out again first, so the folder is there to open.
   */
  async workerFolder(input: WorkerAction): Promise<string> {
    const router = this.requireRouter()
    const sessionId = router.workerSession(input)
    await router.restoreWorktree(input)
    const session = this.snapshot().sessions.find((s) => s.id === sessionId)
    if (!session) throw new OwltoError('request_unavailable', 'This worker no longer exists.')
    return session.cwd
  }
  /**
   * Folders the file viewer may read from: projects, the workspace, every worker's
   * folder, which covers worktrees outside both, and the task artifacts root.
   *
   * The task artifacts location is reserved whether or not its root is trusted right now:
   * a user root at or under it (by any alias) is left out, and paths there are readable
   * only through the trusted root, passed as a resolved anchor that the viewer never
   * resolves again. When the root is missing or redirected there is no anchor, so nothing
   * there can be read, rather than an overlapping project taking over.
   */
  private async previewScope(): Promise<{
    roots: PreviewRoot[]
    reserved: string[]
    moved: MovedFolder[]
  }> {
    const { projects, sessions, workers } = this.snapshot()
    const workspace = this.workspaceFolder()
    const live = new Set(sessions.map((s) => s.id))
    // A removed worker's worktree stays while it has uncommitted changes; once it is gone,
    // or while a finished worker's worktree is parked, a path in it is looked up at the
    // same place in the project's own checkout.
    const former = workers
      .flatMap((w) =>
        w.workspace.kind === 'worktree' ? [{ live: live.has(w.sessionId), tree: w.workspace }] : []
      )
      .filter(({ live, tree }) => !live || !existsSync(tree.path))
      .map(({ tree }) => tree)
      .sort((a, b) => a.path.localeCompare(b.path))
    const own: PreviewRoot[] = [
      ...projects.map((p) => ({ path: p.path, name: p.name })),
      { path: workspace, name: basename(workspace) || workspace },
      ...sessions.map((s) => ({ path: s.cwd, name: basename(s.cwd) || s.cwd })),
      ...former.map((w) => ({ path: w.path, name: basename(w.path) || w.path }))
    ]
    const location = this.router?.artifactsLocation() ?? null
    const roots: PreviewRoot[] = []
    for (const root of own)
      if (!location || !(await atOrUnder(root.path, location))) roots.push(root)
    const artifacts = this.router?.artifactsRoot()
    if (artifacts) roots.push({ path: artifacts, name: basename(artifacts), resolved: true })
    const skill = this.miniappSkillFolder()
    if (skill) roots.push({ path: skill, name: MINIAPP_SKILL_NAME })
    const moved = former.map((w) => ({ from: w.path, to: w.repo }))
    return { roots, reserved: location ? [location] : [], moved }
  }
  /** The bundled mini app skill's folder, readable in the viewer while mini apps are on. */
  private miniappSkillFolder(): string | null {
    const file = this.router?.miniappSkillFile() ?? null
    return file && this.miniappsEnabled() ? dirname(file) : null
  }
  /** The folders a relative path is tried under, most specific first. */
  private previewBases(base: FileBase): string[] {
    if (base.kind === 'none') return []
    if (base.kind === 'miniappSkill') {
      const skill = this.miniappSkillFolder()
      return skill ? [skill] : []
    }
    if (base.kind === 'file')
      return [
        ...new Set([dirname(base.path), ...(base.parent ? this.previewBases(base.parent) : [])])
      ]
    const { workers, sessions, projects } = this.snapshot()
    const cwds = new Map(sessions.map((s) => [s.id, s.cwd]))
    if (base.kind === 'worker') {
      const worker = workers.find((w) => w.id === base.workerId && w.routerId === base.routerId)
      return worker ? this.workerFolders(worker, cwds.get(worker.sessionId), projects) : []
    }
    // Removed workers come after the others: their kept worktrees, then their projects.
    const removed = (w: RouterWorker) => Number(w.status === 'removed')
    const folders = workers
      .filter((w) => w.routerId === base.routerId)
      .sort((a, b) => removed(a) - removed(b) || b.updatedAt.localeCompare(a.updatedAt))
      .flatMap((w) => this.workerFolders(w, cwds.get(w.sessionId), projects))
    return [...new Set([...folders, this.workspaceFolder(), ...projects.map((p) => p.path)])]
  }
  /**
   * The folders a worker's files are in: the folder it works in, or once it is removed, its
   * worktree if it was kept and then the same folder in the project's own checkout.
   */
  private workerFolders(
    worker: RouterWorker,
    cwd: string | undefined,
    projects: readonly { id: string; path: string }[]
  ): string[] {
    if (cwd) return [cwd]
    const { workspace } = worker
    if (workspace.kind === 'worktree')
      return [workspace.cwd, join(workspace.repo, relative(workspace.path, workspace.cwd))]
    const project = projects.find((p) => p.id === worker.projectId)
    return [project?.path ?? this.workspaceFolder()]
  }
  /** A file a message points at, read for the viewer; a worker's preview artifact says so. */
  async previewFile(target: FileTarget): Promise<FilePreviewResult> {
    const router = this.router
    const { roots, reserved, moved } = await this.previewScope()
    return previewFileRef(target.ref, this.previewBases(target.base), roots, {
      lookup: router ? (realPath) => router.taskPreview(realPath) : null,
      reserved,
      moved
    })
  }
  /** Which of a message's references the viewer would open, in the order given. */
  async checkFileRefs(input: FileRefsCheck): Promise<boolean[]> {
    const { roots, reserved, moved } = await this.previewScope()
    const bases = this.previewBases(input.base)
    return Promise.all(
      input.refs.map((ref) => fileRefOpens(ref, bases, roots, { reserved, moved }))
    )
  }
  /** The path of a previewed file once it is checked to be under a root, for opening elsewhere. */
  async previewedPath(path: string): Promise<string> {
    const { roots, reserved } = await this.previewScope()
    if (!(await containingRoot(path, roots, reserved)))
      throw new OwltoError('request_unavailable', 'This file cannot be opened from Owlto.')
    return path
  }
  routerProviders(): RouterProviderInfo[] {
    return this.requireRouter().providers()
  }
  setRouterKey(input: SetRouterKey): Promise<void> {
    return this.requireRouter().setKey(input)
  }
  removeRouterKey(providerId: SetRouterKey['providerId']): void {
    this.requireRouter().removeKey(providerId)
  }
  gitHubSignIn(): Promise<GitHubAccount> {
    return this.requireGitHub().auth.signIn()
  }
  gitHubConnectCli(): Promise<GitHubAccount> {
    return this.requireGitHub().auth.connectGhCli()
  }
  gitHubConnectToken(token: string): Promise<GitHubAccount> {
    return this.requireGitHub().auth.connectToken(token)
  }
  gitHubCancelSignIn(): void {
    this.requireGitHub().auth.cancelSignIn()
  }
  gitHubSignOut(): void {
    this.requireGitHub().auth.signOut()
  }
  openArtifactsSignIn(server: string): Promise<OpenArtifactsAccount> {
    return this.requireOpenArtifacts().signIn(server)
  }
  openArtifactsConnectKey(input: { server: string; key: string }): Promise<OpenArtifactsAccount> {
    return this.requireOpenArtifacts().connectKey(input.server, input.key)
  }
  openArtifactsCancelSignIn(): void {
    this.requireOpenArtifacts().cancelSignIn()
  }
  openArtifactsSignOut(): void {
    this.requireOpenArtifacts().signOut()
  }
  watchWorkerGitHub(input: WorkerAction): void {
    this.requireGitHub().workers.watch(input)
  }
  unwatchWorkerGitHub(input: WorkerAction): void {
    this.requireGitHub().workers.unwatch(input)
  }
  agentLatestVersions(refresh: boolean): Promise<AgentLatestVersions> {
    return this.agentVersions.latest(refresh)
  }
  /**
   * Updates a connected agent CLI with its own update command, then reconnects
   * it so its connection reports the new version. Running tasks keep the old
   * binary open, so the update waits until they stop.
   */
  async updateAgent(provider: AgentProvider): Promise<void> {
    const runtime = this.runtimes[provider]
    const { status, executablePath } = runtime.connectionState()
    if (status !== 'ready' || !executablePath) throw new OwltoError('not_connected')
    if (runtime.hasActiveTasks()) throw new OwltoError('busy')
    await runAgentUpdate(executablePath)
    if (provider === 'codex') await this.connect()
    else if (provider === 'claude-code') await this.connectClaude()
    else if (provider === 'cursor') await this.connectCursor()
    else await this.connectAntigravity()
  }
  /**
   * Background usage for the sidebar. Answers are kept for a minute so opening
   * the panel again does not restart the Claude Code CLI; `refresh` reads again.
   */
  usage(refresh: boolean): Promise<UsageOverview> {
    const cached = this.usageCache
    if (cached && (cached.pending || (!refresh && Date.now() - cached.at < USAGE_TTL_MS)))
      return cached.value
    const value = Promise.all(
      USAGE_ORDER.map(async (provider) => {
        try {
          return await this.runtimes[provider].usage()
        } catch {
          return unavailableUsage(provider, 'failed')
        }
      })
    ).then((agents) => ({ agents }))
    const entry = { at: Date.now(), value, pending: true }
    this.usageCache = entry
    void value.finally(() => {
      entry.pending = false
      entry.at = Date.now()
    })
    return value
  }
  antigravityUsage() {
    return this.antigravity.usage()
  }
  feedbackDiagnostics(): FeedbackDiagnostics {
    return this.requireGitHub().feedback.diagnostics()
  }
  sendFeedback(input: FeedbackInput): Promise<FeedbackResult> {
    return this.requireGitHub().feedback.send(input)
  }
  memoryList(input: MemoryListRequest): MemoryView[] {
    return this.requireMemory().service.list(input)
  }
  memoryOverview(): MemoryOverview {
    const { service, dreaming } = this.requireMemory()
    return service.overview(dreaming.running, dreaming.activeThreadId)
  }
  memorySave(input: MemorySave): MemoryView {
    return this.requireMemory().service.save(input)
  }
  memoryRemove(input: MemoryRemove): void {
    this.requireMemory().service.remove(input)
  }
  memoryCategory(input: MemoryCategoryAction): void {
    this.requireMemory().service.category(input)
  }
  /** Queues Dreaming for every thread with new content without waiting for it. */
  memoryRunNow(): void {
    void this.requireMemory()
      .dreaming.runNow()
      .catch(() => {})
  }
  /** Dreams over one thread now, for the manual Dreaming experiment. */
  memoryDreamThread(threadId: string): Promise<MemoryRun | null> {
    if (!this.snapshot().settings.experiments.manualDreaming)
      throw new OwltoError('request_unavailable', 'Manual Dreaming is turned off.')
    return this.requireMemory().dreaming.dreamThread(threadId)
  }
  memoryRuns(): MemoryRun[] {
    return this.requireMemory().service.runs()
  }
  memoryExport(format: MemoryExportFormat): string {
    return this.requireMemory().service.export(format)
  }
  cardLibrary(): CardLibrary {
    return this.requireCards().library()
  }
  cardSave(input: CardSaveInput): Card {
    return this.requireCards().save(input)
  }
  cardCapture(input: CardCaptureInput): Card {
    return this.requireCards().capture(input)
  }
  cardRetag(input: CardRetagInput): CardRetagResult {
    return this.requireCards().retag(input)
  }
  cardRemove(ids: string[]): Promise<CardRemoveResult> {
    return this.requireCards().remove(ids)
  }
  boardSave(input: BoardSaveInput): Board {
    return this.requireCards().saveBoard(input)
  }
  boardRemove(id: string): void {
    this.requireCards().removeBoard(id)
  }
  cardFilePath(id: string): string {
    return this.requireCards().filePath(id)
  }
  private requireService<T>(
    value: T | null,
    code: ConstructorParameters<typeof OwltoError>[0],
    message: string
  ): T {
    if (!value) throw new OwltoError(code, message)
    return value
  }
  private requireCards = () =>
    this.requireService(this.cards, 'router_unavailable', 'Cards are not available.')
  private requireMemory = () =>
    this.requireService(this.memory, 'router_unavailable', 'Memory is not available.')
  private requireProfile = () =>
    this.requireService(this.profile, 'request_unavailable', 'The profile is not available.')
  private requireGitHub = () =>
    this.requireService(this.github, 'github_unavailable', 'GitHub is not available.')
  private requireOpenArtifacts = () =>
    this.requireService(
      this.openArtifacts,
      'request_unavailable',
      'OpenArtifacts is not available.'
    )
  private requireRouter = () =>
    this.requireService(this.router, 'router_unavailable', 'The Router is not available.')
  addProject(path: string): Project {
    return this.codex.addProject(path)
  }
  saveProject(input: SaveProject): Project {
    return this.codex.saveProject(input)
  }
  /** Null when the project is not a git repository, or no Router can read it yet. */
  async projectGitRefs(projectId: string): Promise<ProjectGitRefs | null> {
    const project = this.codex.snapshot().projects.find((p) => p.id === projectId)
    if (!project) throw new OwltoError('project_required', 'This project no longer exists.')
    return this.router ? this.router.gitRefs(project.path) : null
  }
  /** The folder behind a Settings path row; a project must still exist. */
  folderFor(target: FolderTarget): string {
    if (target.kind === 'workspace') return this.workspaceFolder()
    if (target.kind === 'apps') return this.appsFolder()
    if (target.kind === 'inboxRouter') {
      const folder = this.inboxRouterFolder()
      if (!folder) throw new OwltoError('request_unavailable', 'The message router is not running.')
      // The router writes its notes on first use; the folder opens before that too.
      mkdirSync(folder, { recursive: true })
      return folder
    }
    const project = this.codex.snapshot().projects.find((p) => p.id === target.projectId)
    if (!project) throw new OwltoError('request_unavailable', 'That project no longer exists.')
    return project.path
  }
  projectsFolder(): string {
    return this.projectsHome
  }
  inboxRouterFolder(): string | null {
    return this.router?.inboxFolder() ?? null
  }
  /** Where workers run tasks that belong to no project: the user's pick, else the default. */
  workspaceFolder(): string {
    return this.codex.snapshot().settings.workspacePath ?? this.workspaceHome
  }
  /** Saves the workspace folder; null goes back to the default. */
  setWorkspaceFolder(path: string | null): AppSettings {
    return this.saveSettings({ ...this.codex.snapshot().settings, workspacePath: path })
  }
  /** Gives the host the default Apps folder, and keeps the Apps project at the current one. */
  /** Mini apps run only while their switch in Features is on. */
  miniappsEnabled(): boolean {
    return this.codex.snapshot().settings.features.miniapps
  }
  /** Sets the default Apps folder, and makes the Apps project if mini apps are on. */
  attachApps(defaultHome: string): void {
    this.appsHome = defaultHome
    if (this.miniappsEnabled()) this.ensureAppsProject()
  }
  /** Called when Mini apps turn on: the Apps project may not exist yet. */
  miniappsTurnedOn(): void {
    if (this.appsHome) this.ensureAppsProject()
  }
  /** Where mini apps live, one folder each: the user's pick, else the default. */
  appsFolder(): string {
    const picked = this.codex.snapshot().settings.appsPath
    if (picked) return picked
    if (!this.appsHome) throw new OwltoError('request_unavailable', 'Mini apps are not ready.')
    return this.appsHome
  }
  /**
   * Saves the Apps folder (null goes back to the default) and moves the Apps project there.
   * The old folder's apps stay where they are, as a Workspace folder change leaves its files.
   */
  setAppsFolder(path: string | null): AppSettings {
    const saved = this.saveSettings({ ...this.codex.snapshot().settings, appsPath: path })
    if (this.miniappsEnabled()) this.ensureAppsProject()
    return saved
  }
  private ensureAppsProject(): Project {
    const folder = this.appsFolder()
    mkdirSync(folder, { recursive: true })
    return this.codex.ensureAppsProject(folder)
  }
  /** The workspace's top-level folders, for the Workspace page and the promote prompt. */
  async workspaceListing(): Promise<WorkspaceListing> {
    const { projects, settings } = this.codex.snapshot()
    const workspace = this.workspaceFolder()
    return {
      root: realWorkspace(workspace),
      folders: await listWorkspaceFolders(workspace, projects, settings.workspaceDismissed)
    }
  }
  /** Registers a top-level workspace folder as its own project. */
  async promoteWorkspaceFolder(path: string): Promise<Project> {
    return this.addProject(await workspaceChild(this.workspaceFolder(), path))
  }
  /** Stops offering to make a workspace repository a project. */
  async dismissWorkspaceFolder(path: string): Promise<AppSettings> {
    const folder = await workspaceChild(this.workspaceFolder(), path)
    const settings = this.codex.snapshot().settings
    const dismissed = [...new Set([...settings.workspaceDismissed, folder])].sort()
    return this.saveSettings({ ...settings, workspaceDismissed: dismissed })
  }
  /**
   * Forgets a project inside the workspace, so its folder and work count under
   * the workspace again. Refused while any of its workers is still in play.
   */
  mergeIntoWorkspace(projectId: string): void {
    const project = this.codex.snapshot().projects.find((p) => p.id === projectId)
    if (!project) throw new OwltoError('project_required', 'This project no longer exists.')
    if (!isWorkspaceProject(this.workspaceFolder(), project))
      throw new OwltoError(
        'project_required',
        'Only projects inside the workspace can be merged back.'
      )
    const workers = this.router?.snapshot().workers ?? []
    if (workers.some((w) => w.projectId === projectId && isInPlay(w)))
      throw new OwltoError('busy', 'Wait for the tasks in this project to finish first.')
    this.codex.removeProject(projectId)
  }
  async cloneProject(input: CloneProject): Promise<Project> {
    return this.addProject(
      await cloneGitHubProject(input, this.projectsHome, this.github?.auth ?? null)
    )
  }
  async createProject(input: CreateProject): Promise<Project> {
    return this.addProject(await createQuickProject(input, this.projectsHome))
  }
  /** The runtime that owns a session; Codex answers for unknown ones with its own error. */
  private runtimeOf(sessionId: string): AgentRuntime {
    return Object.values(this.runtimes).find((r) => r.owns(sessionId)) ?? this.codex
  }
  private async send(input: SendMessage): Promise<void> {
    const attachments = input.attachments?.length
      ? await this.attachments.files(input.attachments)
      : undefined
    return this.runtimeOf(input.sessionId).send({ ...input, attachments })
  }
  private async steer(sessionId: string, input: TurnInput): Promise<'steered' | 'not_running'> {
    const attachments = input.attachments?.length
      ? await this.attachments.files(input.attachments)
      : undefined
    return this.runtimeOf(sessionId).steer(sessionId, { ...input, attachments })
  }
  stageAttachment(input: StageAttachment): Promise<Attachment> {
    return this.attachments.stage(input)
  }
  /** A staged file's bytes, as when copying it to a paired Mac with the message. */
  async readAttachment(attachment: Attachment): Promise<Uint8Array> {
    const [file] = await this.attachments.files([attachment])
    return readFile(file.path)
  }
  attachmentPreview(attachment: Attachment): Promise<AttachmentPreview> {
    return this.attachments.preview(attachment)
  }
  /** The path of a sent attachment, for opening it; refuses one that is gone. */
  async attachmentPath(attachment: Attachment): Promise<string> {
    const [file] = await this.attachments.files([attachment])
    return file.path
  }
  private interrupt(sessionId: string): Promise<void> {
    return this.runtimeOf(sessionId).interrupt(sessionId)
  }
  respond(input: RespondRequest): void {
    this.runtimeOf(input.sessionId).respond(input)
  }
  private archive(sessionId: string): void {
    this.runtimeOf(sessionId).archive(sessionId)
  }
  signIn(): Promise<string> {
    return this.codex.signIn()
  }
  cancelSignIn(): Promise<void> {
    return this.codex.cancelSignIn()
  }
  hasActiveTasks(): boolean {
    return (
      Object.values(this.runtimes).some((r) => r.hasActiveTasks()) ||
      Boolean(this.router?.isRunning())
    )
  }
  close(): void {
    this.cards?.close()
    this.automations?.close()
    this.memory?.sweeper.close()
    this.memory?.triggers.close()
    this.memory?.dreaming.close()
    this.github?.watcher.close()
    this.github?.workers.close()
    this.github?.auth.close()
    this.openArtifacts?.close()
    this.router?.close()
    this.claude.close()
    this.cursor.close()
    this.antigravity.close()
    // The Codex service closes the shared store last.
    this.codex.close()
  }
}
