import type { MiniappService } from '@owlto/sdk/core/miniapps/service.js'
import type { MiniappOpen } from '@owlto/sdk/shared/miniapps.js'
import { app } from 'electron'
import type { MiniappWindows } from './app-windows.js'
import type { MiniappPanels } from './panels.js'
import type { MiniappSystem } from './system.js'

/**
 * Opens mini apps in the surface their manifest asks for: their own window, or a floating
 * panel. An app is built first, since the agent may have changed it, except a panel that is
 * already made: it shows at once with its state, and every build reloads it anyway. A hotkey
 * toggles a panel.
 */
export function miniappOpener(deps: {
  miniapps: MiniappService
  windows: MiniappWindows
  panels: MiniappPanels
  system: MiniappSystem
  /** Whether `appId` declares the `selection` permission, so its selection is read on open. */
  readsSelection: (appId: string) => boolean
}) {
  const { miniapps, windows, panels, system, readsSelection } = deps
  const open = async (appId: string): Promise<MiniappOpen> => {
    const summary = miniapps.list().find((candidate) => candidate.id === appId)
    if (!summary) throw new Error('That mini app does not exist.')
    // Before anything takes focus: the app in front is the one system calls act on.
    system.remember(appId)
    // Also before: ⌘C must reach that app, not the panel. It runs while the app builds.
    const selected = readsSelection(appId) ? system.readSelection(appId) : null
    const surface = miniapps.surface(appId)
    if (!(surface.kind === 'panel' && panels.has(appId))) {
      const built = await miniapps.build(appId)
      if (!built.ok) return { opened: false, build: built }
    }
    await selected
    if (surface.kind === 'panel')
      panels.show({ id: appId, name: summary.name, size: surface.size }, system.source(appId))
    else windows.open({ id: appId, name: summary.name, size: surface.size })
    return { opened: true }
  }
  return {
    /** From Owlto's list or a Router card. */
    open,
    /** From the app's global hotkey, whatever app is in front. */
    pressed: (appId: string) => {
      if (panels.isVisible(appId)) {
        panels.hide(appId)
        return
      }
      void open(appId)
        .then((result) => {
          // A panel floats without taking Owlto forward; a window comes forward with Owlto.
          if (result.opened && miniapps.surface(appId).kind === 'window') {
            app.focus({ steal: true })
          }
        })
        .catch(() => {})
    }
  }
}

export type MiniappOpener = ReturnType<typeof miniappOpener>
