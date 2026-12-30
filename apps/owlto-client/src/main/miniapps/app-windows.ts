import type { MiniappWindowSize } from '@owlto/sdk/core/miniapps/service.js'
import { BrowserWindow } from 'electron'
import { MiniappWindowMap, miniappWebPreferences } from './surface.js'

/**
 * Each mini app's own window (spike): an ordinary window, one per app, opened from the
 * sidebar's list. Opening an app whose window is already up brings that window forward.
 */
export class MiniappWindows extends MiniappWindowMap {
  open(app: { id: string; name: string; size: MiniappWindowSize }): void {
    const open = this.live(app.id)
    if (open) {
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
    this.track(app.id, 'app', window)
  }
}
