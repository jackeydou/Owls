import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createSdkMcpServer, query } from '@anthropic-ai/claude-agent-sdk/core'
import { is } from '@electron-toolkit/utils'
import { AcpAgentService } from '@owlto/sdk/core/acp/service.js'
import { analyticsBuildConfig } from '@owlto/sdk/core/analytics/build-config.js'
import { loadIdentity, saveIdentity } from '@owlto/sdk/core/analytics/identity.js'
import { posthogSink } from '@owlto/sdk/core/analytics/posthog.js'
import { Analytics } from '@owlto/sdk/core/analytics/service.js'
import { antigravityAgent } from '@owlto/sdk/core/antigravity/agent.js'
import { WorkerAttention } from '@owlto/sdk/core/app/attention.js'
import { OwltoError, toFailure } from '@owlto/sdk/core/app/errors.js'
import { FaviconService } from '@owlto/sdk/core/app/favicons.js'
import { OwltoHost } from '@owlto/sdk/core/app/host.js'
import { UserProfile } from '@owlto/sdk/core/app/profile.js'
import {
  SANDBOXED_SCHEMES,
  sandboxedNavigationAllowed,
  sandboxedNotFound
} from '@owlto/sdk/core/app/sandboxed-files.js'
import { adoptLoginShellPath } from '@owlto/sdk/core/app/shell-path.js'
import { withInitialRouter } from '@owlto/sdk/core/app/startup-guide.js'
import { OwltoStore } from '@owlto/sdk/core/app/store.js'
import { safeText } from '@owlto/sdk/core/app/values.js'
import { WINDOW_STATE_FILENAME } from '@owlto/sdk/core/app/window-state.js'
import { realWorkspace } from '@owlto/sdk/core/app/workspace-folders.js'
import { registerAppStoreIpc } from '@owlto/sdk/core/app-store/ipc.js'
import { AppStoreService } from '@owlto/sdk/core/app-store/service.js'
import { AscAccountStore } from '@owlto/sdk/core/app-store/store.js'
import { AppStoreWatcher } from '@owlto/sdk/core/app-store/watcher.js'
import { AgentPullRequests } from '@owlto/sdk/core/automations/agent-pull-requests.js'
import { PullRequestWatcher } from '@owlto/sdk/core/automations/pull-request-events.js'
import { AutomationService } from '@owlto/sdk/core/automations/service.js'
import { AutomationStore } from '@owlto/sdk/core/automations/store.js'
import { CdpGate } from '@owlto/sdk/core/browser/cdp-gate.js'
import { createICloudAccess } from '@owlto/sdk/core/cards/icloud.js'
import { CardService } from '@owlto/sdk/core/cards/service.js'
import { NotesStorageService } from '@owlto/sdk/core/cards/storage.js'
import { CardStore } from '@owlto/sdk/core/cards/store.js'
import { ClaudeService } from '@owlto/sdk/core/claude/service.js'
import { CodexService } from '@owlto/sdk/core/codex/service.js'
import { cursorAgent } from '@owlto/sdk/core/cursor/agent.js'
import { GitHubAuth } from '@owlto/sdk/core/github/auth.js'
import { fetchGitHubAvatar } from '@owlto/sdk/core/github/avatar.js'
import { FeedbackSender } from '@owlto/sdk/core/github/feedback.js'
import { DreamingRunner } from '@owlto/sdk/core/memory/dreaming.js'
import { MemoryService } from '@owlto/sdk/core/memory/service.js'
import { MemoryStore } from '@owlto/sdk/core/memory/store.js'
import { MemorySweeper } from '@owlto/sdk/core/memory/sweep.js'
import { DreamingTriggers } from '@owlto/sdk/core/memory/triggers.js'
import {
  MINIAPP_AI_INSTRUCTIONS,
  MINIAPP_AI_PROMPT_VERSION,
  MiniappAi
} from '@owlto/sdk/core/miniapps/ai.js'
import { MiniappService } from '@owlto/sdk/core/miniapps/service.js'
import { MiniappSharing } from '@owlto/sdk/core/miniapps/sharing.js'
import { MiniappSkillInstaller } from '@owlto/sdk/core/miniapps/skill.js'
import { MiniappStore } from '@owlto/sdk/core/miniapps/store.js'
import { DeviceDirectoryCache } from '@owlto/sdk/core/remote/device-directory.js'
import { connectFrames } from '@owlto/sdk/core/remote/frames.js'
import { remoteHostApi } from '@owlto/sdk/core/remote/host-api.js'
import { registerRemoteIpc } from '@owlto/sdk/core/remote/ipc.js'
import { PeerService } from '@owlto/sdk/core/remote/peer-service.js'
import { PeerStore } from '@owlto/sdk/core/remote/peer-store.js'
import { dialRelay, dropRelayItem, lookupRendezvous } from '@owlto/sdk/core/remote/relay.js'
import { tcpListen } from '@owlto/sdk/core/remote/server.js'
import { RemoteService } from '@owlto/sdk/core/remote/service.js'
import { RemoteStore } from '@owlto/sdk/core/remote/store.js'
import { RouterCredentials, type SecretCipher } from '@owlto/sdk/core/router/credentials.js'
import { CodexRouterServer } from '@owlto/sdk/core/router/engines/codex.js'
import {
  defaultEngineFactory,
  dreamingEngineFactory,
  type EngineDeps,
  ephemeralEngineFactory
} from '@owlto/sdk/core/router/engines/factory.js'
import { RouterService } from '@owlto/sdk/core/router/service.js'
import { RouterStore } from '@owlto/sdk/core/router/store.js'
import { PREVIEW_SCHEME, TaskArtifacts } from '@owlto/sdk/core/router/task-artifacts.js'
import {
  THREAD_TITLE_INSTRUCTIONS,
  THREAD_TITLE_PROMPT_VERSION,
  ThreadTitler
} from '@owlto/sdk/core/router/thread-titles.js'
import { RouterToolServer } from '@owlto/sdk/core/router/tool-server.js'
import { WorkerGitHub } from '@owlto/sdk/core/router/worker-github.js'
import { activeWorker } from '@owlto/sdk/core/router/workers.js'
import { GitWorkspaces } from '@owlto/sdk/core/router/worktrees.js'
import type { SimulatorService } from '@owlto/sdk/core/simulator/service.js'
import { UsageLedger } from '@owlto/sdk/core/usage/ledger.js'
import type { AcpAgentConnection, AppEvent, ClaudeConnection } from '@owlto/sdk/shared/app.js'
import { DEVICE_LIST_LIMIT, DEVICE_TEXT_LIMIT } from '@owlto/sdk/shared/devices.js'
import { FAVICON_SCHEME } from '@owlto/sdk/shared/favicons.js'
import { dreamingProvider } from '@owlto/sdk/shared/memory.js'
import {
  MINIAPP_APPEARANCE_CHANNEL,
  MINIAPP_SCHEME,
  miniappAppearance
} from '@owlto/sdk/shared/miniapps.js'
import { NOTE_ASSET_SCHEME } from '@owlto/sdk/shared/note-directives.js'
import type { RemoteEvent, RemoteEventEnvelope, RemoteOverview } from '@owlto/sdk/shared/remote.js'
import {
  remoteRouterAvailable,
  type UpdateChannel,
  type UpdateSnapshot
} from '@owlto/sdk/shared/updates.js'
import type { UsageEntry } from '@owlto/sdk/shared/usage-stats.js'
import {
  app,
  BrowserWindow,
  dialog,
  Notification,
  nativeTheme,
  powerMonitor,
  powerSaveBlocker,
  protocol,
  safeStorage,
  session,
  shell
} from 'electron'
import { electronAppStoreNotices } from '../app-store/electron.js'
import { registerBrowserIpc } from '../browser/ipc.js'
import { BrowserManager } from '../browser/manager.js'
import { BrowserHost } from '../browser/runner.js'
import { DEBUG_APP_NAME, isDebugPackage, RELAY_URL, REMOTE_ROUTER_BUILT } from '../build-flavor.js'
import { registerNotesStorageIpc } from '../cards/storage-ipc.js'
import { configureDevAppInstanceProfile } from '../dev-app-instance.js'
import { MiniappWindows } from '../miniapps/app-windows.js'
import { MiniappBridge } from '../miniapps/bridge.js'
import { MiniappHotkeys } from '../miniapps/hotkeys.js'
import { registerMiniappsIpc } from '../miniapps/ipc.js'
import { miniappOpener } from '../miniapps/open.js'
import { MiniappPanels } from '../miniapps/panels.js'
import { electronMiniappResources, esbuildBinary, miniappResource } from '../miniapps/resources.js'
import { MiniappSystem } from '../miniapps/system.js'
import {
  analyticsIdentityPath,
  attachmentsHome,
  browserHome,
  faviconsHome,
  getDataRoot,
  memoryDreamingHome,
  miniappAiHome,
  miniappsHome,
  notesHome,
  projectsHome,
  routerThreadHome,
  simulatorHome,
  taskArtifactsHome,
  threadTitlesHome,
  workerWorktreesRoot,
  workspaceHome
} from '../owlto-paths.js'
import { createSimulator } from '../simulator/electron.js'
import type { SimulatorHostClient } from '../simulator/host-client.js'
import { registerSimulatorIpc } from '../simulator/ipc.js'
import { AppUpdater } from '../updates/updater.js'
import { applyAppLogo } from './app-logo.js'
import { electronAttention } from './attention-electron.js'
import { electronFaviconGet } from './favicons-electron.js'
import { registerIpc } from './ipc.js'
import { applyAppMenu, type MenuDeps } from './menu.js'
import { guardNoteNetwork } from './sandboxed-network.js'
import { initialWindowState, rememberWindowState } from './window-state-electron.js'

