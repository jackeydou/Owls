import { randomUUID } from 'node:crypto'
import { ipcMain, type WebContents } from 'electron'
import { z } from 'zod'
import type { Reply } from '../../shared/app.js'
import {
  MINIAPP_ASK_CHANNEL,
  type MiniappAsk,
  type MiniappCapability,
  type MiniappOpen,
  miniappAnswerSchema,
  miniappCallSchema,
  miniappIdSchema
} from '../../shared/miniapps.js'
import { toFailure } from '../app/errors.js'
import type { MiniappWindows } from './app-windows.js'
import type { MiniappBridge } from './bridge.js'
import type { QuickWindow } from './quick-window.js'
import type { MiniappService } from './service.js'

/**
 * The `miniapps-*` channels behind `window.owlto.miniapps`. The app's shared `handle` answers
 * only the main window, but the pages of app windows and the Quick Window call these too, so
 * they take their own handler that accepts the main frame of those windows and nothing else.
 */
export function registerMiniappsIpc(
  miniapps: MiniappService,
  bridge: MiniappBridge,
  /** The mini apps experiment; every channel refuses while it is off. */
  enabled: () => boolean,
  windows: {
    main: () => WebContents | null
    apps: MiniappWindows
    quick: () => QuickWindow | null
  }
): void {
  const handle = <T>(
    channel: string,
    action: (input: unknown, sender: WebContents) => T | Promise<T>
  ) => {
    ipcMain.handle(`owlto:${channel}`, async (event, input: unknown): Promise<Reply<T>> => {
      const allowed = [
        windows.main(),
        windows.quick()?.contents() ?? null,
        ...windows.apps.contents()
      ]
      if (
        !allowed.some(
          (contents) =>
            contents && event.sender === contents && event.senderFrame === contents.mainFrame
        )
      ) {
        return { ok: false, error: { code: 'invalid_request', message: '' } }
      }
      if (!enabled()) return { ok: false, error: { code: 'request_unavailable', message: '' } }
      try {
        return { ok: true, value: await action(input, event.sender) }
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof z.ZodError
              ? { code: 'invalid_request', message: '' }
              : toFailure(error)
        }
      }
    })
  }
  handle('miniapps-list', () => miniapps.list())
  handle('miniapps-build', (input) => miniapps.build(miniappIdSchema.parse(input)))
  handle('miniapps-open', async (input): Promise<MiniappOpen> => {
    const appId = miniappIdSchema.parse(input)
    const app = miniapps.list().find((candidate) => candidate.id === appId)
    if (!app) throw new Error('That mini app does not exist.')
    // Built on every open for now: a build takes tens of milliseconds and the agent may have
    // changed the code since.
    const build = await miniapps.build(appId)
    if (!build.ok) return { opened: false, build }
    windows.apps.open({ id: appId, name: app.name, size: miniapps.windowSize(appId) })
    return { opened: true }
  })
  // Questions waiting in an app's window, by id. A window that closes or reloads answers no.
  const asks = new Map<string, { sender: WebContents; resolve: (allow: boolean) => void }>()
  const ask = (sender: WebContents, appId: string, capability: MiniappCapability) =>
    new Promise<boolean>((resolve) => {
      const askId = randomUUID()
      const settle = (allow: boolean) => {
        if (!asks.delete(askId)) return
        sender.off('destroyed', decline)
        sender.off('did-start-loading', decline)
        resolve(allow)
      }
      const decline = () => settle(false)
      asks.set(askId, { sender, resolve: settle })
      sender.once('destroyed', decline)
      sender.once('did-start-loading', decline)
      sender.send(MINIAPP_ASK_CHANNEL, { askId, appId, capability } satisfies MiniappAsk)
    })
  handle('miniapps-call', (input, sender) => {
    const { appId, method, args } = miniappCallSchema.parse(input)
    // Only a window that shows this app may call for it; the main window shows none.
    const owner = windows.apps.appOf(sender) ?? windows.quick()?.appFor(sender) ?? null
    if (owner !== appId) throw new z.ZodError([])
    if (method === 'ping') return miniapps.call(appId, method, args)
    return bridge.call(appId, method, args, (capability) => ask(sender, appId, capability))
  })
  handle('miniapps-answer', (input, sender) => {
    const { askId, allow } = miniappAnswerSchema.parse(input)
    const waiting = asks.get(askId)
    if (waiting?.sender === sender) waiting.resolve(allow)
  })
  handle('miniapps-hide-quick', () => windows.quick()?.hide())
}
