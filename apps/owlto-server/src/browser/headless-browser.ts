/**
 * Owlto's browser on a server: headless Chromium with a persistent profile, driven over a
 * DevTools pipe. Workers reach their own tabs through the CDP gate, exactly as on the Mac;
 * the Web UI's Browser panel gets each tab as streamed frames and sends the user's input
 * back while they hold the tab.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OwltoError } from '@owlto/sdk/core/app/errors.js'
import type { CdpGate, GateBackend, GateTab } from '@owlto/sdk/core/browser/cdp-gate.js'
import type { BrowserPanel } from '@owlto/sdk/core/browser/ipc.js'
import {
  type AskAnswer,
  actionFor,
  type BrowserNeed,
  type BrowserOwnerInfo,
  type DownloadsReport,
  type HandoffResult,
  type HandoffStatus,
  normalizeUrl,
  safeBrowserUrl,
  sameAction
} from '@owlto/sdk/core/browser/types.js'
import type { AppEvent } from '@owlto/sdk/shared/app.js'
import type {
  BrowserAsk,
  BrowserBounds,
  BrowserControl,
  BrowserFrame,
  BrowserInput,
  BrowserSettings,
  BrowserSnapshot,
  BrowserTab,
  BrowserTabOwner,
  BrowserWatch
} from '@owlto/sdk/shared/browser-panel.js'
import { type CdpEvent, type CdpParams, CdpPipe } from './cdp-pipe.js'
import { Downloads } from './downloads.js'
import { SiteRules } from './site-rules.js'

const DEFAULT_SIZE = { width: 1280, height: 800 }
/** An ask nobody answers counts as blocked after this long. */
const ASK_TIMEOUT_MS = 5 * 60_000
const WORKER_IDLE_MS = 30 * 60_000
const FRAME_QUALITY = 70

type PendingAsk = { ask: BrowserAsk; resolve: (answer: AskAnswer) => void; timer: NodeJS.Timeout }
type PendingHandoff = { resolve: (status: HandoffStatus) => void; timer: NodeJS.Timeout }

type Tab = {
  id: string
  targetId: string
  /** The worker key that owns it, or null for the user's own tab. */
  key: string | null
  /** Owlto's own session: site rules, frames, the user's input, the panel's navigation. */
  own: string
  /** The session the gate hands to the worker's scripts; null for the user's tabs. */
  gate: string | null
  control: BrowserControl
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  pendingAsk: PendingAsk | null
  handoff: PendingHandoff | null
}

type Waiter = { key: string; resolve: (ready: boolean) => void; timer: NodeJS.Timeout }
type Activity = { calls: number; timer: NodeJS.Timeout | null }

export type HeadlessBrowserDeps = {
  /** The Chromium binary, or null when none is installed. */
  executable: () => string | null
  /** Owlto's browser folder in the data root: the profile (sign-ins) lives here. */
  home: string
  /** The downloads folder: the user's choice, or Owlto's default. */
  downloadsRoot: () => string
  /** The worker behind a key, for its tab's label; null once it is gone. */
  owner: (key: string) => BrowserOwnerInfo | null
  changed: (snapshot: BrowserSnapshot) => void
  /** Settings → Browser, read on each request. */
  settings: () => BrowserSettings
  /** A worker's tab started or stopped waiting on the user; null when nothing waits. */
  needs: (key: string, need: BrowserNeed | null) => void
  /** A frame of the watched tab, for the Web UI. */
  frame: (frame: BrowserFrame) => void
  idleMs?: number
}

/** Chromium's flags for a server: no first-run UI, no updates, no throttling of unseen tabs. */
export function chromiumArgs(profile: string, sandbox: boolean): string[] {
  const args = [
    '--headless=new',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-dev-shm-usage',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--password-store=basic',
    // No component or field-trial downloads: a server has no one to update Chromium for.
    '--disable-component-update',
    '--disable-field-trial-config',
    `--window-size=${DEFAULT_SIZE.width},${DEFAULT_SIZE.height}`,
    'about:blank'
  ]
  if (!sandbox) args.unshift('--no-sandbox')
  return args
}