/** How feedback names the operating system; `process.getSystemVersion()` adds the version. */
const SYSTEM_NAMES: Partial<Record<NodeJS.Platform, string>> = {
  darwin: 'macOS',
  win32: 'Windows',
  linux: 'Linux'
}

const profile = configureDevAppInstanceProfile()
if (!profile && isDebugPackage()) {
  // The app name also names the userData folder and the "<name> Safe Storage" keychain item,
  // so a debug package must not share them with the released Owlto.
  app.setPath('userData', join(app.getPath('appData'), DEBUG_APP_NAME))
}
app.setName(profile ? `Owlto — ${profile.name}` : isDebugPackage() ? DEBUG_APP_NAME : 'Owlto')
let window: BrowserWindow | null = null
let service: OwltoHost | null = null
let router: RouterService | null = null
// Task previews load in a sandboxed iframe from their own scheme. `standard` resolves their
// relative links per worker host; `secure` and `corsEnabled` let module scripts load.
protocol.registerSchemesAsPrivileged([
  ...SANDBOXED_SCHEMES.map((scheme) => ({
    scheme,
    privileges: { standard: true, secure: true, corsEnabled: true }
  })),
  // Site icons are plain images: `standard` gives their URLs a host, nothing more.
  { scheme: FAVICON_SCHEME, privileges: { standard: true, secure: true } }
])
let triggers: DreamingTriggers | null = null
let updater: AppUpdater | null = null
/** Notifies the user when a worker waits on them while Owlto is in the background. */
let attention: WorkerAttention | null = null
let browser: BrowserHost | null = null
/** Owlto's browser tabs, shown in the right sidebar's Browser panel. */
let browserTabs: BrowserManager | null = null
let browserGate: CdpGate | null = null
/** The iOS Simulator panel's devices, and the utility process that captures them. */
let simulator: SimulatorService | null = null
let appStoreWatcher: AppStoreWatcher | null = null
let simulatorHost: SimulatorHostClient | null = null
let remote: RemoteService | null = null
let peers: PeerService | null = null
let devices: DeviceDirectoryCache | null = null
let remoteStarted = false

