import { defaultAgentConfigs } from '@owlto/sdk/shared/agents'
import type {
  AcpAgentConnection,
  AgentConnection,
  AgentProvider,
  AppEvent,
  AppSettings,
  AppSnapshot,
  ClaudeConnection,
  CodexConnection,
  Failure,
  FolderTarget,
  NotesView,
  Project,
  Reply,
  ResizablePane,
  RespondRequest,
  RightTabs,
  Router,
  SessionEntry
} from '@owlto/sdk/shared/app'
import {
  defaultAppLogo,
  defaultExperimentsSettings,
  defaultFeatureSettings,
  defaultGuide,
  defaultLayoutSettings,
  isFullSession,
  paneWidthBounds
} from '@owlto/sdk/shared/app'
import { defaultDeviceSettings } from '@owlto/sdk/shared/assistant'
import { defaultBrowserSettings } from '@owlto/sdk/shared/browser-panel'
import type { GitHubAccount } from '@owlto/sdk/shared/github'
import { defaultMemorySettings } from '@owlto/sdk/shared/memory'
import { defaultMiniappSettings } from '@owlto/sdk/shared/miniapps'
import type { OpenArtifactsAccount } from '@owlto/sdk/shared/openartifacts'
import { defaultProfile, type ProfileUpdate } from '@owlto/sdk/shared/profile'
import type {
  CloneProject,
  CreateProject,
  ProjectGitRefs,
  SaveProject
} from '@owlto/sdk/shared/projects'
import { defaultRouterSettings } from '@owlto/sdk/shared/router'
import { defaultSimulatorSettings } from '@owlto/sdk/shared/simulator'
import { defaultThreadTitleSettings } from '@owlto/sdk/shared/thread-titles'
import { defaultToolkitSettings } from '@owlto/sdk/shared/toolkit'
import { WORKSPACE_ID } from '@owlto/sdk/shared/workspace'
import { create } from 'zustand'
import { backend, backendFor } from '../remote/backend'
import { useViewingStore, viewingDevice } from '../remote/viewing'
import { byRecent } from '../router/activity'
import { zoomBetweenViews } from '../router/motion'
import { useRouterStore } from '../router/store'
import { UIError, uiFailure } from './failures'
import {
  applySession,
  keepSession,
  mergeSnapshot,
  placeSession,
  releaseSessions
} from './session-entries'

export function agentConnection(
  state: {
    connection: CodexConnection
    claude: ClaudeConnection
    cursor: AcpAgentConnection
    antigravity: AcpAgentConnection
  },
  provider: AgentProvider
): AgentConnection {
  if (provider === 'claude-code') return state.claude
  if (provider === 'antigravity') return state.antigravity
  return provider === 'cursor' ? state.cursor : state.connection
}
export function isAgentReady(connection: AgentConnection): boolean {
  return connection.status === 'ready' && connection.account.kind !== 'signed-out'
}
/**
 * Whether an agent is still coming up: connecting now, or connected before and not yet
 * reconnected, since the app reconnects those only once the login shell's PATH is in.
 */
export function isAgentStarting(
  state: Pick<State, 'connection' | 'claude' | 'cursor' | 'antigravity' | 'settings'>,
  provider: AgentProvider
): boolean {
  const { status } = agentConnection(state, provider)
  if (status === 'connecting') return true
  return status === 'disconnected' && state.settings.connectedAgents.includes(provider)
}
function unwrap<T>(reply: Reply<T>): T {
  if (!reply.ok) throw new UIError(reply.error)
  return reply.value
}
export type SettingsTab =
  /** The user's profile, appearance, and updates, on one page. */
  | 'general'
  /** The coding agents and the Router on one page; `settingsAgent` says which card is open. */
  | 'agents'
  | 'memory'
  /** Token usage recorded on this device. */
  | 'usage'
  /** Threads the user archived out of the sidebar. */
  | 'archives'
  /**
   * Tools for building apps (GitHub, Owlto's browser, the iOS Simulator, App Store
   * Connect), one tab each; `settingsDevToolsTab` says which tab is open.
   */
  | 'devTools'
  /** Switches that turn features on or off. */
  | 'features'
  /** One project's settings; `settingsProject` says which project and page. */
  | 'project'
  /** The workspace folder and its top-level folders. */
  | 'workspace'
  /** Skills and MCP servers given to the connected coding agents. */
  | 'toolkit'
  /** Remote Router: paired devices and remote access. */
  | 'devices'
