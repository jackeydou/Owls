import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'
import { WorkerAttention } from '@owlto/sdk/core/app/attention.js'
import { createOwltoCore, type OwltoCore } from '@owlto/sdk/core/app/compose.js'
import {
  SANDBOXED_SCHEMES,
  sandboxedNavigationAllowed,
  sandboxedNotFound
} from '@owlto/sdk/core/app/sandboxed-files.js'
import { adoptLoginShellPath } from '@owlto/sdk/core/app/shell-path.js'
import { safeText } from '@owlto/sdk/core/app/values.js'
import { WINDOW_STATE_FILENAME } from '@owlto/sdk/core/app/window-state.js'
import { AppStoreWatcher } from '@owlto/sdk/core/app-store/watcher.js'
import { CdpGate } from '@owlto/sdk/core/browser/cdp-gate.js'
import { registerBrowserIpc } from '@owlto/sdk/core/browser/ipc.js'
import { BrowserHost } from '@owlto/sdk/core/browser/runner.js'
import {
  MINIAPP_AI_INSTRUCTIONS,
  MINIAPP_AI_PROMPT_VERSION,
  MiniappAi
} from '@owlto/sdk/core/miniapps/ai.js'
import { MiniappSharing } from '@owlto/sdk/core/miniapps/sharing.js'
import { MiniappSkillInstaller } from '@owlto/sdk/core/miniapps/skill.js'
import type { SecretCipher } from '@owlto/sdk/core/router/credentials.js'
import { ephemeralEngineFactory } from '@owlto/sdk/core/router/engines/factory.js'
import { PREVIEW_SCHEME } from '@owlto/sdk/core/router/task-artifacts.js'
import type { SimulatorService } from '@owlto/sdk/core/simulator/service.js'
import { FAVICON_SCHEME } from '@owlto/sdk/shared/favicons.js'
import { dreamingProvider } from '@owlto/sdk/shared/memory.js'
import {
  MINIAPP_APPEARANCE_CHANNEL,
  MINIAPP_SCHEME,
  miniappAppearance
} from '@owlto/sdk/shared/miniapps.js'
import { NOTE_ASSET_SCHEME } from '@owlto/sdk/shared/note-directives.js'
import { remoteRouterAvailable, type UpdateSnapshot } from '@owlto/sdk/shared/updates.js'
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
import { BrowserManager } from '../browser/manager.js'
import { utilityBrowserHost } from '../browser/utility-host.js'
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
  inboxRouterHome,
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
import { electronIpcHandle, electronUi, registerDesktopIpc } from './ipc.js'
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
let core: OwltoCore | null = null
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
/** Quitting waits once for queued analytics events, then quits for real. */
let analyticsFlushed = false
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
function send(channel: string, payload?: unknown): void {
  if (!window || window.isDestroyed()) return
  if (payload === undefined) window.webContents.send(channel)
  else window.webContents.send(channel, payload)
}
function updatesChanged(snapshot: UpdateSnapshot): void {
  send('owlto:updates-changed', snapshot)
}
/** Resolves true when the user chooses to stop running tasks and quit. */
async function askToStopTasks(): Promise<boolean> {
  const chinese = core?.host.snapshot().settings.language === 'zh-CN'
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
  if (core) applyAppLogo(core.host.snapshot().settings.appLogo, window)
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
    const currentMiniappAppearance = () =>
      core ? miniappAppearance(core.store.settings(), nativeTheme.shouldUseDarkColors) : null
    const owlto = createOwltoCore({
      dataRoot: root,
      migrationsFolder: migrationsFolder(),
      homes: {
        routerThreads: routerThreadHome(root),
        projects: projectsHome(root),
        workspace: workspaceHome(root),
        attachments: attachmentsHome(root),
        notes: notesHome(root),
        miniapps: miniappsHome(root),
        worktrees: workerWorktreesRoot(root),
        taskArtifacts: taskArtifactsHome(root),
        favicons: faviconsHome(root),
        memoryDreaming: memoryDreamingHome(root),
        miniappAi: miniappAiHome(root),
        threadTitles: threadTitlesHome(root),
        inboxRouter: inboxRouterHome(root),
        analyticsIdentity: analyticsIdentityPath(root)
      },
      cipher: safeStorageCipher,
      appVersion: app.getVersion(),
      system: {
        os: SYSTEM_NAMES[process.platform] ?? process.platform,
        osVersion: process.getSystemVersion(),
        arch: process.arch,
        runtime: `Electron ${process.versions.electron}`
      },
      relayUrl: RELAY_URL,
      remoteAvailable: (channel) => remoteRouterAvailable(REMOTE_ROUTER_BUILT, channel),
      send,
      power: {
        onBattery: () => powerMonitor.isOnBatteryPower(),
        // Sleep is blocked; the display may still turn off.
        start: () => powerSaveBlocker.start('prevent-app-suspension'),
        stop: (handle) => powerSaveBlocker.stop(handle)
      },
      notify: ({ title, body }) => {
        if (window?.isFocused() || !Notification.isSupported()) return
        const note = new Notification({ title, body })
        note.on('click', () => {
          if (window && !window.isDestroyed()) window.show()
        })
        note.show()
      },
      trash: (path) => shell.trashItem(path),
      openUrl: (url) => shell.openExternal(url),
      faviconGet: electronFaviconGet,
      workflows: { runnerEntry: join(__dirname, 'workflows/runner.js') },
      miniapps: {
        resources: electronMiniappResources,
        appearance: currentMiniappAppearance,
        built: (appId) => {
          miniappWindows.appBuilt(appId)
          miniappPanels.appBuilt(appId)
        }
      }
    })
    core = owlto
    const { store, host, router, miniapps, miniappStore, engineDeps } = owlto
    const settings = () => store.settings()
    protocol.handle(PREVIEW_SCHEME, (request) => router.servePreview(request))
    protocol.handle(NOTE_ASSET_SCHEME, (request) => owlto.cards.serveAsset(request))
    protocol.handle(FAVICON_SCHEME, (request) => owlto.favicons.serve(request))
    protocol.handle(MINIAPP_SCHEME, (request) =>
      host.miniappsEnabled() ? miniapps.serve(request) : sandboxedNotFound()
    )
    // Sleep drops every connection; reconnect at once on wake instead of after the backoff.
    powerMonitor.on('resume', () => owlto.remoteRunning() && owlto.remote.wake())
    powerMonitor.on('on-ac', () => owlto.remoteRunning() && owlto.remote.powerChanged())
    powerMonitor.on('on-battery', () => owlto.remoteRunning() && owlto.remote.powerChanged())
    const browserDownloads = () =>
      settings().browserDownloadsPath ?? join(browserHome(), 'downloads')
    const tabs = new BrowserManager({
      home: () => browserHome(),
      downloadsRoot: browserDownloads,
      settings: () => settings().browser,
      needs: (key, need) => {
        const worker = router.worker(key)
        if (worker) attention?.browserNeed(worker.sessionId, worker.provider, need)
      },
      owner: (key) => {
        const worker = router.worker(key)
        if (!worker || worker.status === 'removed') return null
        return { provider: worker.provider, title: worker.title ?? worker.goal.split('\n')[0] }
      },
      changed: (snapshot) => send('owlto:browser-changed', snapshot)
    })
    const gate = new CdpGate(tabs)
    tabs.attachGate(gate)
    browserTabs = tabs
    browserGate = gate
    owlto.observe((event) => tabs.observe(event))
    browser = new BrowserHost({
      fork: () => utilityBrowserHost(join(__dirname, 'browser/host.js')),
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
        const worker = router.worker(key)
        if (!worker || worker.status === 'removed') return null
        return {
          provider: worker.provider,
          title: worker.title ?? worker.goal.split('\n')[0] ?? '',
          permission: worker.permission
        }
      },
      needs: (key, need) => {
        const worker = router.worker(key)
        if (worker) attention?.simulatorNeed(worker.sessionId, worker.provider, need)
      },
      shotsDir: () => join(simulatorHome(), 'screenshots'),
      changed: (snapshot) => send('owlto:simulator-changed', snapshot)
    })
    simulator = sim.service
    simulatorHost = sim.host
    router.attachSimulator(sim.service)
    const workerAttention = new WorkerAttention(
      electronAttention({
        settings,
        remote: (notice) =>
          void owlto.remote.notifyClients({
            title: notice.title,
            subtitle: notice.subtitle,
            body: notice.body,
            routerId: notice.target.routerId,
            workerId: notice.target.workerId
          }),
        worker: (sessionId) => {
          const worker = router.workerForSession(sessionId)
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
      host.snapshot().sessions
    )
    attention = workerAttention
    owlto.observe((event) => workerAttention.observe(event))
    // Open app windows and panels follow Owlto's theme and language as they change.
    const appearanceNow = () => miniappAppearance(settings(), nativeTheme.shouldUseDarkColors)
    const sendMiniappAppearance = () => {
      const appearance = appearanceNow()
      miniappPanels.setTheme(appearance.theme)
      for (const contents of [...miniappWindows.contents(), ...miniappPanels.contents()])
        contents.send(MINIAPP_APPEARANCE_CHANNEL, appearance)
    }
    miniappPanels.setTheme(appearanceNow().theme)
    nativeTheme.on('updated', sendMiniappAppearance)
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
        recordUsage: owlto.recordUsage
      }),
      (appId) => {
        const read = miniapps.readManifest(appId)
        return read.ok ? read.manifest.permissions : []
      },
      miniappSystem
    )
    // Note pages may reach the web, never this machine or the local network.
    guardNoteNetwork(session.defaultSession)
    updater = new AppUpdater({
      savedChannel: () => store.settings().updateChannel,
      changed: updatesChanged,
      approveQuit: async () => {
        if (host.hasActiveTasks() && !(await askToStopTasks())) return false
        quitApproved = true
        // Squirrel installs on quit, so queued events go out here instead of delaying will-quit.
        analyticsFlushed = true
        await owlto.flushAnalytics()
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
    const handle = electronIpcHandle(() => window, owlto.analytics)
    const ui = electronUi(() => window)
    owlto.registerRpc(handle, {
      ui,
      updates: updater,
      analytics: owlto.analytics,
      settingsSaved: (saved, previous) => {
        if (saved.appLogo !== previous.appLogo) applyAppLogo(saved.appLogo, window)
        if (saved.requestNotifications !== previous.requestNotifications)
          attention?.settingsChanged()
        if (saved.simulator.alwaysAllow && !previous.simulator.alwaysAllow)
          simulator?.allowAllPending()
        if (saved.features.miniapps !== previous.features.miniapps) {
          if (saved.features.miniapps) {
            host.miniappsTurnedOn()
            miniappHotkeys?.sync(miniappStore.hotkeys())
          } else {
            miniappHotkeys?.stop()
            miniappWindows.closeAll()
            miniappPanels.closeAll()
          }
        }
        if (saved.theme !== previous.theme || saved.language !== previous.language)
          sendMiniappAppearance()
        if (
          saved.language !== previous.language ||
          saved.features.notes !== previous.features.notes
        )
          applyAppMenu(saved, menu)
      }
    })
    registerDesktopIpc(handle, host)
    registerNotesStorageIpc(handle, owlto.notesStorage)
    registerBrowserIpc(handle, tabs, {
      settings: () => host.snapshot().settings,
      save: (next) => host.saveSettings(next),
      downloadsRoot: browserDownloads,
      ui
    })
    appStoreWatcher = new AppStoreWatcher({
      watched: () => owlto.appStore.watchedProjects(),
      status: (projectId) => owlto.appStore.status(projectId),
      language: () => store.settings().language,
      ...electronAppStoreNotices(() => window)
    })
    registerSimulatorIpc(handle, sim.service, sim.host, {
      contents: () => (window && !window.isDestroyed() ? window.webContents : null),
      settings: () => host.snapshot().settings,
      save: (next) => host.saveSettings(next)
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
      if (host.miniappsEnabled()) miniappOpen.pressed(appId)
    })
    miniappHotkeys = hotkeys
    registerMiniappsIpc(
      miniapps,
      miniappBridge,
      miniappStore,
      () => host.miniappsEnabled(),
      {
        main: () => (window && !window.isDestroyed() ? window.webContents : null),
        apps: miniappWindows,
        panels: miniappPanels
      },
      miniappOpen,
      hotkeys,
      miniappSystem,
      appearanceNow,
      new MiniappSkillInstaller({
        home: () => homedir(),
        appsFolder: () => host.appsFolder(),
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
    if (host.miniappsEnabled()) hotkeys.sync(miniappStore.hotkeys())
    applyAppMenu(store.settings(), menu)
    createWindow()
    const { recovered } = owlto.start(shellPath)
    updater.start()
    void recovered.then(() => appStoreWatcher?.start())
    app.on('activate', () => {
      if (!window) createWindow()
    })
    app.on('browser-window-focus', () => owlto.analytics?.userActive())
  })
  .catch((error) => {
    dialog.showErrorBox(
      'Owlto could not start',
      safeText(error instanceof Error ? error.message : 'Startup failed.')
    )
    app.quit()
  })
app.on('before-quit', (event) => {
  if (quitApproved || !core?.host.hasActiveTasks()) return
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
  if (core?.analytics && !analyticsFlushed) {
    analyticsFlushed = true
    event.preventDefault()
    void core.flushAnalytics().finally(() => app.quit())
    return
  }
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
  core?.close()
  core = null
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
