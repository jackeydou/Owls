import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createSdkMcpServer, query } from '@anthropic-ai/claude-agent-sdk/core'
import type { AcpAgentConnection, AppEvent, ClaudeConnection } from '../../shared/app.js'
import { type AssistantIdentity, resolveDevice } from '../../shared/assistant.js'
import { DEVICE_LIST_LIMIT, DEVICE_TEXT_LIMIT } from '../../shared/devices.js'
import type { MiniappAppearance } from '../../shared/miniapps.js'
import type { RemoteEvent, RemoteEventEnvelope, RemoteOverview } from '../../shared/remote.js'
import type { UpdateChannel } from '../../shared/updates.js'
import type { UsageEntry } from '../../shared/usage-stats.js'
import { AcpAgentService } from '../acp/service.js'
import { analyticsBuildConfig } from '../analytics/build-config.js'
import { loadIdentity, saveIdentity } from '../analytics/identity.js'
import { posthogSink } from '../analytics/posthog.js'
import { Analytics } from '../analytics/service.js'
import { antigravityAgent } from '../antigravity/agent.js'
import { registerAppStoreIpc } from '../app-store/ipc.js'
import { AppStoreService } from '../app-store/service.js'
import { AscAccountStore } from '../app-store/store.js'
import { AgentPullRequests } from '../automations/agent-pull-requests.js'
import { PullRequestWatcher } from '../automations/pull-request-events.js'
import { AutomationService } from '../automations/service.js'
import { AutomationStore } from '../automations/store.js'
import { createICloudAccess } from '../cards/icloud.js'
import { CardService } from '../cards/service.js'
import { NotesStorageService } from '../cards/storage.js'
import { CardStore } from '../cards/store.js'
import { ClaudeService } from '../claude/service.js'
import { CodexService } from '../codex/service.js'
import { cursorAgent } from '../cursor/agent.js'
import { GitHubAuth } from '../github/auth.js'
import { fetchGitHubAvatar } from '../github/avatar.js'
import { FeedbackSender } from '../github/feedback.js'
import { GoalService } from '../goals/service.js'
import { GoalStore } from '../goals/store.js'
import { DreamingRunner } from '../memory/dreaming.js'
import { MemoryService } from '../memory/service.js'
import { MemoryStore } from '../memory/store.js'
import { MemorySweeper } from '../memory/sweep.js'
import { DreamingTriggers } from '../memory/triggers.js'
import { type MiniappResources, MiniappService } from '../miniapps/service.js'
import { MiniappStore } from '../miniapps/store.js'
import { OpenArtifactsAuth } from '../openartifacts/auth.js'
import { DeviceDirectoryCache } from '../remote/device-directory.js'
import { connectFrames } from '../remote/frames.js'
import { remoteHostApi } from '../remote/host-api.js'
import { registerRemoteIpc } from '../remote/ipc.js'
import { PeerService } from '../remote/peer-service.js'
import { PeerStore } from '../remote/peer-store.js'
import { dialRelay, dropRelayItem, lookupRendezvous } from '../remote/relay.js'
import { tcpListen } from '../remote/server.js'
import { localDeviceName, RemoteService, type RemoteServiceDeps } from '../remote/service.js'
import { RemoteStore } from '../remote/store.js'
import { RouterCredentials, type SecretCipher } from '../router/credentials.js'
import { CodexRouterServer } from '../router/engines/codex.js'
import {
  defaultEngineFactory,
  dreamingEngineFactory,
  type EngineDeps,
  ephemeralEngineFactory
} from '../router/engines/factory.js'
import {
  INBOX_ROUTER_INSTRUCTIONS,
  INBOX_ROUTER_PROMPT_VERSION,
  INBOX_SUMMARY_INSTRUCTIONS,
  InboxRouter
} from '../router/inbox-router.js'
import { RouterService } from '../router/service.js'
import { RouterStore } from '../router/store.js'
import { TaskArtifacts } from '../router/task-artifacts.js'
import {
  THREAD_TITLE_INSTRUCTIONS,
  THREAD_TITLE_PROMPT_VERSION,
  ThreadTitler
} from '../router/thread-titles.js'
import { RouterToolServer } from '../router/tool-server.js'
import { WorkerGitHub } from '../router/worker-github.js'
import { activeWorker } from '../router/workers.js'
import { GitWorkspaces } from '../router/worktrees.js'
import { Toolkit } from '../toolkit/service.js'
import { UsageLedger } from '../usage/ledger.js'
import {
  WORKFLOW_AGENT_INSTRUCTIONS,
  WORKFLOW_AGENT_PROMPT_VERSION,
  workflowAgentRunner
} from '../workflows/agents.js'
import { registerWorkflowIpc } from '../workflows/ipc.js'
import { WorkflowService } from '../workflows/service.js'
import { WORKFLOWS_SKILL, WORKFLOWS_SKILL_NAME } from '../workflows/skill.js'
import { OwltoError, toFailure } from './errors.js'
import { type FaviconGet, FaviconService } from './favicons.js'
import { OwltoHost } from './host.js'
import { UserProfile } from './profile.js'
import { type CoreRpcDeps, type IpcHandle, registerCoreRpc } from './rpc.js'
import { withInitialRouter } from './startup-guide.js'
import { OwltoStore, type SqliteClient } from './store.js'
import { realWorkspace } from './workspace-folders.js'

