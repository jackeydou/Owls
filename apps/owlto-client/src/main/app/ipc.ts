import { writeFile } from 'node:fs/promises'
import type { Analytics } from '@owlto/sdk/core/analytics/service.js'
import { OwltoError } from '@owlto/sdk/core/app/errors.js'
import type { OwltoHost } from '@owlto/sdk/core/app/host.js'
import { nodeOpenInPlatform, OpenInApps } from '@owlto/sdk/core/app/open-in.js'
import { type HostUi, type IpcHandle, rpcReply } from '@owlto/sdk/core/app/rpc.js'
import { openFileInSchema } from '@owlto/sdk/shared/file-preview.js'
import { openWorkerInSchema } from '@owlto/sdk/shared/open-in.js'
import { app, type BrowserWindow, dialog, type IpcMainInvokeEvent, ipcMain, shell } from 'electron'
import { macAppIcon } from './app-icon.js'

export type { IpcHandle } from '@owlto/sdk/core/app/rpc.js'

/** Native dialogs and the OS shell, for the methods that need the desktop. */
export function electronUi(getWindow: () => BrowserWindow | null): HostUi {
  const pick = async (defaultPath: string, folder: boolean) => {
    const result = await dialog.showOpenDialog({
      defaultPath,
      properties: folder ? ['openDirectory', 'createDirectory'] : ['openFile', 'showHiddenFiles']
    })
    return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
  }
  return {
    confirm: async (request) => {
      const result = await dialog.showMessageBox({
        type: request.kind,
        message: request.message,
        detail: request.detail,
        buttons: [request.cancel, request.confirm],
        defaultId: 0,
        cancelId: 0
      })
      return result.response === 1
    },
    pickFolder: (defaultPath) => pick(defaultPath, true),
    pickFile: (defaultPath) => pick(defaultPath, false),
    saveText: async (defaultName, filter, text) => {
      const window = getWindow()
      const options = { defaultPath: defaultName, filters: [filter] }
      const result = window
        ? await dialog.showSaveDialog(window, options)
        : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return false
      await writeFile(result.filePath, text, 'utf8')
      return true
    },
    openPath: async (path) => {
      const failure = await shell.openPath(path)
      if (failure) throw new OwltoError('native_error', 'The file could not be opened.')
    },
    revealPath: (path) => shell.showItemInFolder(path),
    openExternal: (url) => shell.openExternal(url),
    homeFolder: () => app.getPath('home')
  }
}

/** Registers methods on `ipcMain`; only the main window's top frame may call them. */
export function electronIpcHandle(
  getWindow: () => BrowserWindow | null,
  /** Null in builds without analytics. */
  analytics: Pick<Analytics, 'ipcSucceeded'> | null
): IpcHandle {
  return <T>(channel: string, action: (input: unknown) => T | Promise<T>) => {
    ipcMain.handle(`owlto:${channel}`, async (event: IpcMainInvokeEvent, input: unknown) => {
      const window = getWindow()
      if (
        !window ||
        event.sender !== window.webContents ||
        event.senderFrame !== window.webContents.mainFrame
      ) {
        return { ok: false, error: { code: 'invalid_request', message: '' } }
      }
      const reply = await rpcReply(action, input)
      if (reply.ok) analytics?.ipcSucceeded(channel, reply.value)
      return reply
    })
  }
}

/** The methods only the Mac app has: opening a worker or a file in another installed app. */
export function registerDesktopIpc(handle: IpcHandle, host: OwltoHost): void {
  const openIn = new OpenInApps(nodeOpenInPlatform(macAppIcon))
  handle('open-in-apps', () => openIn.list())
  handle('open-worker-in', async (input) => {
    const { appId, ...worker } = openWorkerInSchema.parse(input)
    return openIn.open(appId, await host.workerFolder(worker))
  })
  handle('open-file-in', async (input) => {
    const request = openFileInSchema.parse(input)
    const path = await host.previewedPath(request.path)
    if (request.appId === 'finder') return shell.showItemInFolder(path)
    return openIn.openFile(request.appId, path)
  })
}
