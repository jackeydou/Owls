import { mkdirSync } from 'node:fs'
import type { AppSettings } from '../../shared/app.js'
import {
  type BrowserAsk,
  type BrowserBounds,
  type BrowserInput,
  type BrowserSnapshot,
  type BrowserTab,
  type BrowserWatch,
  browserAnswerSchema,
  browserBoundsSchema,
  browserHistorySchema,
  browserInputSchema,
  browserNavigateSchema,
  browserTabIdSchema,
  browserWatchSchema
} from '../../shared/browser-panel.js'
import { OwltoError } from '../app/errors.js'
import type { HostUi, IpcHandle } from '../app/rpc.js'
import type { AskAnswer } from './types.js'

/**
 * The browser behind the Browser panel: WebContentsViews laid over the window on the Mac,
 * headless Chromium streamed to the page on the server.
 */
export interface BrowserPanel {
  snapshot(): BrowserSnapshot
  activate(tabId: string): void
  closeTabById(tabId: string): void
  newUserTab(): BrowserTab | Promise<BrowserTab>
  navigate(tabId: string, input: string): void
  history(tabId: string, action: 'back' | 'forward' | 'reload'): void
  takeOver(tabId: string): void
  handBack(tabId: string): void
  /** Where the page goes in the window; only a native panel uses it. */
  setBounds(bounds: BrowserBounds): void
  pendingAsk(tabId: string, askId: string): BrowserAsk | null
  answer(tabId: string, askId: string, answer: AskAnswer): void
  clearSignIns(): Promise<void>
  /** A streamed panel: which tab to send frames of, at what size; null stops them. */
  watch?(watch: BrowserWatch): void | Promise<void>
  /** A streamed panel: the user's mouse and keys, for a tab they hold. */
  input?(input: BrowserInput): Promise<void>
}

export type BrowserIpcDeps = {
  settings: () => AppSettings
  save: (settings: AppSettings) => AppSettings
  /** The downloads folder in use: the saved choice, or Owlto's default. */
  downloadsRoot: () => string
  ui: HostUi
}

/** The `browser-*` channels behind `window.owlto.browser`. */
export function registerBrowserIpc(
  handle: IpcHandle,
  browser: BrowserPanel,
  deps: BrowserIpcDeps
): void {
  handle('browser-snapshot', () => browser.snapshot())
  handle('browser-activate', (input) => browser.activate(browserTabIdSchema.parse(input)))
  handle('browser-close', (input) => browser.closeTabById(browserTabIdSchema.parse(input)))
  handle('browser-new-tab', () => browser.newUserTab())
  handle('browser-navigate', (input) => {
    const { tabId, url } = browserNavigateSchema.parse(input)
    browser.navigate(tabId, url)
  })
  handle('browser-history', (input) => {
    const { tabId, action } = browserHistorySchema.parse(input)
    browser.history(tabId, action)
  })
  handle('browser-take-over', (input) => browser.takeOver(browserTabIdSchema.parse(input)))
  handle('browser-hand-back', (input) => browser.handBack(browserTabIdSchema.parse(input)))
  handle('browser-bounds', (input) => browser.setBounds(browserBoundsSchema.parse(input)))
  handle('browser-answer', (input) => {
    const { tabId, askId, answer } = browserAnswerSchema.parse(input)
    const ask = browser.pendingAsk(tabId, askId)
    if (!ask) return null
    let saved: AppSettings | null = null
    // The rule is saved before the ask settles, so the request it lets through already sees it.
    if (answer === 'always') {
      const settings = deps.settings()
      const sites = settings.browser.sites.filter((site) => site.host !== ask.host)
      saved = deps.save({
        ...settings,
        browser: { ...settings.browser, sites: [...sites, { host: ask.host, rule: 'allow' }] }
      })
    }
    browser.answer(tabId, askId, answer === 'block' ? 'block' : 'allow')
    return saved
  })
  handle('browser-clear-sign-ins', () => browser.clearSignIns())
  handle('browser-downloads-folder', () => deps.downloadsRoot())
  handle('browser-pick-downloads', async () => {
    const path = await deps.ui.pickFolder(deps.downloadsRoot())
    if (!path) return null
    deps.save({ ...deps.settings(), browserDownloadsPath: path })
    return path
  })
  handle('browser-reveal-downloads', async () => {
    const root = deps.downloadsRoot()
    mkdirSync(root, { recursive: true })
    await deps.ui.openPath(root)
  })
  handle('browser-watch', (input) => {
    if (!browser.watch) throw new OwltoError('request_unavailable', 'This browser is not streamed.')
    return browser.watch(browserWatchSchema.parse(input))
  })
  handle('browser-input', (input) => {
    if (!browser.input) throw new OwltoError('request_unavailable', 'This browser is not streamed.')
    return browser.input(browserInputSchema.parse(input))
  })
}