/** Where a host keeps each kind of file; the Electron app and the server lay them out differently. */
export type CoreHomes = {
  routerThreads: string
  projects: string
  workspace: string
  attachments: string
  notes: string
  miniapps: string
  worktrees: string
  taskArtifacts: string
  favicons: string
  memoryDreaming: string
  miniappAi: string
  threadTitles: string
  /** The single-thread message router's own folder: its notes, daily summaries, and log. */
  inboxRouter: string
  analyticsIdentity: string
}

/** What only the host process can provide: storage, secrets, the UI channel and the OS. */
export type CorePlatform = {
  dataRoot: string
  migrationsFolder: string
  /** Opens `owlto.db`; better-sqlite3 when left out. The server uses Node's own SQLite. */
  openDatabase?: (path: string) => SqliteClient
  homes: CoreHomes
  cipher: SecretCipher
  appVersion: string
  /** For analytics and feedback diagnostics. */
  system: { os: string; osVersion: string; arch: string; runtime: string }
  relayUrl: string
  /** Whether Remote Router may run on `channel` (built in, or the beta channel). */
  remoteAvailable: (channel: UpdateChannel | null) => boolean
  /** Sends an event to the host's windows or browser sessions (`owlto:event`, …). */
  send: (channel: string, payload?: unknown) => void
  power: RemoteServiceDeps['power']
  /** Tells the user about a cross-device message while they are away. */
  notify: (input: { title: string; body: string }) => void
  trash: (path: string) => Promise<void>
  openUrl: (url: string) => Promise<void>
  faviconGet: FaviconGet
  miniapps: {
    resources: MiniappResources | null
    appearance: () => MiniappAppearance | null
    /** Told after each successful build, so open surfaces can load the new files. */
    built: (appId: string) => void
  }
  /**
   * The host's build of `@owlto/workflows/runner`, the worker thread entry each workflow run
   * starts from. Left out, agents get no workflow tools.
   */
  workflows?: { runnerEntry: string }
}

const closedAcp: AcpAgentConnection = {
  status: 'disconnected',
  executablePath: null,
  version: null,
  account: { kind: 'unknown' },
  models: [],
  error: null
}
const closedClaude: ClaudeConnection = {
  status: 'disconnected',
  executablePath: null,
  version: null,
  account: { kind: 'unknown' },
  models: [],
  error: null
}

/** How long closing waits for queued analytics events. */
export const ANALYTICS_CLOSE_TIMEOUT_MS = 1500

export type OwltoCore = ReturnType<typeof createOwltoCore>

/**
 * Builds every platform-free Owlto service and wires them together: the store, agent
 * connections, Router, workers, memory, notes, automations, GitHub, mini apps and Remote
 * Router. The host adds its own surfaces (windows, browser, simulator, notifications),
 * registers `registerRpc` on its transport, then calls `start`.
 */
