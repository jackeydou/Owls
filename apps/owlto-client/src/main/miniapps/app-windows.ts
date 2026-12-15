import type { MiniappWindowSize } from '@owlto/sdk/core/miniapps/service.js'
import { BrowserWindow, type WebContents } from 'electron'
import { loadMiniappSurface, miniappWebPreferences } from './surface.js'

/**
 * Each mini app's own window (spike): an ordinary window, one per app, opened from the
 * sidebar's list. Opening an app whose window is already up brings that window forward.
 */
export class MiniappWindows {
  private readonly windows = new Map<string, BrowserWindow>()

  open(app: { id: string; name: string; size: MiniappWindowSize }): void {
    const open = this.windows.get(app.id)
    if (open && !open.isDestroyed()) {
      if (open.isMinimized()) open.restore()
      open.focus()
      return
    }
    const window = new BrowserWindow({
      ...app.size,
      useContentSize: true,
      minWidth: 320,
      minHeight: 240,
      title: app.name,
      show: false,
      webPreferences: miniappWebPreferences()
    })
    // The page's <title> would replace the app's name.
    window.on('page-title-updated', (event) => event.preventDefault())
    window.once('ready-to-show', () => window.show())
    window.on('closed', () => {
      if (this.windows.get(app.id) === window) this.windows.delete(app.id)
    })
    this.windows.set(app.id, window)
    loadMiniappSurface(window, 'app', app.id)
  }

  /** Reloads an open window after its app was rebuilt. */
  appBuilt(appId: string): void {
    const window = this.windows.get(appId)
    if (window && !window.isDestroyed()) window.webContents.reload()
  }

  /** Every open app window's contents, for checking who sent an IPC call. */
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
