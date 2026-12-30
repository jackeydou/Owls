import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'
import { sandboxedNavigationAllowed } from '@owlto/sdk/core/app/sandboxed-files.js'
import type { BrowserWindow, WebContents, WebPreferences } from 'electron'

/** Where a window shows a mini app: its own window, or a floating panel. */
export type MiniappSurface = 'app' | 'panel'

/** Shared window map and lifecycle for mini app windows and floating panels. */
export class MiniappWindowMap {
  protected readonly windows = new Map<string, BrowserWindow>()

  protected live(appId: string): BrowserWindow | null {
    const win = this.windows.get(appId)
    return win && !win.isDestroyed() ? win : null
  }

  protected track(appId: string, surface: MiniappSurface, window: BrowserWindow): void {
    window.on('closed', () => {
      if (this.windows.get(appId) === window) this.windows.delete(appId)
    })
    this.windows.set(appId, window)
    loadMiniappSurface(window, surface, appId)
  }

  /** Reloads an open window after its app was rebuilt. */
  appBuilt(appId: string): void {
    this.live(appId)?.webContents.reload()
  }

  /** Every open window's contents, for checking who sent an IPC call. */
  contents(): WebContents[] {
    return [...this.windows.values()]
      .filter((window) => !window.isDestroyed())
      .map((window) => window.webContents)
  }

  /** The app an open window shows, by its contents; null for anything else. */
  appOf(contents: WebContents): string | null {
    for (const [appId, window] of this.windows)
      if (!window.isDestroyed() && window.webContents === contents) return appId
    return null
  }

  /** Closes the app's window, such as when the app is deleted. */
  close(appId: string): void {
    const open = this.windows.get(appId)
    this.windows.delete(appId)
    if (open && !open.isDestroyed()) open.destroy()
  }

  closeAll(): void {
    for (const window of this.windows.values()) if (!window.isDestroyed()) window.destroy()
    this.windows.clear()
  }
}

export const miniappWebPreferences = (): WebPreferences => ({
  preload: join(__dirname, '../preload/index.js'),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false
})

/**
 * Loads Owlto's renderer page for one mini app (`?surface=…&app=…`) and holds the window to
 * it: no popups, no navigating away, and the app's frame may only move within its own
 * sandboxed scheme, as in the main window.
 */
export function loadMiniappSurface(
  window: BrowserWindow,
  surface: MiniappSurface,
  appId: string
): void {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => {
    if (is.dev && event.url === window.webContents.getURL()) return
    event.preventDefault()
  })
  window.webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame) return
    const main = window.webContents.mainFrame
    const allowed = sandboxedNavigationAllowed({
      current: event.frame?.url ?? '',
      target: event.url,
      fromApp:
        event.initiator?.routingId === main.routingId &&
        event.initiator.processId === main.processId
    })
    if (!allowed) event.preventDefault()
  })
  const query = { surface, app: appId }
  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    const url = new URL(process.env.ELECTRON_RENDERER_URL)
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
    void window.loadURL(url.toString())
  } else void window.loadFile(join(__dirname, '../renderer/index.html'), { query })
}