export function createOwltoCore(platform: CorePlatform) {
  const { homes } = platform
  const observers = new Set<(event: AppEvent) => void>()
  let router: RouterService | null = null
  let triggers: DreamingTriggers | null = null
  let remote: RemoteService | null = null
  let peers: PeerService | null = null
  let devices: DeviceDirectoryCache | null = null
  let analytics: Analytics | null = null
  let remoteStarted = false

  const emit = (event: AppEvent): void => {
    router?.observe(event)
    triggers?.observe(event)
    analytics?.observe(event)
    remote?.observe(event)
    for (const observer of observers) observer(event)
    platform.send('owlto:event', event)
  }
  const remoteChanged = (overview: RemoteOverview) =>
    platform.send('owlto:remote-changed', overview)
  const remoteEvent = (deviceId: string, event: RemoteEvent) => {
    const envelope: RemoteEventEnvelope = { deviceId, event }
    platform.send('owlto:remote-event', envelope)
  }
  const memoryChanged = () => platform.send('owlto:memory-changed')
  const automationsChanged = () => platform.send('owlto:automations-changed')
  const goalsChanged = (channelId: string) => {
    platform.send('owlto:goals-changed', channelId)
    remote?.observe({ type: 'goals', channelId })
  }
  const cardsChanged = () => platform.send('owlto:cards-changed')

  mkdirSync(platform.dataRoot, { recursive: true })
  const database = join(platform.dataRoot, 'owlto.db')
  // Older releases left onboarding pending even on Macs with years of history.
  const firstRun = !existsSync(database)
  const store = new OwltoStore(
    platform.openDatabase ? platform.openDatabase(database) : database,
    platform.migrationsFolder
  )
  if (firstRun) store.saveSettings({ ...store.settings(), initialRouterPending: true })
  const emitAgent = withInitialRouter(store, emit)
  const analyticsConfig = analyticsBuildConfig()
  if (analyticsConfig) {
    analytics = new Analytics({
      sink: posthogSink(analyticsConfig),
      settings: () => store.settings(),
      loadIdentity: () => loadIdentity(homes.analyticsIdentity),
      saveIdentity: (identity) => saveIdentity(homes.analyticsIdentity, identity),
      context: {
        appVersion: platform.appVersion,
        os: platform.system.os,
        osVersion: platform.system.osVersion,
        arch: platform.system.arch
      }
    })
  }
  const codexRouter = new CodexRouterServer()
  const routerTools = new RouterToolServer()
  const claude = new ClaudeService(store, emitAgent, { query, createSdkMcpServer })
  const cursor = new AcpAgentService(store, emitAgent, cursorAgent)
  const antigravity = new AcpAgentService(store, emitAgent, antigravityAgent)
  const host = new OwltoHost(
    new CodexService(store, emitAgent),
    claude,
    cursor,
    antigravity,
    homes.routerThreads,
    homes.projects,
    homes.workspace,
    homes.attachments
  )
  claude.setWorkspaceFolder(() => host.workspaceFolder())
  // Agents may read the notes folder only while Notes are on.
  let notesFolder: string | null = null
  const readableNotes = () => (host.snapshot().settings.features.notes ? notesFolder : null)
  const notesStorage = new NotesStorageService({
    localFolder: homes.notes,
    icloud: createICloudAccess(),
    location: () => host.snapshot().settings.notesLocation,
    saveLocation: (notesLocation) => {
      host.saveSettings({ ...host.snapshot().settings, notesLocation })
    },
    folderChanged: (folder) => {
      notesFolder = folder
    }
  })
  notesFolder = notesStorage.startFolder()
  claude.setNotesFolder(readableNotes)
  cursor.setNotesFolder(readableNotes)
  antigravity.setNotesFolder(readableNotes)
  const usage = new UsageLedger(store)
  host.attachUsage(usage)
  const recordUsage = (entry: UsageEntry) => usage.record(entry)
  const routerStore = new RouterStore(store)
  const credentials = new RouterCredentials(routerStore, platform.cipher)
  const engineDeps: EngineDeps = {
    credentials,
    claude: {
      sdk: { query, createSdkMcpServer },
      connection: () => host.claudeConnection() ?? closedClaude
    },
    codex: {
      server: codexRouter,
      connection: () =>
        host.codexConnection() ?? { ...closedClaude, account: { kind: 'signed-out' } }
    },
    acp: {
      agents: {
        cursor: { agent: cursorAgent, connection: () => host.cursorConnection() ?? closedAcp },
        antigravity: {
          agent: antigravityAgent,
          connection: () => host.antigravityConnection() ?? closedAcp
        }
      },
      tools: routerTools
    }
  }
  const settings = () => store.settings()
  const projects = () => store.projects()
  const folder = (path: string) => () => {
    mkdirSync(path, { recursive: true })
    return path
  }
  const memory = new MemoryService({
    records: new MemoryStore(store),
    projects,
    settings,
    threadTitle: (id) => router?.title(id) ?? null,
    changed: memoryChanged
  })
  const automations = new AutomationService({
    records: new AutomationStore(store),
    deliver: (automation) => {
      if (!router) throw new Error('Threads are not available.')
      return router.runAutomation(automation)
    },
    changed: automationsChanged
  })
  const threads = new RouterService(
    routerStore,
    credentials,
    store,
    host.workerHost(),
    emit,
    defaultEngineFactory(engineDeps),
    new GitWorkspaces(homes.worktrees),
    memory,
    recordUsage,
    automations
  )
  router = threads
  const goals = new GoalService({
    records: new GoalStore(store),
    // With the switch off, goals stay but nothing wakes the agent for them.
    wake: (goal, reason, text) => {
      if (store.settings().features.goals) threads.wakeGoal(goal, reason, text)
    },
    changed: goalsChanged,
    checkMinutes: () => store.settings().goalCheckMinutes
  })
  threads.attachGoals(goals)
  host.attachGoals(goals)
  // A Mac that listed threads keeps them in Threads; saving drops the old mode from settings.
  const legacyMode = store.legacyThreadMode()
  if (legacyMode === false) threads.markThreadsManual()
  if (legacyMode !== null) store.saveSettings(store.settings())
  host.attachRouter(threads)
  threads.attachTitles(
    new ThreadTitler({
      engine: ephemeralEngineFactory(
        { ...engineDeps, cwd: folder(homes.threadTitles) },
        {
          instructions: THREAD_TITLE_INSTRUCTIONS,
          promptVersion: THREAD_TITLE_PROMPT_VERSION,
          tag: 'title',
          replaceBase: true
        }
      ),
      settings: () => settings().titles,
      recordUsage
    })
  )
  const inboxEngine = (instructions: string, tag: string) =>
    ephemeralEngineFactory(
      { ...engineDeps, cwd: folder(homes.inboxRouter) },
      {
        instructions,
        promptVersion: INBOX_ROUTER_PROMPT_VERSION,
        tag,
        replaceBase: true
      }
    )
  const inboxRouter = new InboxRouter({
    engine: inboxEngine(INBOX_ROUTER_INSTRUCTIONS, 'inbox'),
    summaryEngine: inboxEngine(INBOX_SUMMARY_INSTRUCTIONS, 'inbox-notes'),
    settings: () => settings().titles,
    threadEngine: () => settings().router.engine,
    folder: homes.inboxRouter,
    recordUsage
  })
  threads.attachInbox(inboxRouter)
  threads.attachArtifacts(new TaskArtifacts(platform.dataRoot, homes.taskArtifacts))
  // The inbox holds only the message router's questions; Dreaming reads the threads.
  const workThreads = () => threads.snapshot().routers.filter((r) => !r.inbox)
  host.attachAutomations(automations)
  const dreaming = new DreamingRunner({
    memory,
    threads: workThreads,
    items: (id) => routerStore.items(id),
    events: (id, after) => routerStore.eventsAfter(id, after, ['worker_report', 'user_message']),
    worker: (id) => threads.worker(id),
    sessionItems: (id) => host.sessionItems(id),
    projects,
    settings,
    engine: dreamingEngineFactory({ ...engineDeps, cwd: folder(homes.memoryDreaming) }),
    changed: memoryChanged,
    recordUsage
  })
  triggers = new DreamingTriggers({
    threads: workThreads,
    workers: () => threads.snapshot().workers,
    schedule: (id) => dreaming.schedule(id)
  })
  const sweeper = new MemorySweeper({ sweep: () => memory.sweep() })
  host.attachMemory({ service: memory, dreaming, triggers, sweeper })
  const cards = new CardService({
    store: new CardStore(store, notesStorage.startFolder()),
    projects,
    content: (source) => threads.contentOf(source),
    changed: cardsChanged,
    trash: platform.trash
  })
  host.attachCards(cards)
  threads.attachNotes(cards)
  const favicons = new FaviconService({ dir: homes.favicons, get: platform.faviconGet })
  try {
    host.attachApps(homes.miniapps)
  } catch (error) {
    console.warn('[apps] could not prepare the Apps project:', (error as Error).message)
  }
  const miniappStore = new MiniappStore(store.db)
  const miniapps = new MiniappService(
    () => host.appsFolder(),
    platform.miniapps.built,
    () => platform.send('owlto:miniapps-changed'),
    (appId) => miniappStore.settings(appId).hosts,
    platform.miniapps.appearance,
    platform.miniapps.resources
  )
  const miniappSkillFile = platform.miniapps.resources
    ? join(platform.miniapps.resources.resource('miniapp-skill'), 'SKILL.md')
    : null
  if (miniappSkillFile) threads.attachMiniapps(miniapps, miniappSkillFile)
  const profile = new UserProfile({
    settings: () => host.snapshot().settings,
    save: (next) => host.saveSettings(next),
    gitHubToken: () => github.token(),
    fetchAvatar: (token) => fetchGitHubAvatar(token),
    changed: (value) => emit({ type: 'profile', profile: value })
  })
  host.attachProfile(profile)
  const assistant = (): AssistantIdentity =>
    resolveDevice(store.settings().device, store.deviceId, localDeviceName())
  /** The name other devices see: the one the user gave this device, or its host name. */
  const deviceName = (): string => store.settings().device.name ?? localDeviceName()
  host.attachAssistant(assistant)
  const github: GitHubAuth = new GitHubAuth(routerStore, platform.cipher, (account) => {
    emit({ type: 'github-account', account })
    if (account.status !== 'pending') workerGitHub.refresh()
    if (account.status === 'signed-in') void profile.gitHubConnected()
  })
  const workerGitHub: WorkerGitHub = new WorkerGitHub(threads, github, (workerId, status) =>
    emit({ type: 'worker-github', workerId, status })
  )
  const pullRequests = new AgentPullRequests(
    {
      projects,
      workers: () => threads.snapshot().workers,
      workspace: () => realWorkspace(host.workspaceFolder()),
      projectRemoteUrl: async (project) => (await threads.projectRemoteUrl(project)) ?? null,
      remoteBranch: async (workerId) => (await threads.remoteBranch(workerId)) ?? null,
      linkPullRequest: (workerId, link) => threads.linkPullRequest(workerId, link)
    },
    github
  )
  const feedback = new FeedbackSender({
    token: () => github.token(),
    invalidate: () => github.invalidate(),
    diagnostics: () => ({
      appVersion: platform.appVersion,
      os: `${platform.system.os} ${platform.system.osVersion}`,
      arch: platform.system.arch,
      runtime: platform.system.runtime
    }),
    openUrl: platform.openUrl
  })
  const watcher = new PullRequestWatcher({
    read: () => pullRequests.read(),
    enabled: () => store.settings().pullRequestFollowUps,
    viewer: () => {
      const account = github.account()
      return account.status === 'signed-in' ? account.login : null
    },
    workerActive: (workerId) => {
      const worker = threads.worker(workerId)
      return worker ? activeWorker(worker) : false
    },
    deliver: (pr, events, followUp) => threads.pullRequestEvents(pr, events, followUp)
  })
  host.attachGitHub({ auth: github, workers: workerGitHub, feedback, watcher })
  const openArtifacts = new OpenArtifactsAuth(
    routerStore,
    platform.cipher,
    (account) => emit({ type: 'openartifacts-account', account }),
    () => `Owlto on ${deviceName()}`
  )
  host.attachOpenArtifacts(openArtifacts)
  const toolkit = new Toolkit(
    store,
    routerStore,
    platform.cipher,
    {
      library: join(platform.dataRoot, 'skills'),
      builtins: join(platform.dataRoot, 'builtin-skills'),
      kits: join(platform.dataRoot, 'agent-kits'),
      home: homedir
    },
    // Connected agents learn to write workflows while Owlto Workflow is on.
    () => (platform.workflows && store.settings().features.workflows ? [WORKFLOWS_SKILL] : []),
    [WORKFLOWS_SKILL_NAME]
  )
  host.attachToolkit(toolkit)
  threads.attachToolkit(toolkit)
  threads.attachOpenArtifacts({
    client: () => openArtifacts.client(),
    invalidate: () => openArtifacts.invalidate()
  })
  const remoteService = new RemoteService({
    deviceName,
    store: new RemoteStore(store.db),
    cipher: platform.cipher,
    deviceId: store.deviceId,
    appVersion: platform.appVersion,
    relayUrl: platform.relayUrl,
    api: remoteHostApi(
      host,
      {
        resolveAsk: (input) => {
          if (!peers) throw new OwltoError('request_unavailable')
          peers.resolveAsk(input)
        },
        recentAsks: () => peers?.recentAsks() ?? []
      },
      () => store.settings().features.goals
    ),
    accessEnabled: () => store.settings().remoteAccess,
    saveAccess: (enabled) =>
      host.saveSettings({ ...host.snapshot().settings, remoteAccess: enabled }),
    keepAwakeEnabled: () => store.settings().remoteKeepAwake,
    saveKeepAwake: (enabled) =>
      host.saveSettings({ ...host.snapshot().settings, remoteKeepAwake: enabled }),
    power: platform.power,
    relayEnabled: () => store.settings().remoteRelay,
    saveRelay: (enabled) =>
      host.saveSettings({ ...host.snapshot().settings, remoteRelay: enabled }),
    relayServer: () => store.settings().remoteRelayServer,
    saveRelayServer: (server) =>
      host.saveSettings({ ...host.snapshot().settings, remoteRelayServer: server }),
    listen: tcpListen,
    dial: (address, port) => connectFrames(address, port),
    dialRelay,
    lookupRendezvous,
    dropItem: dropRelayItem,
    readAttachment: (attachment) => host.readAttachment(attachment),
    credentials: routerStore,
    toFailure,
    changed: remoteChanged,
    remoteEvent,
    peer: (deviceId, method, params) =>
      peers
        ? peers.handle(deviceId, method, params)
        : Promise.reject(new OwltoError('remote_unsupported')),
    connectionsChanged: () => {
      peers?.connectionsChanged()
      devices?.connectionsChanged()
    },
    peerLinks: () => peers?.links() ?? [],
    directory: () => ({
      assistant: assistant(),
      projects: store
        .projects()
        .filter((project) => !project.fixed)
        .slice(0, DEVICE_LIST_LIMIT)
        .map((project) => ({
          name: project.name.slice(0, DEVICE_TEXT_LIMIT),
          description: (project.settings?.description ?? '').slice(0, DEVICE_TEXT_LIMIT)
        })),
      miniapps: host.miniappsEnabled()
        ? miniapps
            .list()
            .slice(0, DEVICE_LIST_LIMIT)
            .map((app) => app.name.slice(0, DEVICE_TEXT_LIMIT))
        : []
    })
  })
  remote = remoteService
  const peerService = new PeerService({
    store: new PeerStore(store.db),
    transport: remoteService.peerTransport(),
    // Peers ride on Remote Router connections, so the experiment needs it running.
    enabled: () => remoteStarted && store.settings().experiments.crossDevice,
    changed: () => remoteChanged(remoteService.overview()),
    notify: ({ title, body }) => platform.notify({ title, body: body.slice(0, 200) })
  })
  peers = peerService
  peerService.attachRouter({
    peerThread: (threadId, title) => threads.peerThread(threadId, title),
    peerDeliver: (routerId, item, event, wake) => threads.peerDeliver(routerId, item, event, wake),
    peersChanged: () => threads.peersChanged(),
    projects: () => store.projects(),
    projectRemoteUrl: (project) => threads.projectRemoteUrl(project)
  })
  threads.attachPeers(peerService)
  const deviceList = new DeviceDirectoryCache({
    transport: remoteService.directoryTransport(),
    enabled: () => remoteStarted
  })
  devices = deviceList
  threads.attachDevices({
    devices: () => deviceList.devices(),
    refresh: () => deviceList.refresh(),
    // Peers ride on Remote Router connections, like the collaboration experiment itself.
    handoff: () => remoteStarted && store.settings().experiments.crossDevice
  })
  let workflows: WorkflowService | null = null
  // Steps and log lines change often while a run goes; the list reads them at most twice a second.
  let workflowsTimer: ReturnType<typeof setTimeout> | null = null
  const workflowsChanged = () => {
    if (workflowsTimer) return
    workflowsTimer = setTimeout(() => {
      workflowsTimer = null
      platform.send('owlto:workflows-changed')
    }, 500)
  }
  if (platform.workflows) {
    try {
      workflows = new WorkflowService({
        dataRoot: platform.dataRoot,
        runnerEntry: platform.workflows.runnerEntry,
        openDatabase: platform.openDatabase,
        changed: workflowsChanged,
        agents: workflowAgentRunner({
          engine: ephemeralEngineFactory(
            { ...engineDeps, cwd: folder(join(platform.dataRoot, 'workflows', 'agents')) },
            {
              instructions: WORKFLOW_AGENT_INSTRUCTIONS,
              promptVersion: WORKFLOW_AGENT_PROMPT_VERSION,
              tag: 'workflow',
              replaceBase: true
            }
          ),
          recordUsage
        }),
        finished: (owner, run) => {
          void threads.workflowRunFinished(owner, run).catch((error: Error) => {
            console.warn('[workflows] could not deliver a finished run:', error.message)
          })
        }
      })
      threads.attachWorkflows({ engine: workflows.engine })
    } catch (error) {
      console.warn('[workflows] could not open the workflows database:', (error as Error).message)
    }
  }
  const appStore = new AppStoreService({
    store: new AscAccountStore(store.db),
    cipher: platform.cipher,
    projects: () => store.projects()
  })

  /**
   * Starts Remote Router once it is available: at launch, or when the user moves to the beta
   * channel. Moving back to stable keeps it running until the next launch.
   */
  const startRemote = (channel: UpdateChannel | null): boolean => {
    if (remoteStarted || !platform.remoteAvailable(channel)) return false
    remoteStarted = true
    remoteService.start()
    peerService.settingsChanged()
    return true
  }

  return {
    store,
    host,
    router: threads,
    remote: remoteService,
    peers: peerService,
    analytics,
    automations,
    watcher,
    cards,
    notesStorage,
    favicons,
    miniapps,
    miniappStore,
    appStore,
    workflows,
    engineDeps,
    recordUsage,
    firstRun,
    emit,
    /** Adds a listener for every app event, such as worker attention or browser tabs. */
    observe(observer: (event: AppEvent) => void): () => void {
      observers.add(observer)
      return () => observers.delete(observer)
    },
    remoteRunning: () => remoteStarted,
    startRemote,
    /** Registers every platform-free method on the host's transport. */
    registerRpc(handle: IpcHandle, deps: Omit<CoreRpcDeps, 'host' | 'deviceId' | 'firstRun'>) {
      registerCoreRpc(handle, {
        ...deps,
        host,
        deviceId: store.deviceId,
        firstRun,
        settingsSaved: (saved, previous) => {
          if (saved.experiments.crossDevice !== previous.experiments.crossDevice)
            peerService.settingsChanged()
          if (saved.updateChannel !== previous.updateChannel) startRemote(saved.updateChannel)
          if (saved.goalCheckMinutes !== previous.goalCheckMinutes) goals.intervalChanged()
          if (saved.features.hideThreads !== previous.features.hideThreads)
            emit({
              type: 'conversation-mode',
              singleThread: true,
              hideThreads: saved.features.hideThreads
            })
          if (JSON.stringify(saved.device) !== JSON.stringify(previous.device))
            emit({ type: 'assistant', assistant: assistant() })
          analytics?.settingsChanged(saved, previous)
          deps.settingsSaved(saved, previous)
        }
      })
      registerRemoteIpc(handle, remoteService, peerService)
      registerAppStoreIpc(handle, appStore)
      registerWorkflowIpc(handle, workflows?.engine ?? null)
    },
    /**
     * Starts the parts that run on their own. `shellPath` resolves once the login shell's PATH
     * is in, which agent CLIs and the commands they run inherit.
     */
    start(shellPath: Promise<unknown>): { recovered: Promise<void> } {
      cards.watch()
      void notesStorage.start(cards).catch((error: Error) => {
        console.warn('[notes] could not check iCloud:', error.message)
      })
      void github.load()
      void openArtifacts.load()
      void toolkit.rebuild()
      startRemote(store.settings().updateChannel)
      analytics?.start()
      void shellPath.then(() => host.connectAtStartup())
      // After startup recovery, so a run missed while the app was closed reaches a ready Router.
      const recovered = threads.recovered.then(() => {
        inboxRouter.start()
        automations.start()
        goals.start()
        watcher.start()
        workflows?.start()
      })
      return { recovered }
    },
    /** Stops every service; the host closes its own surfaces first. */
    close(): void {
      peerService.close()
      remoteService.close()
      inboxRouter.close()
      goals.close()
      if (workflowsTimer) clearTimeout(workflowsTimer)
      workflows?.close()
      host.close()
      codexRouter.close()
      routerTools.close()
      analytics = null
      router = null
      triggers = null
    },
    /** Sends queued analytics events, waiting at most `timeoutMs`. */
    flushAnalytics(timeoutMs = ANALYTICS_CLOSE_TIMEOUT_MS): Promise<void> {
      return analytics?.close(timeoutMs) ?? Promise.resolve()
    }
  }
}
