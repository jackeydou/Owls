import { randomUUID } from 'node:crypto'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { toFailure } from '@owlto/sdk/core/app/errors.js'
import { removeMiniapp } from '@owlto/sdk/core/miniapps/remove.js'
import type { MiniappService } from '@owlto/sdk/core/miniapps/service.js'
import { SHARE_FILE_LIMIT } from '@owlto/sdk/core/miniapps/share.js'
import type { MiniappSharing } from '@owlto/sdk/core/miniapps/sharing.js'
import type { MiniappSkillInstaller } from '@owlto/sdk/core/miniapps/skill.js'
import type { MiniappStore } from '@owlto/sdk/core/miniapps/store.js'
import type { Reply } from '@owlto/sdk/shared/app.js'
import {
  MINIAPP_ACCESS_CHANNEL,
  MINIAPP_ASK_CHANNEL,
  MINIAPP_SHARE_EXTENSION,
  MINIAPP_STREAM_CHANNEL,
  type MiniappAccessNeeded,
  type MiniappAppearance,
  type MiniappAsk,
  type MiniappCapability,
  type MiniappDetail,
  type MiniappShareExport,
  type MiniappShareImport,
  type MiniappShareOpen,
  type MiniappStreamText,
  miniappAnswerSchema,
  miniappAppSettingsUpdateSchema,
  miniappCallSchema,
  miniappGrantSchema,
  miniappIdSchema,
  miniappMacAccessSchema,
  miniappShareTokenSchema,
  miniappSkillTargetSchema
} from '@owlto/sdk/shared/miniapps.js'
import { app, BrowserWindow, dialog, ipcMain, type WebContents } from 'electron'
import { z } from 'zod'
import type { MiniappWindows } from './app-windows.js'
import type { MiniappBridge } from './bridge.js'
import { miniappDetail, saveMiniappSettings } from './details.js'
import type { MiniappHotkeys } from './hotkeys.js'
import type { MiniappOpener } from './open.js'
import type { MiniappPanels } from './panels.js'
import { MiniappAccessError, type MiniappSystem } from './system.js'

/**
 * The `miniapps-*` channels behind `window.owlto.miniapps`. The app's shared `handle` answers
 * only the main window, but the pages of app windows and floating panels call these too, so
 * they take their own handler that accepts the main frame of those windows and nothing else.
 */