export type DevToolsSettingsTab = 'github' | 'openArtifacts' | 'browser' | 'simulator' | 'appStore'
export const projectSettingsPages = [
  'general',
  'agents',
  'git',
  'instructions',
  'appStore'
] as const
export type ProjectSettingsPage = (typeof projectSettingsPages)[number]

type State = {
  loaded: boolean
  error: Failure | null
  /**
   * `chat` and `map` are the same space at two distances; `cards` is the user's
   * knowledge library and boards; `projects` lists the Workspace and the projects;
   * `settings` replaces the whole window.
   */
  view: State['lastView'] | 'settings'
  guideReturn: 'chat' | 'map' | 'cards' | 'projects'
  showGuide(): void
  leaveGuide(done?: boolean): Promise<void>
  updateGuide(
    change: Partial<AppSettings['guide']>,
    result?: AppSettings['onboarding']
  ): Promise<boolean>
  /** Where Settings returns to. */
  lastView: State['guideReturn'] | 'guide'
  /** Survives leaving Settings, so reopening lands where the user was. */
  settingsTab: SettingsTab
  /** The agent card open on the Agents page, if any; survives leaving Settings like `settingsTab`. */
  settingsAgent: AgentProvider | null
  /** The tab open on the Developer Tools page. */
  settingsDevToolsTab: DevToolsSettingsTab
  /** The project and page shown while `settingsTab` is `project`. */
  settingsProject: { projectId: string; page: ProjectSettingsPage } | null
  github: GitHubAccount
  openArtifacts: OpenArtifactsAccount
  /**
   * The thread on screen: a channel, or one of the user's own threads. Null is General, or a
   * new thread with no message yet while `drafting`.
   */
  threadId: string | null
  /** Whether the home screen is a new thread of the user's own, before its first message. */
  drafting: boolean
  /** Counts requests to put the caret in General's message box. */
  composerFocus: number
  /** The project in focus: a new thread's default, and what the map composer sends to. */
  routerProjectId: string | null
  /** Active sessions and the ones opened last whole, the others without their conversation. */
  sessions: SessionEntry[]
  /** The sessions whose conversations stay, last opened first. */
  keptSessions: string[]
  /** The session whose conversation could not be read when it was last opened. */
  failedSession: string | null
  projects: Project[]
  settings: AppSettings
  connection: CodexConnection
  claude: ClaudeConnection
  cursor: AcpAgentConnection
  antigravity: AcpAgentConnection
  /** Loads the shown device's state; `fresh` also opens its latest thread, as on a switch. */
  initialize(options?: { fresh: boolean }): Promise<void>
  /** Keeps a session's conversation for the panel that shows it, loading it when needed. */
  openSession(sessionId: string): Promise<void>
  event(event: AppEvent): void
  /** Shows a paired device's Router (Remote Router), or this Mac's with null. */
  viewDevice(deviceId: string | null): Promise<void>
  showSettings(tab?: SettingsTab): void
  /** Opens Settings on one agent's tab of the Agents page. */
  showAgentSettings(provider: AgentProvider): void
  /** Opens Settings on one tab of the Developer Tools page. */
  showDevToolsSettings(tab: DevToolsSettingsTab): void
  /** Opens Settings on one project's page, its general page by default. */
  showProjectSettings(projectId: string, page?: ProjectSettingsPage): void
  gitHubSignIn(): Promise<void>
  gitHubConnectCli(): Promise<void>
  gitHubConnectToken(token: string): Promise<void>
  gitHubCancelSignIn(): Promise<void>
  gitHubSignOut(): Promise<void>
  openArtifactsSignIn(server: string): Promise<void>
  openArtifactsConnectKey(server: string, key: string): Promise<void>
  openArtifactsCancelSignIn(): Promise<void>
  openArtifactsSignOut(): Promise<void>
  leaveSettings(): void
  /** Opens the current thread, or a project's latest thread when given one. */
  showChat(projectId?: string): void
  showThread(threadId: string): void
  /**
   * Opens a new thread of the user's own, which exists once its first message is sent. With
   * Threads hidden it opens General's message box instead.
   */
  newThread(projectId?: string): void
  /** Opens General, this device's one conversation. */
  showGeneral(): void
  showMap(): void
  showCards(): void
  /** Lists the Workspace and every project as cards. */
  showProjects(): void
  focusProject(projectId: string | null): void
  clearError(): void
  /** Opens the folder picker. Resolves to the project's id, or null when canceled. */
  pickProject(): Promise<string | null>
  /** The folder new projects go into by default; null when it cannot be read. */
  projectsFolder(): Promise<string | null>
  /** Opens the folder picker for where a new project goes; null when canceled. */
  chooseProjectsFolder(): Promise<string | null>
  /** Where workers run tasks that belong to no project; null when it could not be read. */
  /** The user's home folder, for showing paths as `~/…`. */
  homeFolder(): Promise<string | null>
  /** Opens a folder Settings shows in the file manager; failures become the error toast. */
  revealFolder(target: FolderTarget): Promise<void>
  workspaceFolder(): Promise<string | null>
  /** The single-thread message router's notes folder; null when unavailable. */
  inboxRouterFolder(): Promise<string | null>
  /** Picks and saves another workspace folder; resolves to whether one was saved. */
  selectWorkspaceFolder(): Promise<boolean>
  resetWorkspaceFolder(): Promise<void>
  /** Where mini apps live: the Apps project's folder; null when it could not be read. */
  appsFolder(): Promise<string | null>
  /** Picks another Apps folder and moves the Apps project there; resolves to whether it moved. */
  selectAppsFolder(): Promise<boolean>
  resetAppsFolder(): Promise<void>
  /**
   * Clones or creates a project and opens a new thread in it. Resolves to the
   * failure, for the form to show, or null once the project is open.
   */
  cloneProject(input: CloneProject): Promise<Failure | null>
  createProject(input: CreateProject): Promise<Failure | null>
  /** Saves a project's name and settings; resolves to whether the save went through. */
  saveProject(input: SaveProject): Promise<boolean>
  /** The project repository's branches and remotes; null when it has none or cannot be read. */
  projectGitRefs(projectId: string): Promise<ProjectGitRefs | null>
  toggleSidebar(): void
  /** Opens or closes the right-hand sidebar, keeping the list it last showed. */
  toggleProjects(): void
  /** Opens the right-hand sidebar on whatever it shows, as when a worker opens there. */
  openRightSidebar(): void
  /** Saves the right-hand sidebar's open tabs for the next launch. */
  saveRightTabs(rightTabs: RightTabs): void
  /** Lays out the Notes page as tiles or as rows, and remembers it. */
  setNotesView(view: NotesView): void
  /** Persists the devices the merged thread list and the map show: null for all. */
  setThreadDevices(deviceIds: string[] | null): void
  /** Folds or opens one device's group in the channel list. */
  setChannelGroupFolded(deviceId: string, folded: boolean): void
  /** Clamps and persists one pane's width, typically once a drag ends. */
  setPaneWidth(pane: ResizablePane, width: number): void
  connect(): Promise<void>
  selectExecutable(): Promise<void>
  connectClaude(): Promise<void>
  selectClaudeExecutable(): Promise<void>
  connectCursor(): Promise<void>
  /** Disconnects one agent until the user connects it again. */
  disconnectAgent(provider: AgentProvider): Promise<void>
  selectCursorExecutable(): Promise<void>
  connectAntigravity(): Promise<void>
  selectAntigravityExecutable(): Promise<void>
  /** Resolves true once the settings are saved. */
  saveSettings(settings: AppSettings): Promise<boolean>
  /** Saves the user's name or avatar choice; resolves to whether it was saved. */
  saveProfile(update: ProfileUpdate): Promise<boolean>
  /** Switches the avatar to the GitHub one; resolves to whether it worked. */
  applyGitHubAvatar(): Promise<boolean>
  /** Answers on the device the window shows, or on `device` (null is this Mac) when given. */
  respond(input: RespondRequest, device?: string | null): Promise<void>
}
export const paneWidthKey = {
  sidebar: 'sidebarWidth',
  right: 'rightWidth',
  panel: 'panelWidth'
} as const satisfies Record<ResizablePane, keyof typeof defaultLayoutSettings>
export function clampPaneWidth(pane: ResizablePane, width: number): number {
  const { min, max } = paneWidthBounds[pane]
  return Math.round(Math.min(max, Math.max(min, width)))
}
/** A project id as the Router takes it: the Workspace is a thread with no default project. */
const routerProject = (projectId: string | null): string | null =>
  projectId === WORKSPACE_ID ? null : projectId