async function browserVersion(
  pipe: CdpPipe
): Promise<{ product: string; userAgent: string } | Error> {
  try {
    return (await pipe.send('Browser.getVersion')) as { product: string; userAgent: string }
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error))
  }
}

export class HeadlessBrowser implements GateBackend, BrowserPanel {
  /** Chromium's own sandbox cannot run as root; containers often run everything as root. */
  private sandbox = process.getuid?.() !== 0
  private pipe: CdpPipe | null = null
  private starting: Promise<CdpPipe> | null = null
  private readonly byId = new Map<string, Tab>()
  /** Child sessions (frames, workers) the gate session attached to, by their session id. */
  private readonly children = new Map<string, Tab>()
  private activeId: string | null = null
  private watched: { tabId: string; width: number; height: number } | null = null
  private gate: CdpGate | null = null
  private userAgent = ''
  private product = 'Chrome'
  private nextId = 1
  private readonly waiters = new Set<Waiter>()
  private readonly activity = new Map<string, Activity>()
  private changeTimer: NodeJS.Timeout | null = null
  private readonly rules: SiteRules
  private readonly downloads: Downloads
  private closed = false

  constructor(private readonly deps: HeadlessBrowserDeps) {
    this.rules = new SiteRules({
      settings: deps.settings,
      ask: (tabId, ask) => this.ask(tabId, ask),
      signedIn: (tabId, url) => this.signedIn(tabId, url)
    })
    this.downloads = new Downloads({
      staging: join(deps.home, 'downloads-staging'),
      root: deps.downloadsRoot
    })
  }

  attachGate(gate: CdpGate): void {
    this.gate = gate
  }

  /** Starts Chromium on first use, so a server that never browses runs no browser. */
  ensure(): Promise<CdpPipe> {
    if (this.pipe) return Promise.resolve(this.pipe)
    if (this.closed)
      return Promise.reject(new OwltoError('request_unavailable', 'Owlto is quitting.'))
    this.starting ??= this.launch().finally(() => {
      this.starting = null
    })
    return this.starting
  }

  private async launch(): Promise<CdpPipe> {
    const executable = this.deps.executable()
    if (!executable)
      throw new OwltoError(
        'not_installed',
        'No Chromium on this server. Run `owlto browser install`, or set browser.executable in server.json.'
      )
    const profile = join(this.deps.home, 'profile')
    mkdirSync(profile, { recursive: true })
    mkdirSync(join(this.deps.home, 'downloads-staging'), { recursive: true })
    let pipe = CdpPipe.launch(executable, chromiumArgs(profile, this.sandbox))
    let version = await browserVersion(pipe)
    if (version instanceof Error && this.sandbox && /no usable sandbox/i.test(version.message)) {
      // Some hosts forbid the user namespaces Chromium's sandbox needs (Ubuntu 23.10+ AppArmor,
      // many containers). Playwright launches without it by default; do the same there.
      console.warn(`[owlto] Chromium's sandbox is unavailable on this host; running without it.`)
      this.sandbox = false
      pipe = CdpPipe.launch(executable, chromiumArgs(profile, false))
      version = await browserVersion(pipe)
    }
    if (version instanceof Error) throw version
    pipe.onEvent((event) => this.event(event))
    // Sites treat "HeadlessChrome" as a bot; the gate must not report it either.
    this.userAgent = version.userAgent.replace('HeadlessChrome', 'Chrome')
    this.product = version.product.replace('HeadlessChrome', 'Chrome')
    await pipe.send('Target.setDiscoverTargets', { discover: true })
    await pipe.send('Browser.setDownloadBehavior', {
      behavior: 'allowAndName',
      downloadPath: join(this.deps.home, 'downloads-staging'),
      eventsEnabled: true
    })
    // The about:blank tab Chromium opens on launch is not one of Owlto's.
    const targets = (await pipe.send('Target.getTargets')) as {
      targetInfos: Array<{ targetId: string; type: string }>
    }
    for (const target of targets.targetInfos)
      if (target.type === 'page')
        void pipe.send('Target.closeTarget', { targetId: target.targetId }).catch(() => {})
    this.pipe = pipe
    void pipe.exited.then(() => this.lost(pipe))
    return pipe
  }