export function registerMiniappsIpc(
  miniapps: MiniappService,
  bridge: MiniappBridge,
  store: MiniappStore,
  /** The mini apps experiment; every channel refuses while it is off. */
  enabled: () => boolean,
  windows: {
    main: () => WebContents | null
    apps: MiniappWindows
    panels: MiniappPanels
  },
  opener: MiniappOpener,
  hotkeys: MiniappHotkeys,
  system: MiniappSystem,
  /** Owlto's theme and language, for app windows and panels to show their app in. */
  appearance: () => MiniappAppearance,
  skill: MiniappSkillInstaller,
  sharing: MiniappSharing
): void {
  const handle = <T>(
    channel: string,
    action: (input: unknown, sender: WebContents) => T | Promise<T>
  ) => {
    ipcMain.handle(`owlto:${channel}`, async (event, input: unknown): Promise<Reply<T>> => {
      const allowed = [windows.main(), ...windows.panels.contents(), ...windows.apps.contents()]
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
  handle('miniapps-open', (input) => opener.open(miniappIdSchema.parse(input)))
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
  handle('miniapps-call', async (input, sender) => {
    const { appId, method, args, streamId } = miniappCallSchema.parse(input)
    // Only a window that shows this app may call for it; the main window shows none.
    const owner = windows.apps.appOf(sender) ?? windows.panels.appOf(sender)
    if (owner !== appId) throw new z.ZodError([])
    if (method === 'ping') return miniapps.call(appId, method, args)
    // A streamed answer goes back to the window that asked, under the page's own id.
    const onText = streamId
      ? (text: string) => {
          if (!sender.isDestroyed())
            sender.send(MINIAPP_STREAM_CHANNEL, { streamId, text } satisfies MiniappStreamText)
        }
      : undefined
    const panel = windows.panels.appOf(sender) === appId
    try {
      return await bridge.call(
        appId,
        method,
        args,
        (capability) => ask(sender, appId, capability),
        {
          onText,
          window: BrowserWindow.fromWebContents(sender),
          hidePanel: () => {
            if (panel) windows.panels.hide(appId)
          }
        }
      )
    } catch (error) {
      // The window offers to open the macOS setting; the app still gets the error.
      if (error instanceof MiniappAccessError && !sender.isDestroyed())
        sender.send(MINIAPP_ACCESS_CHANNEL, {
          appId,
          access: error.access
        } satisfies MiniappAccessNeeded)
      throw error
    }
  })
  // App settings live in the main window's sidebar; app windows cannot change their own.
  const fromMain = (sender: WebContents) => {
    if (sender !== windows.main()) throw new z.ZodError([])
  }
  const detail = (appId: string) =>
    miniappDetail(
      miniapps,
      store,
      { hotkeyStatus: (id) => hotkeys.status(id), macAccess: () => system.macAccess() },
      appId
    )
  handle('miniapps-detail', (input, sender): MiniappDetail => {
    fromMain(sender)
    return detail(miniappIdSchema.parse(input))
  })
  handle('miniapps-save-settings', (input, sender): MiniappDetail => {
    fromMain(sender)
    const { appId, ...settings } = miniappAppSettingsUpdateSchema.parse(input)
    const { hostsChanged, hotkeyChanged } = saveMiniappSettings(miniapps, store, appId, settings)
    // The page's policy is fixed when it loads, so new hosts need a reload to apply.
    if (hostsChanged) {
      windows.apps.appBuilt(appId)
      windows.panels.appBuilt(appId)
    }
    if (hotkeyChanged) hotkeys.sync(store.hotkeys())
    return detail(appId)
  })
  handle('miniapps-set-grant', (input, sender): MiniappDetail => {
    fromMain(sender)
    const { appId, capability, allowed } = miniappGrantSchema.parse(input)
    if (allowed) {
      // Only what the manifest declares can be allowed, as when the app asks for it itself.
      if (!(detail(appId).manifest?.permissions.includes(capability) ?? false))
        throw new Error(`This app does not declare the "${capability}" permission.`)
      store.grant(appId, capability)
    } else store.revoke(appId, capability)
    bridge.forgetDecline(appId, capability)
    return detail(appId)
  })
  // Only the user deletes an app, from its settings in the main window, after confirming there.
  handle('miniapps-remove', async (input, sender) => {
    fromMain(sender)
    await removeMiniapp(
      {
        miniapps,
        store,
        close: (appId) => {
          windows.apps.close(appId)
          windows.panels.close(appId)
        },
        forget: (appId) => {
          bridge.forgetApp(appId)
          system.forget(appId)
        },
        syncHotkeys: (entries) => hotkeys.sync(entries)
      },
      miniappIdSchema.parse(input)
    )
    return miniapps.list()
  })
  // From the settings dialog, or an app's window after a system call needed the access.
  handle('miniapps-open-system-settings', (input) =>
    system.openSettings(miniappMacAccessSchema.parse(input))
  )
  handle('miniapps-answer', (input, sender) => {
    const { askId, allow } = miniappAnswerSchema.parse(input)
    const waiting = asks.get(askId)
    if (waiting?.sender === sender) waiting.resolve(allow)
  })
  // Only the user, from the main window's Mini apps tab, writes into agents' skills folders.
  handle('miniapps-skill-targets', (_input, sender) => {
    fromMain(sender)
    return skill.targets()
  })
  handle('miniapps-skill-install', (input, sender) => {
    fromMain(sender)
    return skill.install(miniappSkillTargetSchema.parse(input))
  })
  handle('miniapps-skill-remove', (input, sender) => {
    fromMain(sender)
    return skill.remove(miniappSkillTargetSchema.parse(input))
  })
  // Sharing: only the user, from the main window, saves an app's source or installs one.
  const shareFilters = [{ name: 'Owlto app', extensions: [MINIAPP_SHARE_EXTENSION] }]
  let shareFolder: string | null = null
  const parentOf = (sender: WebContents) => BrowserWindow.fromWebContents(sender)
  handle('miniapps-share-export', async (input, sender): Promise<MiniappShareExport> => {
    fromMain(sender)
    const packed = await sharing.pack(miniappIdSchema.parse(input))
    if (packed.kind !== 'ready') return packed
    const options = {
      defaultPath: join(shareFolder ?? app.getPath('downloads'), packed.fileName),
      filters: shareFilters
    }
    const parent = parentOf(sender)
    const result = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { kind: 'canceled' }
    await writeFile(result.filePath, packed.text, 'utf8')
    shareFolder = dirname(result.filePath)
    return { kind: 'saved', fileName: basename(result.filePath) }
  })
  handle('miniapps-share-open', async (_input, sender): Promise<MiniappShareOpen> => {
    fromMain(sender)
    const options = {
      defaultPath: shareFolder ?? app.getPath('downloads'),
      properties: ['openFile' as const],
      filters: shareFilters
    }
    const parent = parentOf(sender)
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)
    const path = result.filePaths[0]
    if (result.canceled || !path) return { kind: 'canceled' }
    shareFolder = dirname(path)
    // Checked before reading, so a huge file is never loaded.
    if ((await stat(path)).size > SHARE_FILE_LIMIT) return { kind: 'invalid', problem: 'tooLarge' }
    return sharing.open(await readFile(path, 'utf8'))
  })
  handle('miniapps-share-import', (input, sender): Promise<MiniappShareImport> => {
    fromMain(sender)
    return sharing.install(miniappShareTokenSchema.parse(input))
  })
  handle('miniapps-appearance', () => appearance())
  handle('miniapps-hide-panel', (_input, sender) => {
    const appId = windows.panels.appOf(sender)
    if (appId) windows.panels.hide(appId)
  })
}