/**
 * Starts Remote Router once it is available: at launch, or when the user moves to the beta
 * channel. Moving back to stable keeps it running until the next launch.
 */
function startRemote(channel: UpdateChannel | null): void {
  if (remoteStarted || !remote || !remoteRouterAvailable(REMOTE_ROUTER_BUILT, channel)) return
  remoteStarted = true
  remote.start()
  peers?.settingsChanged()
  // Sleep drops every connection; reconnect at once on wake instead of after the backoff.
  powerMonitor.on('resume', () => remote?.wake())
  powerMonitor.on('on-ac', () => remote?.powerChanged())
  powerMonitor.on('on-battery', () => remote?.powerChanged())
}
/** Anonymous usage analytics; null in every build but a release build with a PostHog key. */
let analytics: Analytics | null = null
/** Quitting waits once for queued analytics events, then quits for real. */
let analyticsFlushed = false
/** How long quitting waits for queued analytics events. */
const ANALYTICS_QUIT_TIMEOUT_MS = 1500
/** The Router's own Codex app-server; started only when the Codex engine runs. */
const codexRouter = new CodexRouterServer()
/** Serves the Router tools to Cursor and Antigravity engines; listens only once one runs. */
const routerTools = new RouterToolServer()
let quitApproved = false
let quitPrompt = false
/** Mini apps' windows, one per open app. */
const miniappWindows = new MiniappWindows()
/** Mini apps' system calls: the app the user was in, its selection, writing into it. */
const miniappSystem = new MiniappSystem()
/** Mini apps' floating panels, one per app that declares one, kept once made. */
const miniappPanels = new MiniappPanels()
/** The global hotkeys users give mini apps; registered while Mini apps are on. */
let miniappHotkeys: MiniappHotkeys | null = null

function migrationsFolder(): string {
  const candidates = [
    join(process.resourcesPath, 'migrations'),
    join(app.getAppPath(), '../../packages/owlto-sdk/migrations'),
    join(__dirname, '../../../../packages/owlto-sdk/migrations')
  ]
  const path = candidates.find((p) => existsSync(join(p, 'meta/_journal.json')))
  if (!path) throw new Error('The Codex database migrations are missing from this installation.')
  return path
}
function emit(event: AppEvent): void {
  router?.observe(event)
  triggers?.observe(event)
  attention?.observe(event)
  analytics?.observe(event)
  remote?.observe(event)
  browserTabs?.observe(event)
  if (window && !window.isDestroyed()) window.webContents.send('owlto:event', event)
}
function remoteChanged(overview: RemoteOverview): void {
  if (window && !window.isDestroyed()) window.webContents.send('owlto:remote-changed', overview)
}
function remoteEvent(deviceId: string, event: RemoteEvent): void {
  const envelope: RemoteEventEnvelope = { deviceId, event }
  if (window && !window.isDestroyed()) window.webContents.send('owlto:remote-event', envelope)
}
function memoryChanged(): void {
  if (window && !window.isDestroyed()) window.webContents.send('owlto:memory-changed')
}
function automationsChanged(): void {
  if (window && !window.isDestroyed()) window.webContents.send('owlto:automations-changed')
}
function cardsChanged(): void {
  if (window && !window.isDestroyed()) window.webContents.send('owlto:cards-changed')
}
function updatesChanged(snapshot: UpdateSnapshot): void {
  if (window && !window.isDestroyed()) window.webContents.send('owlto:updates-changed', snapshot)
}
/** Resolves true when the user chooses to stop running tasks and quit. */
async function askToStopTasks(): Promise<boolean> {
  const chinese = service?.snapshot().settings.language === 'zh-CN'
  const result = await dialog.showMessageBox({
    type: 'question',
    message: chinese ? '仍有任务正在运行' : 'Tasks are still running',
    detail: chinese ? '退出会中断当前任务。' : 'Quitting will interrupt the current tasks.',
    buttons: chinese ? ['继续工作', '停止并退出'] : ['Keep working', 'Stop and quit'],
    defaultId: 0,
    cancelId: 0
  })
  return result.response === 1
}
/**
 * Secrets use the OS keychain through async safeStorage, which also decrypts data
 * written by the old sync `encryptString`; a plain-text fallback is refused.
 */