  /** Chromium exited: every tab is gone, and the next use starts it again. */
  private lost(pipe: CdpPipe): void {
    if (this.pipe !== pipe) return
    this.pipe = null
    this.children.clear()
    for (const tab of [...this.byId.values()]) this.forget(tab)
  }

  snapshot(): BrowserSnapshot {
    return {
      tabs: [...this.byId.values()].map((tab) => this.describe(tab)),
      activeId: this.activeId
    }
  }

  // ─── The panel ────────────────────────────────────────────────────────────

  /** The Mac lays a view over the window; a streamed panel has nothing to place. */
  setBounds(_bounds: BrowserBounds): void {}

  activate(tabId: string): void {
    if (!this.byId.has(tabId) || this.activeId === tabId) return
    this.activeId = tabId
    this.changed()
  }

  async newUserTab(): Promise<BrowserTab> {
    const tab = await this.open(null, 'about:blank')
    this.activate(tab.id)
    return this.describe(tab)
  }

  navigate(tabId: string, input: string): void {
    const tab = this.userDriven(tabId)
    const url = normalizeUrl(input)
    if (!safeBrowserUrl(url))
      throw new OwltoError('invalid_request', 'Owlto’s browser opens web pages only.')
    void this.send('Page.navigate', { url }, tab.own).catch(() => {})
  }

  history(tabId: string, action: 'back' | 'forward' | 'reload'): void {
    const tab = this.userDriven(tabId)
    if (action === 'reload') {
      void this.send('Page.reload', {}, tab.own).catch(() => {})
      return
    }
    void (async () => {
      const history = (await this.send('Page.getNavigationHistory', {}, tab.own)) as {
        currentIndex: number
        entries: Array<{ id: number }>
      }
      const entry = history.entries[history.currentIndex + (action === 'back' ? -1 : 1)]
      if (entry) await this.send('Page.navigateToHistoryEntry', { entryId: entry.id }, tab.own)
    })().catch(() => {})
  }

  takeOver(tabId: string): void {
    const tab = this.byId.get(tabId)
    if (!tab?.key || tab.control.kind === 'user') return
    tab.control = { kind: 'user' }
    this.changed()
    this.needsChanged(tab.key)
  }

  handBack(tabId: string): void {
    const tab = this.byId.get(tabId)
    if (!tab?.key || tab.control.kind === 'agent') return
    tab.control = { kind: 'agent', action: null }
    this.settleHandoff(tab, 'done')
    this.settleWaiters(tab.key)
    this.scheduleIdle(tab.key)
    this.changed()
  }

  pendingAsk(tabId: string, askId: string): BrowserAsk | null {
    const ask = this.byId.get(tabId)?.pendingAsk?.ask
    return ask?.id === askId ? ask : null
  }

  answer(tabId: string, askId: string, answer: AskAnswer): void {
    const tab = this.byId.get(tabId)
    if (tab?.pendingAsk?.ask.id === askId) this.settleAsk(tab, answer)
  }

  /** Signs out of every site: cookies and the cache. */
  async clearSignIns(): Promise<void> {
    if (!this.pipe) return
    await this.send('Storage.clearCookies', {})
    const tab = [...this.byId.values()][0]
    if (tab) await this.send('Network.clearBrowserCache', {}, tab.own).catch(() => {})
  }

  closeTabById(tabId: string): void {
    const tab = this.byId.get(tabId)
    if (tab) this.remove(tab)
  }

  /** Which tab the Web UI shows, at what size; null stops the frames. */
  async watch(watch: BrowserWatch): Promise<void> {
    const previous = this.watched ? this.byId.get(this.watched.tabId) : null
    this.watched = watch
    if (previous && previous.id !== watch?.tabId)
      await this.send('Page.stopScreencast', {}, previous.own).catch(() => {})
    const tab = watch ? this.byId.get(watch.tabId) : null
    if (!watch || !tab) return
    await this.resize(tab, watch.width, watch.height)
    await this.send(
      'Page.startScreencast',
      { format: 'jpeg', quality: FRAME_QUALITY, maxWidth: watch.width, maxHeight: watch.height },
      tab.own
    ).catch(() => {})
  }

