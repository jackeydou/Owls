import { execFile } from 'node:child_process'
import { BrowserWindow, globalShortcut, screen, type WebContents } from 'electron'
import { QUICK_WINDOW_OPEN_CHANNEL, type QuickWindowOpen } from '../../shared/miniapps.js'
import { loadMiniappSurface, miniappWebPreferences } from './surface.js'

/** The macOS app in front, by name, or null when it cannot be read. Spike measurement only. */
export const frontmostApp = () =>
  new Promise<string | null>((resolve) => {
    // `lsappinfo front` prints the ASN; a second call names it.
    execFile('/usr/bin/lsappinfo', ['front'], (error, asn) => {
      if (error) return resolve(null)
      execFile('/usr/bin/lsappinfo', ['info', '-only', 'name', asn.trim()], (err, out) => {
        if (err) return resolve(null)
        const match = /"LSDisplayName"="([^"]*)"/.exec(out) ?? /"Name"="([^"]*)"/.exec(out)
        resolve(match?.[1] ?? out.trim())
      })
    })
  })

/**
 * The Quick Window (spike): a panel that floats above every app, the full-screen ones too,
 * shown and hidden by a global hotkey. It is created hidden at startup and kept, so the
 * hotkey only shows it. `type: 'panel'` asks for a non-activating NSPanel, so showing it
 * should leave the app the user was in frontmost; the spike logs whether it does.
 */
export class QuickWindow {
  private window: BrowserWindow | null = null
  private registered = false

  constructor(
    private readonly options: {
      appId: string
      size: { width: number; height: number }
      shortcut: string
      pressed: (at: number) => void
      log: (line: string) => void
    }
  ) {}

  start(): void {
    this.window = this.create()
    this.registered = globalShortcut.register(this.options.shortcut, () => this.toggle())
    this.options.log(`[quick-window] ${this.options.shortcut} registered=${this.registered}`)
  }

  stop(): void {
    if (this.registered) globalShortcut.unregister(this.options.shortcut)
    this.registered = false
    this.window?.destroy()
    this.window = null
  }

  contents(): WebContents | null {
    return this.window && !this.window.isDestroyed() ? this.window.webContents : null
  }

  /** Reloads the panel's page when its app was rebuilt, keeping it prewarmed. */
  /** The app this window shows when `contents` is its page; null otherwise. */
  appFor(contents: WebContents): string | null {
    return contents === this.contents() ? this.options.appId : null
  }

  appBuilt(appId: string): void {
    if (appId === this.options.appId) this.contents()?.reload()
  }

  hide(): void {
    if (this.window?.isVisible()) this.window.hide()
  }

  private toggle(): void {
    const window = this.window
    if (!window || window.isDestroyed()) return
    if (window.isVisible()) {
      window.hide()
      return
    }
    const pressedAt = Date.now()
    const started = performance.now()
    this.options.pressed(pressedAt)
    this.place(window)
    window.show()
    window.focus()
    const shownMs = performance.now() - started
    const open: QuickWindowOpen = { appId: this.options.appId, pressedAt }
    window.webContents.send(QUICK_WINDOW_OPEN_CHANNEL, open)
    void frontmostApp().then((front) =>
      this.options.log(
        `[quick-window] shown in ${shownMs.toFixed(1)}ms focused=${window.isFocused()} frontmost=${front ?? 'unknown'}`
      )
    )
  }

  /** Centers the panel on the display under the pointer, a little above the middle. */
  private place(window: BrowserWindow): void {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const { x, y, width, height } = display.workArea
    const { width: w, height: h } = this.options.size
    window.setBounds({
      x: Math.round(x + (width - w) / 2),
      y: Math.round(y + (height - h) / 3),
      width: w,
      height: h
    })
  }

  private create(): BrowserWindow {
    const window = new BrowserWindow({
      ...this.options.size,
      type: 'panel',
      show: false,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: true,
      roundedCorners: true,
      backgroundColor: '#1c1c1c',
      webPreferences: miniappWebPreferences()
    })
    window.setAlwaysOnTop(true, 'floating')
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    window.on('blur', () => window.hide())
    loadMiniappSurface(window, 'quick', this.options.appId)
    return window
  }
}