/** The most recently active thread in a project or the Workspace, or across all of them. */
function latestThread(routers: Router[], projectId?: string): Router | null {
  const threads = projectId
    ? routers.filter((r) => r.projectId === routerProject(projectId))
    : // A host without General opens on its latest thread, not a channel.
      routers.filter((r) => !r.channel)
  return [...threads].sort(byRecent)[0] ?? null
}
let connectionEvents = 0
let claudeEvents = 0
let cursorEvents = 0
let antigravityEvents = 0
let gitHubEvents = 0
let openArtifactsEvents = 0
export const useAppStore = create<State>((set, get) => {
  async function action<T>(fn: () => Promise<Reply<T>>): Promise<T | undefined> {
    try {
      set({ error: null })
      return unwrap(await fn())
    } catch (error) {
      set({ error: uiFailure(error) })
      return undefined
    }
  }
  /**
   * Notes, automations, pull requests, and Settings belong to this Mac, so
   * opening them while another device's Router is shown switches back first.
   */
  function onThisMac() {
    if (viewingDevice()) void get().viewDevice(null)
  }
  /**
   * Lists a new or existing project and opens a new thread in it. Projects are added on this
   * Mac, so a window showing another device switches back first.
   */
  async function openProject(project: Project) {
    if (viewingDevice()) await get().viewDevice(null)
    set((state) => ({
      projects: [...state.projects.filter((p) => p.id !== project.id), project].sort((a, b) =>
        a.name.localeCompare(b.name)
      ),
      ...(state.view === 'guide'
        ? {}
        : {
            routerProjectId: project.id,
            threadId: null,
            drafting: !state.settings.features.hideThreads,
            view: 'chat' as const
          }),
      error: null
    }))
  }
  async function addProject(fn: () => Promise<Reply<Project>>): Promise<Failure | null> {
    try {
      await openProject(unwrap(await fn()))
      return null
    } catch (error) {
      return uiFailure(error)
    }
  }
  /** Conversations on their way, by device and session, so none is read twice at once. */
  const loading = new Set<string>()
  const loadSession = async (sessionId: string): Promise<void> => {
    const device = viewingDevice()
    const key = `${device ?? ''}:${sessionId}`
    if (loading.has(key)) return
    loading.add(key)
    try {
      // A second read only when the session changed during the first.
      for (let attempt = 0; attempt < 2; attempt++) {
        const reply = await backend()
          .session(sessionId)
          .catch(() => null)
        if (viewingDevice() !== device) return
        if (!reply?.ok) break
        const session = reply.value
        // Gone from the device: its `removed` event says so too.
        if (!session) {
          set((state) => ({ sessions: state.sessions.filter((s) => s.id !== sessionId) }))
          return
        }
        const sessions = placeSession(get().sessions, session)
        if (sessions) {
          if (sessions !== get().sessions) set({ sessions })
          return
        }
      }
      set({ failedSession: sessionId })
    } finally {
      loading.delete(key)
    }
  }
  return {
    loaded: false,
    error: null,
    view: 'chat',
    lastView: 'chat',
    guideReturn: 'projects',
    settingsTab: 'general',
    settingsAgent: null,
    settingsDevToolsTab: 'github',
    settingsProject: null,
    threadId: null,
    drafting: false,
    composerFocus: 0,
    github: { status: 'signed-out', failure: null },
    openArtifacts: { status: 'signed-out', failure: null },
    routerProjectId: null,
    sessions: [],
    keptSessions: [],
    failedSession: null,
    projects: [],
    settings: {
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
    },
    connection: {
      status: 'disconnected',
      executablePath: null,
      version: null,
      account: { kind: 'signed-out' },
      models: [],
      error: null
    },
    claude: {
      status: 'disconnected',
      executablePath: null,
      version: null,
      account: { kind: 'unknown' },
      models: [],
      error: null
    },
    cursor: {
      status: 'disconnected',
      executablePath: null,
      version: null,
      account: { kind: 'unknown' },
      models: [],
      error: null
    },
    antigravity: {
      status: 'disconnected',
      executablePath: null,
      version: null,
      account: { kind: 'unknown' },
      models: [],
      error: null
    },
    initialize: async (options) => {
      const version = connectionEvents
      const claudeVersion = claudeEvents
      const cursorVersion = cursorEvents
      const antigravityVersion = antigravityEvents
      const gitHubVersion = gitHubEvents
      const openArtifactsVersion = openArtifactsEvents
      const device = viewingDevice()
      const fresh = options?.fresh ?? false
      const snapshot = await action(() => backend().snapshot())
      // The user switched devices while this one was loading; the newer load wins.
      if (viewingDevice() !== device) return
      if (!snapshot) {
        // An unreachable device shows nothing rather than the last device's threads.
        if (fresh) {
          set({ loaded: true, projects: [], sessions: [], threadId: null })
        } else set({ loaded: true })
        return
      }
      useRouterStore.getState().hydrate(snapshot.routers, snapshot.workers)
      const latest = latestThread(snapshot.routers)
      // Settings and the GitHub account always stay this Mac's own.
      const own = 'settings' in snapshot ? (snapshot as AppSnapshot) : null
      const { sessions, stale } = mergeSnapshot(
        get().sessions,
        snapshot.sessions,
        get().keptSessions
      )
      set((state) => ({
        loaded: true,
        ...(own?.openGuide && !state.loaded && state.view === 'chat' && !latest
          ? { view: 'guide' as const }
          : {}),
        projects: snapshot.projects,
        settings: own ? own.settings : state.settings,
        // Waits for the first load: a repeated one must not leave a new thread's draft. A
        // device opens on General; one without General, on its latest thread.
        threadId:
          state.loaded && !fresh
            ? state.threadId
            : own || !latest || ('singleThread' in snapshot && snapshot.singleThread)
              ? null
              : latest.id,
        drafting: state.loaded && !fresh ? state.drafting : false,
        routerProjectId:
          (fresh ? null : state.routerProjectId) ??
          latest?.projectId ??
          snapshot.projects[0]?.id ??
          null,
        sessions,
        connection: version === connectionEvents ? snapshot.connection : state.connection,
        claude: claudeVersion === claudeEvents ? snapshot.claude : state.claude,
        cursor: cursorVersion === cursorEvents ? snapshot.cursor : state.cursor,
        // A paired Mac on an older Owlto sends no Antigravity connection.
        antigravity:
          antigravityVersion === antigravityEvents
            ? (snapshot.antigravity ?? state.antigravity)
            : state.antigravity,
        github: own && gitHubVersion === gitHubEvents ? own.github : state.github,
        openArtifacts:
          own?.openArtifacts && openArtifactsVersion === openArtifactsEvents
            ? own.openArtifacts
            : state.openArtifacts
      }))
      // A panel whose conversation could not be read tries again with each snapshot.
      const { failedSession } = get()
      if (failedSession) set({ failedSession: null })
      for (const sessionId of failedSession ? [...stale, failedSession] : stale)
        void loadSession(sessionId)
    },
    openSession: async (sessionId) => {
      const before = get().keptSessions
      const kept = keepSession(before, sessionId)
      set((state) => ({
        keptSessions: kept,
        sessions: releaseSessions(
          state.sessions,
          before.filter((id) => !kept.includes(id))
        ),
        failedSession: null
      }))
      const entry = get().sessions.find((s) => s.id === sessionId)
      if (entry && !isFullSession(entry)) await loadSession(sessionId)
    },
    viewDevice: async (deviceId) => {
      if (viewingDevice() === deviceId) return
      useViewingStore.setState({ deviceId })
      useRouterStore.getState().clearDevice()
      set((state) => ({
        view: state.view === 'map' ? 'map' : 'chat',
        threadId: null,
        drafting: false,
        error: null,
        keptSessions: [],
        failedSession: null
      }))
      await get().initialize({ fresh: true })
    },
    event: (event) => {
      if (event.type === 'connection') {
        connectionEvents++
        set({ connection: event.connection })
        return
      }
      if (event.type === 'claude-connection') {
        claudeEvents++
        set({ claude: event.connection })
        return
      }
      if (event.type === 'cursor-connection') {
        cursorEvents++
        set({ cursor: event.connection })
        return
      }
      if (event.type === 'antigravity-connection') {
        antigravityEvents++
        set({ antigravity: event.connection })
        return
      }
      if (event.type === 'github-account') {
        gitHubEvents++
        set({ github: event.account })
        return
      }
      if (event.type === 'openartifacts-account') {
        openArtifactsEvents++
        set({ openArtifacts: event.account })
        return
      }
      if (event.type === 'initial-router') {
        set(({ settings }) => ({
          settings: {
            ...settings,
            initialRouterPending: false,
            router: { ...settings.router, engine: event.engine, model: null }
          }
        }))
        return
      }
      if (event.type === 'profile') {
        set((state) => ({ settings: { ...state.settings, profile: event.profile } }))
        return
      }
      if (event.type === 'worker-github') {
        useRouterStore.getState().workerGitHub(event.workerId, event.status)
        return
      }
      if (event.type === 'router') {
        useRouterStore.getState().router(event.router)
        return
      }
      if (event.type === 'thread-removed') {
        useRouterStore.getState().removeThread(event.routerId, event.workerIds)
        if (get().threadId === event.routerId) set({ threadId: null, drafting: false })
        return
      }
      if (event.type === 'thread-items') {
        useRouterStore.getState().threadItems(event.routerId, event.items)
        return
      }
      if (event.type === 'worker') {
        useRouterStore.getState().worker(event.worker)
        return
      }
      if (event.type === 'removed') {
        set((state) => ({ sessions: state.sessions.filter((s) => s.id !== event.sessionId) }))
        return
      }
      // This Mac reads its own mode from settings; the fleet keeps each paired device's.
      if (event.type === 'conversation-mode' || event.type === 'assistant') return
      set((state) => ({
        sessions: applySession(state.sessions, event.session, state.keptSessions)
      }))
    },
    gitHubSignIn: async () => {
      await action(() => window.owlto.gitHubSignIn())
    },
    gitHubConnectCli: async () => {
      await action(() => window.owlto.gitHubConnectCli())
    },
    gitHubConnectToken: async (token) => {
      await action(() => window.owlto.gitHubConnectToken(token))
    },
    gitHubCancelSignIn: async () => {
      await action(() => window.owlto.gitHubCancelSignIn())
    },
    gitHubSignOut: async () => {
      await action(() => window.owlto.gitHubSignOut())
    },
    openArtifactsSignIn: async (server) => {
      await action(() => window.owlto.openArtifactsSignIn(server))
    },
    openArtifactsConnectKey: async (server, key) => {
      await action(() => window.owlto.openArtifactsConnectKey({ server, key }))
    },
    openArtifactsCancelSignIn: async () => {
      await action(() => window.owlto.openArtifactsCancelSignIn())
    },
    openArtifactsSignOut: async () => {
      await action(() => window.owlto.openArtifactsSignOut())
    },
    showGuide: () => {
      onThisMac()
      const { view, lastView } = get()
      const previous = view === 'settings' ? lastView : view
      set({
        view: 'guide',
        guideReturn: previous === 'guide' ? get().guideReturn : previous,
        error: null
      })
    },
    leaveGuide: async (done = false) => {
      const { guideReturn, settings, updateGuide } = get()
      // Commit completion before returning so a previously skipped shortcut never flashes.
      if (settings.onboarding !== 'done' && (done || settings.onboarding === 'pending')) {
        if (!(await updateGuide({}, done ? 'done' : 'skipped'))) return
      }
      if (get().view === 'guide') set({ view: guideReturn })
    },
    updateGuide: async (change, result) => {
      const { guide, onboarding } = get().settings
      const saved = await action(() =>
        window.owlto.saveSettings({
          guide: { ...guide, ...change },
          onboarding: result ?? onboarding
        })
      )
      if (saved) set({ settings: saved })
      return Boolean(saved)
    },
    showSettings: (tab) => {
      onThisMac()
      set((state) => ({
        view: 'settings',
        lastView: state.view === 'settings' ? state.lastView : state.view,
        settingsTab: tab ?? state.settingsTab,
        error: null
      }))
    },
    showAgentSettings: (provider) => {
      onThisMac()
      set((state) => ({
        view: 'settings',
        lastView: state.view === 'settings' ? state.lastView : state.view,
        settingsTab: 'agents',
        settingsAgent: provider,
        error: null
      }))
    },
    showDevToolsSettings: (tab) => {
      onThisMac()
      set((state) => ({
        view: 'settings',
        lastView: state.view === 'settings' ? state.lastView : state.view,
        settingsTab: 'devTools',
        settingsDevToolsTab: tab,
        error: null
      }))
    },
    showProjectSettings: (projectId, page = 'general') => {
      onThisMac()
      // The Apps project's settings live under Features → Mini apps.
      const apps = get().projects.some((p) => p.id === projectId && p.fixed === 'apps')
      if (apps) {
        set((state) => ({
          view: 'settings',
          lastView: state.view === 'settings' ? state.lastView : state.view,
          settingsTab: 'features',
          error: null
        }))
        return
      }
      set((state) => ({
        view: 'settings',
        lastView: state.view === 'settings' ? state.lastView : state.view,
        settingsTab: 'project',
        settingsProject: { projectId, page },
        error: null
      }))
    },
    leaveSettings: () => set((state) => ({ view: state.lastView, error: null })),
    showChat: (projectId) => {
      const { view, routerProjectId, threadId } = get()
      const target = projectId === undefined ? routerProjectId : routerProject(projectId)
      const thread = projectId
        ? (latestThread(useRouterStore.getState().routers, projectId)?.id ?? null)
        : threadId
      const show = () =>
        set((state) => ({
          view: 'chat',
          threadId: thread,
          drafting: thread === null && state.drafting,
          routerProjectId: target,
          error: null
        }))
      if (view === 'map') zoomBetweenViews('chat', target, show)
      else show()
    },
    showThread: (threadId) => {
      const router = useRouterStore.getState().routers.find((r) => r.id === threadId)
      set((state) => ({
        view: 'chat',
        // A thread its channel's message router started shows in that channel.
        threadId: router?.channelId ?? threadId,
        drafting: false,
        routerProjectId: router ? router.projectId : state.routerProjectId,
        error: null
      }))
    },
    newThread: (projectId) => {
      if (get().settings.features.hideThreads) return get().showGeneral()
      set((state) => ({
        view: 'chat',
        threadId: null,
        drafting: true,
        routerProjectId: projectId === undefined ? state.routerProjectId : routerProject(projectId),
        error: null
      }))
    },
    showGeneral: () =>
      set((state) => ({
        view: 'chat',
        threadId: null,
        drafting: false,
        composerFocus: state.composerFocus + 1,
        error: null
      })),
    showMap: () => {
      const { view, routerProjectId } = get()
      const show = () => set({ view: 'map', error: null })
      if (view === 'chat') zoomBetweenViews('map', routerProjectId, show)
      else show()
    },
    showCards: () => {
      onThisMac()
      set({ view: 'cards', error: null })
    },
    // Lists every device's projects, so it keeps whichever device the window shows.
    showProjects: () => {
      set({ view: 'projects', error: null })
    },
    focusProject: (projectId) => set({ routerProjectId: routerProject(projectId) }),
    clearError: () => set({ error: null }),
    pickProject: async () => {
      const project = await action(() => window.owlto.pickProject())
      if (!project) return null
      await openProject(project)
      return project.id
    },
    projectsFolder: async () => (await action(() => window.owlto.projectsFolder())) ?? null,
    chooseProjectsFolder: async () =>
      (await action(() => window.owlto.chooseProjectsFolder())) ?? null,
    homeFolder: async () => (await action(() => window.owlto.homeFolder())) ?? null,
    revealFolder: async (target) => {
      await action(() => window.owlto.revealFolder(target))
    },
    workspaceFolder: async () => (await action(() => window.owlto.workspaceFolder())) ?? null,
    inboxRouterFolder: async () => (await action(() => window.owlto.inboxRouterFolder())) ?? null,
    selectWorkspaceFolder: async () => {
      const settings = await action(() => window.owlto.selectWorkspaceFolder())
      if (settings) set({ settings })
      return Boolean(settings)
    },
    resetWorkspaceFolder: async () => {
      const settings = await action(() => window.owlto.resetWorkspaceFolder())
      if (settings) set({ settings })
    },
    appsFolder: async () => (await action(() => window.owlto.appsFolder())) ?? null,
    // Moving the folder changes the Apps project's path, so the projects load again.
    selectAppsFolder: async () => {
      const settings = await action(() => window.owlto.selectAppsFolder())
      if (!settings) return false
      set({ settings })
      await get().initialize()
      return true
    },
    resetAppsFolder: async () => {
      const settings = await action(() => window.owlto.resetAppsFolder())
      if (!settings) return
      set({ settings })
      await get().initialize()
    },
    cloneProject: (input) => addProject(() => window.owlto.cloneProject(input)),
    createProject: (input) => addProject(() => window.owlto.createProject(input)),
    saveProject: async (input) => {
      const project = await action(() => window.owlto.saveProject(input))
      if (!project) return false
      set((state) => ({
        projects: state.projects
          .map((p) => (p.id === project.id ? project : p))
          .sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path))
      }))
      return true
    },
    projectGitRefs: async (projectId) =>
      (await action(() => window.owlto.projectGitRefs(projectId))) ?? null,
    toggleSidebar: () => {
      const { settings, saveSettings } = get()
      void saveSettings({ ...settings, sidebarCollapsed: !settings.sidebarCollapsed })
    },
    openRightSidebar: () => {
      const { settings, saveSettings } = get()
      if (settings.layout.projectsOpen) return
      const layout = { ...settings.layout, projectsOpen: true }
      set({ settings: { ...settings, layout } })
      void saveSettings({ ...settings, layout })
    },
    toggleProjects: () => {
      const { settings, saveSettings } = get()
      const layout = { ...settings.layout, projectsOpen: !settings.layout.projectsOpen }
      // Applied before the save resolves, so the title bar button answers at once.
      set({ settings: { ...settings, layout } })
      void saveSettings({ ...settings, layout })
    },
    saveRightTabs: (rightTabs) => {
      const { settings, saveSettings } = get()
      if (JSON.stringify(settings.layout.rightTabs) === JSON.stringify(rightTabs)) return
      const layout = { ...settings.layout, rightTabs }
      set({ settings: { ...settings, layout } })
      void saveSettings({ ...settings, layout })
    },
    setNotesView: (notesView) => {
      const { settings, saveSettings } = get()
      if (settings.layout.notesView === notesView) return
      const layout = { ...settings.layout, notesView }
      set({ settings: { ...settings, layout } })
      void saveSettings({ ...settings, layout })
    },
    setThreadDevices: (deviceIds) => {
      const { settings, saveSettings } = get()
      const threadDevices = deviceIds?.length ? [...new Set(deviceIds)].sort() : null
      if (JSON.stringify(settings.layout.threadDevices) === JSON.stringify(threadDevices)) return
      const layout = { ...settings.layout, threadDevices }
      set({ settings: { ...settings, layout } })
      void saveSettings({ ...settings, layout })
    },
    setChannelGroupFolded: (deviceId, folded) => {
      const { settings, saveSettings } = get()
      if (settings.layout.channelGroups[deviceId] === folded) return
      const layout = {
        ...settings.layout,
        channelGroups: { ...settings.layout.channelGroups, [deviceId]: folded }
      }
      set({ settings: { ...settings, layout } })
      void saveSettings({ ...settings, layout })
    },
    setPaneWidth: (pane, width) => {
      const { settings, saveSettings } = get()
      const clamped = clampPaneWidth(pane, width)
      // The default is saved as null, so a pane left at it follows later default changes.
      const next = clamped === paneWidthBounds[pane].initial ? null : clamped
      const key = paneWidthKey[pane]
      if (settings.layout[key] === next) return
      const layout = { ...settings.layout, [key]: next }
      // Held locally first, so a released pane doesn't jump back while the save is in flight.
      set({ settings: { ...settings, layout } })
      void saveSettings({ ...settings, layout })
    },
    connect: async () => {
      const connection = await action(() => window.owlto.connect())
      if (connection) set({ connection })
    },
    selectExecutable: async () => {
      const connection = await action(() => window.owlto.selectExecutable())
      if (connection) {
        set({ connection })
        await get().initialize()
      }
    },
    connectClaude: async () => {
      const claude = await action(() => window.owlto.connectClaude())
      if (claude) set({ claude })
    },
    selectClaudeExecutable: async () => {
      const claude = await action(() => window.owlto.selectClaudeExecutable())
      if (claude) {
        set({ claude })
        await get().initialize()
      }
    },
    connectCursor: async () => {
      const cursor = await action(() => window.owlto.connectCursor())
      if (cursor) set({ cursor })
    },
    disconnectAgent: async (provider) => {
      // The agent's connection event, sent before this reply, updates its state.
      await action(() => window.owlto.disconnectAgent(provider))
    },
    selectCursorExecutable: async () => {
      const cursor = await action(() => window.owlto.selectCursorExecutable())
      if (cursor) {
        set({ cursor })
        await get().initialize()
      }
    },
    connectAntigravity: async () => {
      const antigravity = await action(() => window.owlto.connectAntigravity())
      if (antigravity) set({ antigravity })
    },
    selectAntigravityExecutable: async () => {
      const antigravity = await action(() => window.owlto.selectAntigravityExecutable())
      if (antigravity) {
        set({ antigravity })
        await get().initialize()
      }
    },
    saveSettings: async (settings) => {
      const saved = await action(() =>
        window.owlto.saveSettings({
          agents: settings.agents,
          theme: settings.theme,
          skin: settings.skin,
          language: settings.language,
          sendKey: settings.sendKey,
          appLogo: settings.appLogo,
          sidebarCollapsed: settings.sidebarCollapsed,
          // An unrelated save in flight during the first connection must not restore the factory default.
          ...(settings.router === get().settings.router ? {} : { router: settings.router }),
          memory: settings.memory,
          miniapps: settings.miniapps,
          titles: settings.titles,
          layout: settings.layout,
          experiments: settings.experiments,
          features: settings.features,
          updateChannel: settings.updateChannel,
          pullRequestFollowUps: settings.pullRequestFollowUps,
          requestNotifications: settings.requestNotifications,
          usageData: settings.usageData,
          openInApp: settings.openInApp,
          browser: settings.browser,
          simulator: settings.simulator,
          deviceIcons: settings.deviceIcons,
          device: settings.device,
          agentTiers: settings.agentTiers
        })
      )
      if (saved) set({ settings: saved })
      return Boolean(saved)
    },
    saveProfile: async (update) => {
      const saved = await action(() => window.owlto.saveProfile(update))
      if (saved) set({ settings: saved })
      return Boolean(saved)
    },
    applyGitHubAvatar: async () => {
      const saved = await action(() => window.owlto.applyGitHubAvatar())
      if (saved) set({ settings: saved })
      return Boolean(saved)
    },
    respond: async (input, device) => {
      const target = device === undefined ? backend() : backendFor(device)
      await action(() => target.respond(input))
    }
  }
})