  /** The user's mouse and keys, for a tab they hold (or their own tab). */
  async input({ tabId, event }: BrowserInput): Promise<void> {
    const tab = this.byId.get(tabId)
    if (!tab || (tab.key && tab.control.kind === 'agent')) return
    if (event.kind === 'mouse') {
      const { kind: _kind, ...mouse } = event
      await this.send('Input.dispatchMouseEvent', mouse, tab.own)
    } else if (event.kind === 'key') {
      await this.send(
        'Input.dispatchKeyEvent',
        {
          type: event.type === 'keyUp' ? 'keyUp' : event.text ? 'keyDown' : 'rawKeyDown',
          key: event.key,
          code: event.code,
          text: event.text || undefined,
          unmodifiedText: event.text || undefined,
          windowsVirtualKeyCode: event.keyCode,
          modifiers: event.modifiers
        },
        tab.own
      )
    } else await this.send('Input.insertText', { text: event.text }, tab.own)
  }

  // ─── Workers ──────────────────────────────────────────────────────────────

  handoff(key: string, reason: string, timeoutMs: number): Promise<HandoffResult> {
    const owned = [...this.byId.values()].filter((tab) => tab.key === key)
    const tab = owned.find((t) => t.id === this.activeId) ?? owned.at(-1)
    if (!tab) return Promise.resolve({ status: 'no-tab', url: null })
    this.settleHandoff(tab, 'timeout')
    tab.control = { kind: 'handoff', reason }
    this.activate(tab.id)
    this.changed()
    this.needsChanged(key)
    return new Promise<HandoffStatus>((resolve) => {
      tab.handoff = {
        resolve,
        timer: setTimeout(() => {
          if (tab.control.kind === 'handoff') tab.control = { kind: 'agent', action: null }
          this.settleHandoff(tab, 'timeout')
          this.settleWaiters(key)
          this.scheduleIdle(key)
          this.changed()
        }, timeoutMs)
      }
    }).then((status) => ({ status, url: tab.url }))
  }

  takeDownloads(key: string): DownloadsReport {
    return this.downloads.take(key)
  }

  observe(event: AppEvent): void {
    if (event.type === 'worker' && event.worker.status === 'removed')
      this.forgetOwner(event.worker.id)
    if (event.type === 'thread-removed') for (const id of event.workerIds) this.forgetOwner(id)
  }

  /** Drops a worker's browser session, leaving pages the user is holding as their own tabs. */
  forgetOwner(key: string): void {
    const activity = this.activity.get(key)
    if (activity?.timer) clearTimeout(activity.timer)
    this.activity.delete(key)
    for (const waiter of this.waiters) {
      if (waiter.key !== key) continue
      clearTimeout(waiter.timer)
      this.waiters.delete(waiter)
      waiter.resolve(false)
    }
    for (const tab of [...this.byId.values()]) {
      if (tab.key !== key) continue
      if (tab.control.kind === 'agent') this.remove(tab)
      else this.keepForUser(tab)
    }
    this.gate?.revoke(key)
    this.rules.forgetWorker(key)
    this.downloads.forgetWorker(key)
    this.deps.needs(key, null)
  }

  beginRun(key: string): () => void {
    const activity = this.activityFor(key)
    if (activity.timer) clearTimeout(activity.timer)
    activity.timer = null
    activity.calls += 1
    return () => {
      if (this.activity.get(key) !== activity) return
      activity.calls -= 1
      this.scheduleIdle(key)
    }
  }

  waitForAgent(key: string, timeoutMs: number): Promise<boolean> {
    if (!this.heldByUser(key)) return Promise.resolve(true)
    return new Promise((resolve) => {
      const waiter: Waiter = {
        key,
        resolve,
        timer: setTimeout(() => {
          this.waiters.delete(waiter)
          resolve(false)
        }, timeoutMs)
      }
      this.waiters.add(waiter)
    })
  }

