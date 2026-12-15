import type { MiniappWindowSize } from '@owlto/sdk/core/miniapps/service.js'
import {
  MINIAPP_PANEL_OPEN_CHANNEL,
  type MiniappPanelOpen,
  type MiniappSourceApp
} from '@owlto/sdk/shared/miniapps.js'
import { BrowserWindow, nativeTheme, screen, type WebContents } from 'electron'
import { loadMiniappSurface, miniappWebPreferences } from './surface.js'

type PanelApp = { id: string; name: string; size: MiniappWindowSize }

/** The page color `miniapp-runtime/base.css` gives each theme, shown until the app paints. */
const PAGE_COLORS = { light: '#ffffff', dark: '#1c1c1c' } as const

/**
 * Floating panels: mini apps that declare `surfaces.panel`. A panel floats above every app,
 * the full-screen ones too, shows centered on the display under the pointer, and hides when
 * it loses focus or on Escape. `type: 'panel'` makes it a non-activating NSPanel, so the app
 * the user was in stays frontmost. A panel is kept, hidden, once made, so it shows again at
 * once; a rebuild reloads it.
 */
export class MiniappPanels {
  private readonly panels = new Map<string, BrowserWindow>()
  private theme: 'light' | 'dark' = nativeTheme.shouldUseDarkColors ? 'dark' : 'light'

  /** Owlto's theme changed: panels kept and made from now on take its page color. */
  setTheme(theme: 'light' | 'dark'): void {
    this.theme = theme
    for (const panel of this.panels.values())
      if (!panel.isDestroyed()) panel.setBackgroundColor(PAGE_COLORS[theme])
  }

  /** Whether the app's panel is already made, so showing it needs no build. */
  has(appId: string): boolean {
    const panel = this.panels.get(appId)
    return Boolean(panel && !panel.isDestroyed())
  }

  isVisible(appId: string): boolean {
    const panel = this.panels.get(appId)
    return Boolean(panel && !panel.isDestroyed() && panel.isVisible())
  }

  /**
   * Shows the app's panel where the pointer is, making it first if needed, and tells the page
   * which app the user was in.
   */
  show(app: PanelApp, source: MiniappSourceApp | null): void {
    const made = this.panels.get(app.id)
    const panel = made && !made.isDestroyed() ? made : this.create(app)
    this.place(panel, app.size)
    const reveal = () => {
      if (panel.isDestroyed()) return
      panel.show()
      panel.focus()
      const open: MiniappPanelOpen = { appId: app.id, app: source }
      panel.webContents.send(MINIAPP_PANEL_OPEN_CHANNEL, open)
    }
    // A new panel waits for its first paint, so it never shows blank.
    if (panel === made) reveal()
    else panel.once('ready-to-show', reveal)
  }

  hide(appId: string): void {
    const panel = this.panels.get(appId)
    if (panel && !panel.isDestroyed() && panel.isVisible()) panel.hide()
  }

  /** Reloads the app's panel after a rebuild; a hidden one stays hidden. */
  appBuilt(appId: string): void {
    const panel = this.panels.get(appId)
    if (panel && !panel.isDestroyed()) panel.webContents.reload()
  }

  /** Every panel's contents, for checking who sent an IPC call. */
  contents(): WebContents[] {
    return [...this.panels.values()]
      .filter((panel) => !panel.isDestroyed())
      .map((panel) => panel.webContents)
  }

  /** The app a panel shows, by its contents; null for anything else. */
  appOf(contents: WebContents): string | null {
    for (const [appId, panel] of this.panels)
      if (!panel.isDestroyed() && panel.webContents === contents) return appId
    return null
  }

  /** Closes the app's window, such as when the app is deleted. */
  close(appId: string): void {
    const open = this.panels.get(appId)
    this.panels.delete(appId)
    if (open && !open.isDestroyed()) open.destroy()
  }

  closeAll(): void {
    for (const panel of this.panels.values()) if (!panel.isDestroyed()) panel.destroy()
    this.panels.clear()
  }

  /** Centers the panel on the display under the pointer, a little above the middle. */
  private place(panel: BrowserWindow, size: MiniappWindowSize): void {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const { x, y, width, height } = display.workArea
    const w = Math.min(size.width, width)
    const h = Math.min(size.height, height)
    panel.setContentBounds({
      x: Math.round(x + (width - w) / 2),
      y: Math.round(y + (height - h) / 3),
      width: w,
      height: h
    })
  }

  private create(app: PanelApp): BrowserWindow {
    const panel = new BrowserWindow({
      ...app.size,
      useContentSize: true,
      title: app.name,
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
      backgroundColor: PAGE_COLORS[this.theme],
      webPreferences: miniappWebPreferences()
    })
    panel.setAlwaysOnTop(true, 'floating')
    panel.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    panel.on('blur', () => {
      if (!panel.isDestroyed()) panel.hide()
    })
    panel.on('closed', () => {
      if (this.panels.get(app.id) === panel) this.panels.delete(app.id)
    })
    this.panels.set(app.id, panel)
    loadMiniappSurface(panel, 'panel', app.id)
    return panel
  }
}
