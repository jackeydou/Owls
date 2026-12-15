import type { AppStoreWatcherDeps } from '@owlto/sdk/core/app-store/watcher.js'
import type { AscChanged } from '@owlto/sdk/shared/app-store.js'
import { app, BrowserWindow, Notification } from 'electron'

/**
 * The Electron side of `AppStoreWatcher`: a native notification that opens the project's
 * App Store panel when clicked, and an event that marks the App Store tab.
 */
export function electronAppStoreNotices(
  window: () => BrowserWindow | null
): Pick<AppStoreWatcherDeps, 'notify' | 'changed'> {
  // Electron drops a notification's click handler once nothing references it.
  const live = new Set<Notification>()
  const send = (channel: string, payload: AscChanged) => {
    const target = window()
    if (target && !target.isDestroyed()) target.webContents.send(channel, payload)
  }
  return {
    changed: (projectId) => send('owlto:asc-changed', { projectId }),
    notify: (projectId, notice) => {
      if (BrowserWindow.getFocusedWindow() || !Notification.isSupported()) return
      const notification = new Notification({ title: notice.title, body: notice.body })
      const release = () => live.delete(notification)
      notification.on('click', () => {
        release()
        const target = window()
        if (!target || target.isDestroyed()) return
        if (target.isMinimized()) target.restore()
        target.show()
        target.focus()
        if (process.platform === 'darwin') app.focus({ steal: true })
        send('owlto:asc-open', { projectId })
      })
      notification.on('close', release)
      live.add(notification)
      notification.show()
    }
  }
}