  /** Stops Chromium; resolves once it has exited and let go of the profile. */
  close(): Promise<void> {
    this.closed = true
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timer)
      waiter.resolve(false)
    }
    this.waiters.clear()
    for (const activity of this.activity.values()) if (activity.timer) clearTimeout(activity.timer)
    this.activity.clear()
    for (const tab of [...this.byId.values()]) this.forget(tab)
    if (this.changeTimer) clearTimeout(this.changeTimer)
    const pipe = this.pipe
    this.pipe = null
    if (!pipe) return Promise.resolve()
    pipe.close()
    return pipe.exited
  }

  // ─── GateBackend ──────────────────────────────────────────────────────────

  version(): { product: string; userAgent: string } {
    return { product: this.product, userAgent: this.userAgent }
  }

  tabs(key: string): GateTab[] {
    return [...this.byId.values()].filter((tab) => tab.key === key).map((tab) => this.gateTab(tab))
  }

  async createTab(key: string, url: string): Promise<GateTab> {
    if (!this.deps.owner(key)) throw new Error('This worker no longer exists.')
    if (!safeBrowserUrl(url)) throw new Error('Owlto’s browser opens web pages only.')
    const tab = await this.open(key, url)
    if (!this.activeId || !this.byId.has(this.activeId)) this.activate(tab.id)
    return this.gateTab(tab)
  }

  closeTab(key: string, tabId: string): boolean {
    const tab = this.byId.get(tabId)
    if (!tab || tab.key !== key || tab.control.kind !== 'agent') return false
    this.remove(tab)
    return true
  }

  activateTab(key: string, tabId: string): void {
    if (this.byId.get(tabId)?.key === key) this.activate(tabId)
  }

  agentMayDrive(tabId: string): boolean {
    return this.byId.get(tabId)?.control.kind === 'agent'
  }

  noteCommand(tabId: string, method: string, params: CdpParams): void {
    const tab = this.byId.get(tabId)
    if (!tab || tab.control.kind !== 'agent') return
    const action = actionFor(method, params)
    if (!action || sameAction(tab.control.action, action)) return
    tab.control = { kind: 'agent', action }
    this.changed()
  }

  // ─── Internals ────────────────────────────────────────────────────────────

  private async send(method: string, params: CdpParams, sessionId?: string): Promise<unknown> {
    const pipe = await this.ensure()
    return pipe.send(method, params, sessionId)
  }

  /** A new tab in a window of its own, so it paints and runs while no one looks at it. */
  private async open(key: string | null, url: string): Promise<Tab> {
    const { targetId } = (await this.send('Target.createTarget', {
      url: 'about:blank',
      newWindow: true
    })) as { targetId: string }
    const tab = await this.adopt(targetId, key)
    if (url !== 'about:blank') void this.send('Page.navigate', { url }, tab.own).catch(() => {})
    return tab
  }

  private async adopt(targetId: string, key: string | null): Promise<Tab> {
    const attach = async () =>
      (
        (await this.send('Target.attachToTarget', { targetId, flatten: true })) as {
          sessionId: string
        }
      ).sessionId
    const own = await attach()
    const tab: Tab = {
      id: `tab-${this.nextId++}`,
      targetId,
      key,
      own,
      gate: key ? await attach() : null,
      control: key ? { kind: 'agent', action: null } : { kind: 'user' },
      url: 'about:blank',
      title: '',
      loading: false,
      canGoBack: false,
      canGoForward: false,
      pendingAsk: null,
      handoff: null
    }
    this.byId.set(tab.id, tab)
    await Promise.all([
      this.send('Page.enable', {}, own),
      this.send('Network.setUserAgentOverride', { userAgent: this.userAgent }, own),
      key ? this.rulesOn(tab) : Promise.resolve()
    ]).catch(() => {})
    this.changed()
    return tab
  }

  /** Holds a worker's top-level navigations for the site rules. */
  private rulesOn(tab: Tab): Promise<unknown> {
    return this.send(
      'Fetch.enable',
      { patterns: [{ urlPattern: 'http*', resourceType: 'Document', requestStage: 'Request' }] },
      tab.own
    )
  }

  private gateTab(tab: Tab): GateTab {
    const key = tab.key
    const session = tab.gate
    if (!key || !session) throw new Error('The user’s own tabs are not available to workers.')
    return {
      id: tab.id,
      key,
      send: (method, params, childSession) => {
        // The Mac blocks these in will-navigate; here the gate's commands are the only way in.
        if (
          method === 'Page.navigate' &&
          typeof params?.url === 'string' &&
          !safeBrowserUrl(params.url)
        )
          return Promise.reject(new Error('Owlto’s browser opens web pages only.'))
        return this.send(method, params, childSession ?? session)
      }
    }
  }

  private event({ method, params, sessionId }: CdpEvent): void {
    if (!sessionId) {
      this.browserEvent(method, params)
      return
    }
    const child = this.children.get(sessionId)
    if (child) {
      if (method === 'Target.detachedFromTarget') this.children.delete(String(params.sessionId))
      this.gate?.tabEvent(child.id, method, params, sessionId)
      return
    }
    for (const tab of this.byId.values()) {
      if (tab.gate === sessionId) {
        if (method === 'Target.attachedToTarget' && typeof params.sessionId === 'string')
          this.children.set(params.sessionId, tab)
        if (method === 'Target.detachedFromTarget' && typeof params.sessionId === 'string')
          this.children.delete(params.sessionId)
        this.gate?.tabEvent(tab.id, method, params)
        return
      }
      if (tab.own === sessionId) {
        this.ownEvent(tab, method, params)
        return
      }
    }
  }

  private browserEvent(method: string, params: Record<string, unknown>): void {
    if (method === 'Target.targetInfoChanged') {
      const info = params.targetInfo as { targetId: string; url: string; title: string }
      const tab = this.byTarget(info.targetId)
      if (!tab) return
      tab.url = info.url
      tab.title = info.title
      void this.refreshHistory(tab)
      this.changed()
    } else if (method === 'Target.targetCreated') {
      const info = params.targetInfo as { targetId: string; type: string; openerId?: string }
      // Pop-ups follow whoever is driving the page when they open.
      if (info.type !== 'page' || !info.openerId || this.byTarget(info.targetId)) return
      const opener = this.byTarget(info.openerId)
      if (!opener) return
      const key = opener.control.kind === 'agent' ? opener.key : null
      void this.adopt(info.targetId, key).then((tab) => {
        if (tab.key) this.gate?.tabAdded(this.gateTab(tab))
        this.activate(tab.id)
      })
    } else if (method === 'Target.targetDestroyed') {
      const tab = this.byTarget(String(params.targetId))
      if (tab) this.forget(tab)
    } else if (method === 'Browser.downloadWillBegin') {
      const tab = this.byTarget(String(params.frameId))
      this.downloads.begin(String(params.guid), tab?.key ?? null, String(params.suggestedFilename))
    } else if (method === 'Browser.downloadProgress') {
      this.downloads.progress(String(params.guid), String(params.state))
    }
  }

  private ownEvent(tab: Tab, method: string, params: Record<string, unknown>): void {
    if (method === 'Page.screencastFrame') {
      void this.send('Page.screencastFrameAck', { sessionId: params.sessionId }, tab.own).catch(
        () => {}
      )
      if (this.watched?.tabId !== tab.id) return
      const metadata = params.metadata as { deviceWidth: number; deviceHeight: number }
      this.deps.frame({
        tabId: tab.id,
        data: String(params.data),
        width: metadata.deviceWidth,
        height: metadata.deviceHeight
      })
    } else if (method === 'Fetch.requestPaused') {
      void this.paused(tab, params)
    } else if (method === 'Page.frameStartedLoading' || method === 'Page.frameStoppedLoading') {
      if (params.frameId !== tab.targetId) return
      tab.loading = method === 'Page.frameStartedLoading'
      // Headless Chromium does not always report a title set during load as a target change.
      if (!tab.loading) void this.refreshInfo(tab)
      this.changed()
    }
  }

  /** A worker's top-level navigation, held until the site rules allow it. */
  private async paused(tab: Tab, params: Record<string, unknown>): Promise<void> {
    const requestId = params.requestId
    const request = params.request as { url: string; method: string }
    const mainFrame = params.frameId === tab.targetId
    let allowed = true
    if (mainFrame && tab.key && tab.control.kind === 'agent')
      allowed = await this.rules.allows(
        { tabId: tab.id, key: tab.key },
        request.url,
        request.method
      )
    await this.send(
      allowed ? 'Fetch.continueRequest' : 'Fetch.failRequest',
      allowed ? { requestId } : { requestId, errorReason: 'BlockedByClient' },
      tab.own
    ).catch(() => {})
  }

  private async signedIn(tabId: string, url: string): Promise<boolean> {
    const tab = this.byId.get(tabId)
    if (!tab) return false
    const result = (await this.send('Network.getCookies', { urls: [url] }, tab.own).catch(() => ({
      cookies: []
    }))) as { cookies: unknown[] }
    return result.cookies.length > 0
  }

  private async refreshInfo(tab: Tab): Promise<void> {
    const result = (await this.send('Target.getTargetInfo', { targetId: tab.targetId }).catch(
      () => null
    )) as {
      targetInfo: { url: string; title: string }
    } | null
    if (!result) return
    tab.url = result.targetInfo.url
    tab.title = result.targetInfo.title
    this.changed()
  }

  private async refreshHistory(tab: Tab): Promise<void> {
    const history = (await this.send('Page.getNavigationHistory', {}, tab.own).catch(
      () => null
    )) as {
      currentIndex: number
      entries: unknown[]
    } | null
    if (!history) return
    tab.canGoBack = history.currentIndex > 0
    tab.canGoForward = history.currentIndex < history.entries.length - 1
    this.changed()
  }

  private async resize(tab: Tab, width: number, height: number): Promise<void> {
    const found = (await this.send('Browser.getWindowForTarget', { targetId: tab.targetId }).catch(
      () => null
    )) as { windowId: number } | null
    if (!found) return
    const viewport = async (): Promise<[number, number] | null> => {
      const reply = (await this.send(
        'Runtime.evaluate',
        { expression: '[innerWidth, innerHeight]', returnByValue: true },
        tab.own
      ).catch(() => null)) as { result?: { value?: unknown } } | null
      const value = reply?.result?.value
      return Array.isArray(value) && value.length === 2
        ? [Number(value[0]), Number(value[1])]
        : null
    }
    // Headless windows still keep room for a toolbar, so the page is smaller than the window,
    // and the new size reaches the page a moment after the call. Grow the window by what the
    // page lacks until they match.
    let window = { width, height }
    for (let attempt = 0; attempt < 4; attempt++) {
      await this.send('Browser.setWindowBounds', {
        windowId: found.windowId,
        bounds: { ...window, windowState: 'normal' }
      }).catch(() => {})
      let inner: [number, number] | null = null
      for (let wait = 0; wait < 10; wait++) {
        await new Promise((done) => setTimeout(done, 30))
        const next = await viewport()
        if (!next) return
        if (inner && next[0] === inner[0] && next[1] === inner[1]) break
        inner = next
      }
      if (!inner || (inner[0] === width && inner[1] === height)) return
      window = { width: window.width + width - inner[0], height: window.height + height - inner[1] }
    }
  }

  private byTarget(targetId: string): Tab | null {
    for (const tab of this.byId.values()) if (tab.targetId === targetId) return tab
    return null
  }

  private userDriven(tabId: string): Tab {
    const tab = this.byId.get(tabId)
    if (!tab) throw new OwltoError('invalid_request', 'That tab is closed.')
    if (tab.key && tab.control.kind === 'agent')
      throw new OwltoError('invalid_request', 'A worker is using this tab. Take over first.')
    return tab
  }

  private remove(tab: Tab): void {
    this.forget(tab)
    void this.pipe?.send('Target.closeTarget', { targetId: tab.targetId }).catch(() => {})
  }

  private keepForUser(tab: Tab): void {
    tab.key = null
    tab.control = { kind: 'user' }
    this.settleAsk(tab, 'block')
    this.settleHandoff(tab, 'closed')
    this.gate?.tabRemoved(tab.id)
    if (tab.gate)
      void this.pipe?.send('Target.detachFromTarget', { sessionId: tab.gate }).catch(() => {})
    tab.gate = null
    void this.pipe?.send('Fetch.disable', {}, tab.own).catch(() => {})
    this.changed()
  }

  private forget(tab: Tab): void {
    if (!this.byId.delete(tab.id)) return
    for (const [session, owner] of this.children) if (owner === tab) this.children.delete(session)
    this.settleAsk(tab, 'block')
    this.settleHandoff(tab, 'closed')
    this.gate?.tabRemoved(tab.id)
    if (tab.key) this.settleWaiters(tab.key)
    if (this.watched?.tabId === tab.id) this.watched = null
    if (this.activeId === tab.id) this.activeId = [...this.byId.keys()].at(-1) ?? null
    this.changed()
  }

  private activityFor(key: string): Activity {
    const existing = this.activity.get(key)
    if (existing) return existing
    const activity = { calls: 0, timer: null }
    this.activity.set(key, activity)
    return activity
  }

  private scheduleIdle(key: string): void {
    const activity = this.activityFor(key)
    if (activity.calls > 0) return
    if (activity.timer) clearTimeout(activity.timer)
    activity.timer = setTimeout(() => {
      this.activity.delete(key)
      for (const tab of [...this.byId.values()])
        if (tab.key === key && tab.control.kind === 'agent') this.remove(tab)
      this.gate?.revoke(key)
    }, this.deps.idleMs ?? WORKER_IDLE_MS).unref()
  }

  private heldByUser(key: string): boolean {
    return [...this.byId.values()].some((tab) => tab.key === key && tab.control.kind !== 'agent')
  }

  private ask(tabId: string, ask: Omit<BrowserAsk, 'id'>): Promise<AskAnswer> {
    const tab = this.byId.get(tabId)
    if (!tab?.key) return Promise.resolve('block')
    // A newer navigation replaces the one still waiting; the older one is dropped.
    this.settleAsk(tab, 'block')
    return new Promise<AskAnswer>((resolve) => {
      tab.pendingAsk = {
        ask: { ...ask, id: randomUUID().slice(0, 8) },
        resolve,
        timer: setTimeout(() => this.settleAsk(tab, 'block'), ASK_TIMEOUT_MS)
      }
      this.activate(tab.id)
      this.changed()
      if (tab.key) this.needsChanged(tab.key)
    })
  }

  private settleAsk(tab: Tab, answer: AskAnswer): void {
    const pending = tab.pendingAsk
    if (!pending) return
    tab.pendingAsk = null
    clearTimeout(pending.timer)
    pending.resolve(answer)
    this.changed()
    if (tab.key) this.needsChanged(tab.key)
  }

  private settleHandoff(tab: Tab, status: HandoffStatus): void {
    const pending = tab.handoff
    if (!pending) return
    tab.handoff = null
    clearTimeout(pending.timer)
    pending.resolve(status)
    if (tab.key) this.needsChanged(tab.key)
  }

  private needsChanged(key: string): void {
    let need: BrowserNeed | null = null
    for (const tab of this.byId.values()) {
      if (tab.key !== key) continue
      if (tab.pendingAsk)
        need = { tabId: tab.id, kind: tab.pendingAsk.ask.kind, text: tab.pendingAsk.ask.host }
      else if (tab.handoff && tab.control.kind === 'handoff')
        need = { tabId: tab.id, kind: 'handoff', text: tab.control.reason }
    }
    this.deps.needs(key, need)
  }

  private settleWaiters(key: string): void {
    if (this.heldByUser(key)) return
    for (const waiter of [...this.waiters])
      if (waiter.key === key) {
        clearTimeout(waiter.timer)
        this.waiters.delete(waiter)
        waiter.resolve(true)
      }
  }

  private describe(tab: Tab): BrowserTab {
    const info = tab.key ? this.deps.owner(tab.key) : null
    const owner: BrowserTabOwner =
      tab.key && info
        ? { kind: 'worker', workerId: tab.key, provider: info.provider, title: info.title }
        : { kind: 'user' }
    return {
      id: tab.id,
      owner,
      url: tab.url,
      title: tab.title || tab.url,
      secure: tab.url.startsWith('https:'),
      loading: tab.loading,
      canGoBack: tab.canGoBack,
      canGoForward: tab.canGoForward,
      control: tab.control,
      ask: tab.pendingAsk?.ask ?? null
    }
  }

  /** Coalesces bursts, such as a load's start, title, and stop, into one update. */
  private changed(): void {
    if (this.changeTimer) return
    this.changeTimer = setTimeout(() => {
      this.changeTimer = null
      this.deps.changed(this.snapshot())
    }, 50)
  }
}