const safeStorageCipher: SecretCipher = {
  unavailable: async () =>
    !(await safeStorage.isAsyncEncryptionAvailable())
      ? 'Secure storage is not available on this system.'
      : process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text'
        ? 'Secure storage is using a plain-text fallback on this system.'
        : null,
  encrypt: async (plain) => (await safeStorage.encryptStringAsync(plain)).toString('base64'),
  decrypt: async (encoded) => {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(
      Buffer.from(encoded, 'base64')
    )
    return { plain: result, stale: shouldReEncrypt }
  }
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
/** The size un-maximizing returns to when no size was saved yet. */
const DEFAULT_WINDOW_SIZE = { width: 1280, height: 860 }
const MIN_WINDOW_SIZE = { width: 820, height: 620 }
function createWindow(): void {
  const statePath = join(getDataRoot(), WINDOW_STATE_FILENAME)
  const initial = initialWindowState(statePath, DEFAULT_WINDOW_SIZE, MIN_WINDOW_SIZE)
  window = new BrowserWindow({
    ...initial.bounds,
    minWidth: MIN_WINDOW_SIZE.width,
    minHeight: MIN_WINDOW_SIZE.height,
    show: false,
    backgroundColor: '#181818',
    title: app.getName(),
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 18, y: 15 } }
      : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  if (service) applyAppLogo(service.snapshot().settings.appLogo, window)
  window.once('ready-to-show', () => {
    if (initial.maximized) window?.maximize()
    window?.show()
  })
  rememberWindowState(window, statePath)
  browserTabs?.attachWindow(window)
  // Keep the native profile name when the renderer loads its generic HTML title.
  window.on('page-title-updated', (event) => event.preventDefault())
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event) => {
    // Vite reloads the page after an edit it cannot hot update.
    if (is.dev && event.url === window?.webContents.getURL()) return
    event.preventDefault()
  })
  // A task preview's or note page's iframe stays on its own files: no web pages, no `file:`.
  window.webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame) return
    const main = window?.webContents.mainFrame
    const allowed = sandboxedNavigationAllowed({
      current: event.frame?.url ?? '',
      target: event.url,
      fromApp: Boolean(
        main &&
          event.initiator?.routingId === main.routingId &&
          event.initiator.processId === main.processId
      )
    })
    if (!allowed) event.preventDefault()
  })
  window.on('closed', () => {
    window = null
  })
  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else void window.loadFile(join(__dirname, '../renderer/index.html'))
}
void app
  .whenReady()
  .then(() => {
    // Read in the background while the window opens; agents connect once it settles.
    const shellPath = adoptLoginShellPath()
    const root = getDataRoot()
    mkdirSync(root, { recursive: true })
    const database = join(root, 'owlto.db')
    // Older releases left onboarding pending even on Macs with years of history.
    const firstRun = !existsSync(database)
    const store = new OwltoStore(database, migrationsFolder())
    if (firstRun) store.saveSettings({ ...store.settings(), initialRouterPending: true })
    const emitAgent = withInitialRouter(store, emit)
    const analyticsConfig = analyticsBuildConfig()
    if (analyticsConfig) {
      const identityPath = analyticsIdentityPath(root)
      analytics = new Analytics({
        sink: posthogSink(analyticsConfig),
        settings: () => store.settings(),
        loadIdentity: () => loadIdentity(identityPath),
        saveIdentity: (identity) => saveIdentity(identityPath, identity),
        context: {
          appVersion: app.getVersion(),
          os: SYSTEM_NAMES[process.platform] ?? process.platform,
          osVersion: process.getSystemVersion(),
          arch: process.arch
        }
      })
    }
    const claude = new ClaudeService(store, emitAgent, { query, createSdkMcpServer })
    const cursor = new AcpAgentService(store, emitAgent, cursorAgent)
    const antigravity = new AcpAgentService(store, emitAgent, antigravityAgent)
    service = new OwltoHost(
      new CodexService(store, emitAgent),
      claude,
      cursor,
      antigravity,
      routerThreadHome(root),
      projectsHome(root),
      workspaceHome(root),
      attachmentsHome(root)
    )
    claude.setWorkspaceFolder(() => service?.workspaceFolder() ?? workspaceHome(root))
    const notesHost = service
    // Agents may read the notes folder only while Notes are on.
    let notesFolder: string | null = null
    const readableNotes = () => (notesHost.snapshot().settings.features.notes ? notesFolder : null)
    const notesStorage = new NotesStorageService({
      localFolder: notesHome(root),
      icloud: createICloudAccess(),
      location: () => notesHost.snapshot().settings.notesLocation,
      saveLocation: (notesLocation) => {
        notesHost.saveSettings({ ...notesHost.snapshot().settings, notesLocation })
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
    service.attachUsage(usage)
    const recordUsage = (entry: UsageEntry) => usage.record(entry)
    const routerStore = new RouterStore(store)
    const credentials = new RouterCredentials(routerStore, safeStorageCipher)
    const engineDeps: EngineDeps = {
      credentials,
      claude: {
        sdk: { query, createSdkMcpServer },
        connection: () => service?.claudeConnection() ?? closedClaude
      },
      codex: {
        server: codexRouter,
        connection: () =>
          service?.codexConnection() ?? { ...closedClaude, account: { kind: 'signed-out' } }
      },
      acp: {
        agents: {
          cursor: {
            agent: cursorAgent,
            connection: () => service?.cursorConnection() ?? closedAcp
          },
          antigravity: {
            agent: antigravityAgent,
            connection: () => service?.antigravityConnection() ?? closedAcp
          }
        },
        tools: routerTools
      }
    }
    const settings = () => store.settings()
    const projects = () => store.projects()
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
    router = new RouterService(
      routerStore,
      credentials,
      store,
      service.workerHost(),
      emit,
      defaultEngineFactory(engineDeps),
      new GitWorkspaces(workerWorktreesRoot(root)),
      memory,
      recordUsage,
      automations
    )
    service.attachRouter(router)
    router.attachTitles(
      new ThreadTitler({
        engine: ephemeralEngineFactory(
          {
            ...engineDeps,
            cwd: () => {
              const home = threadTitlesHome(root)
              mkdirSync(home, { recursive: true })
              return home
            }
          },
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
    const previewRouter = router
    previewRouter.attachArtifacts(new TaskArtifacts(root, taskArtifactsHome(root)))
    protocol.handle(PREVIEW_SCHEME, (request) => previewRouter.servePreview(request))
    const browserDownloads = () =>
      settings().browserDownloadsPath ?? join(browserHome(), 'downloads')
    const tabs = new BrowserManager({
      home: () => browserHome(),
      downloadsRoot: browserDownloads,
      settings: () => settings().browser,
      needs: (key, need) => {
        const worker = router?.worker(key)
        if (worker) attention?.browserNeed(worker.sessionId, worker.provider, need)
      },
      owner: (key) => {
        const worker = router?.worker(key)
        if (!worker || worker.status === 'removed') return null
        return { provider: worker.provider, title: worker.title ?? worker.goal.split('\n')[0] }
      },
      changed: (snapshot) => {
        if (window && !window.isDestroyed())
          window.webContents.send('owlto:browser-changed', snapshot)
      }
    })
    const gate = new CdpGate(tabs)
    tabs.attachGate(gate)
    browserTabs = tabs
    browserGate = gate
    browser = new BrowserHost({
      entry: join(__dirname, 'browser/host.js'),
      endpoint: (key) => gate.endpoint(key),
      waitForAgent: (key, timeoutMs) => tabs.waitForAgent(key, timeoutMs),
      beginRun: (key) => tabs.beginRun(key),
      shotsDir: () => join(browserHome(), 'screenshots'),
      handoff: (key, reason, timeoutMs) => tabs.handoff(key, reason, timeoutMs),
      takeDownloads: (key) => tabs.takeDownloads(key)
    })
    router.attachBrowser(browser)
    const sim = createSimulator({
      entry: join(__dirname, 'simulator/host.js'),
      settings: () => settings().simulator,
      worker: (key) => {
        const worker = router?.worker(key)
        if (!worker || worker.status === 'removed') return null
        return {
          provider: worker.provider,
          title: worker.title ?? worker.goal.split('\n')[0] ?? '',
          permission: worker.permission
        }
      },
      needs: (key, need) => {
        const worker = router?.worker(key)
        if (worker) attention?.simulatorNeed(worker.sessionId, worker.provider, need)
      },
      shotsDir: () => join(simulatorHome(), 'screenshots'),
      changed: (snapshot) => {
        if (window && !window.isDestroyed())
          window.webContents.send('owlto:simulator-changed', snapshot)
      }
    })
    simulator = sim.service
    simulatorHost = sim.host
    router.attachSimulator(sim.service)
    attention = new WorkerAttention(
      electronAttention({
        settings,
        remote: (notice) =>
          void remote?.notifyClients({
            title: notice.title,
            subtitle: notice.subtitle,
            body: notice.body,
            routerId: notice.target.routerId,
            workerId: notice.target.workerId
          }),
        worker: (sessionId) => {
          const worker = router?.workerForSession(sessionId)
          if (!worker || worker.status === 'removed') return null
          return {
            id: worker.id,
            routerId: worker.routerId,
            title: worker.title ?? worker.goal.split('\n')[0] ?? ''
          }
        },
        window: () => {
          if (!window) createWindow()
          return window
        }
      }),
      service.snapshot().sessions
    )
    service.attachAutomations(automations)
    const dreaming = new DreamingRunner({
      memory,
      threads: () => router?.snapshot().routers ?? [],
      items: (id) => routerStore.items(id),
      reports: (id, after) => routerStore.eventsAfter(id, after, 'worker_report'),
      worker: (id) => router?.worker(id),
      sessionItems: (id) => service?.sessionItems(id) ?? [],
      projects,
      settings,
      engine: dreamingEngineFactory({
        ...engineDeps,
        cwd: () => {
          const home = memoryDreamingHome(root)
          mkdirSync(home, { recursive: true })
          return home
        }
      }),
      changed: memoryChanged,
      recordUsage
    })
    triggers = new DreamingTriggers({
      threads: () => router?.snapshot().routers ?? [],
      workers: () => router?.snapshot().workers ?? [],
      schedule: (id) => dreaming.schedule(id)
    })
    const sweeper = new MemorySweeper({ sweep: () => memory.sweep() })
    service.attachMemory({ service: memory, dreaming, triggers, sweeper })
    const cards = new CardService({
      store: new CardStore(store, notesStorage.startFolder()),
      projects,
      content: (source) => {
        if (!router) throw new OwltoError('router_unavailable', 'Threads are not available.')
        return router.contentOf(source)
      },
      changed: cardsChanged,
      trash: (path) => shell.trashItem(path)
    })
    service.attachCards(cards)
    router.attachNotes(cards)
    protocol.handle(NOTE_ASSET_SCHEME, (request) => cards.serveAsset(request))
    const favicons = new FaviconService({ dir: faviconsHome(root), get: electronFaviconGet })
    protocol.handle(FAVICON_SCHEME, (request) => favicons.serve(request))
    try {
      service.attachApps(miniappsHome(root))
    } catch (error) {
      console.warn('[apps] could not prepare the Apps project:', (error as Error).message)
    }
    const appsHost = service
    const miniappStore = new MiniappStore(store.db)
    const currentMiniappAppearance = () =>
      miniappAppearance(settings(), nativeTheme.shouldUseDarkColors)
    // Open app windows and panels follow Owlto's theme and language as they change.
    const sendMiniappAppearance = () => {
      const appearance = currentMiniappAppearance()
      miniappPanels.setTheme(appearance.theme)
      for (const contents of [...miniappWindows.contents(), ...miniappPanels.contents()])
        contents.send(MINIAPP_APPEARANCE_CHANNEL, appearance)
    }
    miniappPanels.setTheme(currentMiniappAppearance().theme)
    nativeTheme.on('updated', sendMiniappAppearance)
    const miniapps = new MiniappService(
      () => appsHost.appsFolder(),
      (appId) => {
        miniappWindows.appBuilt(appId)
        miniappPanels.appBuilt(appId)
      },
      () => {
        if (window && !window.isDestroyed()) window.webContents.send('owlto:miniapps-changed')
      },
      (appId) => miniappStore.settings(appId).hosts,
      currentMiniappAppearance,
      electronMiniappResources
    )
    protocol.handle(MINIAPP_SCHEME, (request) =>
      appsHost.miniappsEnabled() ? miniapps.serve(request) : sandboxedNotFound()
    )
    router.attachMiniapps(miniapps, join(miniappResource('miniapp-skill'), 'SKILL.md'))
    const miniappAiFolder = () => {
      const home = miniappAiHome(root)
      mkdirSync(home, { recursive: true })
      return home
    }
    const miniappBridge = new MiniappBridge(
      miniappStore,
      new MiniappAi({
        engine: ephemeralEngineFactory(
          { ...engineDeps, cwd: miniappAiFolder },
          {
            instructions: MINIAPP_AI_INSTRUCTIONS,
            promptVersion: MINIAPP_AI_PROMPT_VERSION,
            tag: 'miniapp'
          }
        ),
        // The app's own choice, or the Apps project's agent and model.
        choice: (appId) => {
          const own = miniappStore.settings(appId)
          if (own.aiProvider) return { provider: own.aiProvider, model: own.aiModel }
          const { miniapps, router } = settings()
          const provider = dreamingProvider(miniapps.aiProvider, router.engine)
          const model = provider === 'claude-code' ? miniapps.aiClaudeModel : miniapps.aiCodexModel
          return { provider, model }
        },
        limits: (appId) => miniappStore.settings(appId),
        log: miniappStore,
        scratch: () => join(miniappAiFolder(), 'images'),
        recordUsage
      }),
      (appId) => {
        const read = miniapps.readManifest(appId)
        return read.ok ? read.manifest.permissions : []
      },
      miniappSystem
    )
    // Note pages may reach the web, never this machine or the local network.
    guardNoteNetwork(session.defaultSession)
    cards.watch()
    void notesStorage.start(cards).catch((error: Error) => {
      console.warn('[notes] could not check iCloud:', error.message)
    })
    const host = service
    const profile = new UserProfile({
      settings: () => host.snapshot().settings,
      save: (settings) => host.saveSettings(settings),
      gitHubToken: () => github.token(),
      fetchAvatar: (token) => fetchGitHubAvatar(token),
      changed: (value) => emit({ type: 'profile', profile: value })
    })
    service.attachProfile(profile)
    const github: GitHubAuth = new GitHubAuth(routerStore, safeStorageCipher, (account) => {
      emit({ type: 'github-account', account })
      if (account.status !== 'pending') workerGitHub.refresh()
      if (account.status === 'signed-in') void profile.gitHubConnected()
    })
    const workerGitHub: WorkerGitHub = new WorkerGitHub(router, github, (workerId, status) =>
      emit({ type: 'worker-github', workerId, status })
    )
    const pullRequests = new AgentPullRequests(
      {
        projects,
        workers: () => router?.snapshot().workers ?? [],
        workspace: () => realWorkspace(host.workspaceFolder()),
        projectRemoteUrl: async (project) => (await router?.projectRemoteUrl(project)) ?? null,
        remoteBranch: async (workerId) => (await router?.remoteBranch(workerId)) ?? null,
        linkPullRequest: (workerId, link) => router?.linkPullRequest(workerId, link)
      },
      github
    )
    const feedback = new FeedbackSender({
      token: () => github.token(),
      invalidate: () => github.invalidate(),
      diagnostics: () => ({
        appVersion: app.getVersion(),
        os: `${SYSTEM_NAMES[process.platform] ?? process.platform} ${process.getSystemVersion()}`,
        arch: process.arch,
        electron: process.versions.electron
      }),
      openUrl: (url) => shell.openExternal(url)
    })
    const watcher = new PullRequestWatcher({
      read: () => pullRequests.read(),
      enabled: () => store.settings().pullRequestFollowUps,
      viewer: () => {
        const account = github.account()
        return account.status === 'signed-in' ? account.login : null
      },
      workerActive: (workerId) => {
        const worker = router?.worker(workerId)
        return worker ? activeWorker(worker) : false
      },
      deliver: (pr, events, followUp) =>
        router?.pullRequestEvents(pr, events, followUp) ?? Promise.resolve()
    })
    service.attachGitHub({
      auth: github,
      workers: workerGitHub,
      feedback,
      watcher
    })
    void github.load()
    updater = new AppUpdater({
      savedChannel: () => store.settings().updateChannel,
      changed: updatesChanged,
      approveQuit: async () => {
        if (service?.hasActiveTasks() && !(await askToStopTasks())) return false
        quitApproved = true
        // Squirrel installs on quit, so queued events go out here instead of delaying will-quit.
        analyticsFlushed = true
        await analytics?.close(ANALYTICS_QUIT_TIMEOUT_MS)
        return true
      }
    })
    const menu: MenuDeps = {
      window: () => {
        if (!window) createWindow()
        return window
      },
      checkForUpdates: () => void updater?.check()
    }
    remote = new RemoteService({
      store: new RemoteStore(store.db),
      cipher: safeStorageCipher,
      deviceId: store.deviceId,
      appVersion: app.getVersion(),
      relayUrl: RELAY_URL,
      api: remoteHostApi(host, {
        resolveAsk: (input) => {
          if (!peers) throw new OwltoError('request_unavailable')
          peers.resolveAsk(input)
        },
        recentAsks: () => peers?.recentAsks() ?? []
      }),
      accessEnabled: () => store.settings().remoteAccess,
      saveAccess: (enabled) =>
        host.saveSettings({ ...host.snapshot().settings, remoteAccess: enabled }),
      keepAwakeEnabled: () => store.settings().remoteKeepAwake,
      saveKeepAwake: (enabled) =>
        host.saveSettings({ ...host.snapshot().settings, remoteKeepAwake: enabled }),
      power: {
        onBattery: () => powerMonitor.isOnBatteryPower(),
        // Sleep is blocked; the display may still turn off.
        start: () => powerSaveBlocker.start('prevent-app-suspension'),
        stop: (handle) => powerSaveBlocker.stop(handle)
      },
      relayEnabled: () => store.settings().remoteRelay,
      saveRelay: (enabled) =>
        host.saveSettings({ ...host.snapshot().settings, remoteRelay: enabled }),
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
        projects: store
          .projects()
          .filter((project) => !project.fixed)
          .slice(0, DEVICE_LIST_LIMIT)
          .map((project) => ({
            name: project.name.slice(0, DEVICE_TEXT_LIMIT),
            description: (project.settings?.description ?? '').slice(0, DEVICE_TEXT_LIMIT)
          })),
        miniapps: appsHost.miniappsEnabled()
          ? miniapps
              .list()
              .slice(0, DEVICE_LIST_LIMIT)
              .map((app) => app.name.slice(0, DEVICE_TEXT_LIMIT))
          : []
      })
    })
    const remoteService = remote
    peers = new PeerService({
      store: new PeerStore(store.db),
      transport: remoteService.peerTransport(),
      // Peers ride on Remote Router connections, so the experiment needs it running.
      enabled: () => remoteStarted && store.settings().experiments.crossDevice,
      changed: () => remoteChanged(remoteService.overview()),
      notify: ({ title, body }) => {
        if (window?.isFocused() || !Notification.isSupported()) return
        const note = new Notification({ title, body: body.slice(0, 200) })
        note.on('click', () => {
          if (window && !window.isDestroyed()) window.show()
        })
        note.show()
      }
    })
    const peerRouter = router
    peers.attachRouter({
      peerThread: (threadId, title) => peerRouter.peerThread(threadId, title),
      peerDeliver: (routerId, item, event, wake) =>
        peerRouter.peerDeliver(routerId, item, event, wake),
      peersChanged: () => peerRouter.peersChanged(),
      projects: () => store.projects(),
      projectRemoteUrl: (project) => peerRouter.projectRemoteUrl(project)
    })
    peerRouter.attachPeers(peers)
    const deviceList = new DeviceDirectoryCache({
      transport: remoteService.directoryTransport(),
      enabled: () => remoteStarted
    })
    devices = deviceList
    peerRouter.attachDevices({
      devices: () => deviceList.devices(),
      refresh: () => deviceList.refresh(),
      // Peers ride on Remote Router connections, like the collaboration experiment itself.
      handoff: () => remoteStarted && store.settings().experiments.crossDevice
    })
    const handle = registerIpc(
      service,
      () => window,
      store.deviceId,
      updater,
      (saved, previous) => {
        if (saved.requestNotifications !== previous.requestNotifications)
          attention?.settingsChanged()
        if (saved.experiments.crossDevice !== previous.experiments.crossDevice)
          peers?.settingsChanged()
        if (saved.features.miniapps !== previous.features.miniapps) {
          if (saved.features.miniapps) {
            appsHost.miniappsTurnedOn()
            miniappHotkeys?.sync(miniappStore.hotkeys())
          } else {
            miniappHotkeys?.stop()
            miniappWindows.closeAll()
            miniappPanels.closeAll()
          }
        }
        if (saved.theme !== previous.theme || saved.language !== previous.language)
          sendMiniappAppearance()
        if (saved.updateChannel !== previous.updateChannel) startRemote(saved.updateChannel)
        analytics?.settingsChanged(saved, previous)
        if (
          saved.language !== previous.language ||
          saved.features.notes !== previous.features.notes
        )
          applyAppMenu(saved, menu)
      },
      analytics,
      firstRun
    )
    registerRemoteIpc(handle, remote, peers)
    registerNotesStorageIpc(handle, notesStorage)
    registerBrowserIpc(handle, tabs, {
      settings: () => service?.snapshot().settings ?? settings(),
      save: (next) => {
        if (!service) throw new Error('Owlto is not ready.')
        return service.saveSettings(next)
      },
      downloadsRoot: browserDownloads
    })
    const appStore = new AppStoreService({
      store: new AscAccountStore(store.db),
      cipher: safeStorageCipher,
      projects: () => store.projects()
    })
    registerAppStoreIpc(handle, appStore)
    appStoreWatcher = new AppStoreWatcher({
      watched: () => appStore.watchedProjects(),
      status: (projectId) => appStore.status(projectId),
      language: () => store.settings().language,
      ...electronAppStoreNotices(() => window)
    })
    registerSimulatorIpc(handle, sim.service, sim.host, {
      contents: () => (window && !window.isDestroyed() ? window.webContents : null),
      settings: () => service?.snapshot().settings ?? settings(),
      save: (next) => {
        if (!service) throw new Error('Owlto is not ready.')
        return service.saveSettings(next)
      }
    })
    const miniappOpen = miniappOpener({
      miniapps,
      windows: miniappWindows,
      panels: miniappPanels,
      system: miniappSystem,
      readsSelection: (appId) => {
        const read = miniapps.readManifest(appId)
        return read.ok && read.manifest.permissions.includes('selection')
      }
    })
    const hotkeys = new MiniappHotkeys((appId) => {
      if (appsHost.miniappsEnabled()) miniappOpen.pressed(appId)
    })
    miniappHotkeys = hotkeys
    registerMiniappsIpc(
      miniapps,
      miniappBridge,
      miniappStore,
      () => appsHost.miniappsEnabled(),
      {
        main: () => (window && !window.isDestroyed() ? window.webContents : null),
        apps: miniappWindows,
        panels: miniappPanels
      },
      miniappOpen,
      hotkeys,
      miniappSystem,
      currentMiniappAppearance,
      new MiniappSkillInstaller({
        home: () => homedir(),
        appsFolder: () => appsHost.appsFolder(),
        esbuild: esbuildBinary,
        skillFile: join(miniappResource('miniapp-skill'), 'SKILL.md'),
        templateDir: miniappResource('miniapp-template')
      }),
      new MiniappSharing({
        miniapps,
        store: miniappStore,
        cipher: safeStorageCipher,
        authorName: () => settings().profile.name?.trim() || null,
        forgetSession: (appId) => {
          miniappBridge.forgetApp(appId)
          miniappSystem.forget(appId)
        }
      })
    )
    if (appsHost.miniappsEnabled()) hotkeys.sync(miniappStore.hotkeys())
    applyAppMenu(store.settings(), menu)
    createWindow()
    startRemote(store.settings().updateChannel)
    analytics?.start()
    updater.start()
    // Agent CLIs and the commands they run inherit PATH, so they start after the shell's is in.
    void shellPath.then(() => service?.connectAtStartup())
    // After startup recovery, so a run missed while the app was closed reaches a ready Router.
    void router.recovered.then(() => {
      automations.start()
      watcher.start()
      appStoreWatcher?.start()
    })
    app.on('activate', () => {
      if (!window) createWindow()
    })
    app.on('browser-window-focus', () => analytics?.userActive())
  })
  .catch((error) => {
    dialog.showErrorBox(
      'Owlto could not start',
      safeText(error instanceof Error ? error.message : 'Startup failed.')
    )
    app.quit()
  })
app.on('before-quit', (event) => {
  if (quitApproved || !service?.hasActiveTasks()) return
  event.preventDefault()
  if (quitPrompt) return
  quitPrompt = true
  void askToStopTasks().then((approved) => {
    quitPrompt = false
    if (approved) {
      quitApproved = true
      app.quit()
    }
  })
})
app.on('will-quit', (event) => {
  if (analytics && !analyticsFlushed) {
    analyticsFlushed = true
    event.preventDefault()
    void analytics.close(ANALYTICS_QUIT_TIMEOUT_MS).finally(() => app.quit())
    return
  }
  analytics = null
  miniappHotkeys?.stop()
  miniappWindows.closeAll()
  miniappPanels.closeAll()
  updater?.dispose()
  updater = null
  attention?.close()
  attention = null
  browser?.close()
  browser = null
  browserTabs?.close()
  browserTabs = null
  browserGate?.close()
  browserGate = null
  simulator?.close()
  simulator = null
  appStoreWatcher?.close()
  appStoreWatcher = null
  simulatorHost?.close()
  simulatorHost = null
  peers?.close()
  peers = null
  remote?.close()
  remote = null
  service?.close()
  codexRouter.close()
  routerTools.close()
  service = null
  router = null
  triggers = null
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
