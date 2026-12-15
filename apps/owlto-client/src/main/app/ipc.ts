import { writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Analytics } from '@owlto/sdk/core/analytics/service.js'
import { OwltoError, toFailure } from '@owlto/sdk/core/app/errors.js'
import type { OwltoHost } from '@owlto/sdk/core/app/host.js'
import { nodeOpenInPlatform, OpenInApps } from '@owlto/sdk/core/app/open-in.js'
import type { IpcHandle } from '@owlto/sdk/core/app/rpc.js'
import { startupGuide } from '@owlto/sdk/core/app/startup-guide.js'
import { featureFlagKeySchema } from '@owlto/sdk/shared/analytics.js'
import {
  type AppSettings,
  folderTargetSchema,
  providerSchema,
  type Reply,
  respondSchema,
  settingsUpdateSchema
} from '@owlto/sdk/shared/app.js'
import { attachmentSchema, stageAttachmentSchema } from '@owlto/sdk/shared/attachments.js'
import {
  automationEnableSchema,
  automationIdSchema,
  automationSaveSchema
} from '@owlto/sdk/shared/automations.js'
import {
  boardSaveSchema,
  cardCaptureSchema,
  cardIdSchema,
  cardRemoveSchema,
  cardSaveSchema
} from '@owlto/sdk/shared/cards.js'
import { feedbackInputSchema } from '@owlto/sdk/shared/feedback.js'
import { fileTargetSchema, openFileInSchema } from '@owlto/sdk/shared/file-preview.js'
import { gitHubTokenSchema } from '@owlto/sdk/shared/github.js'
import {
  memoryCategoryActionSchema,
  memoryExportSchema,
  memoryListSchema,
  memoryRemoveSchema,
  memorySaveSchema
} from '@owlto/sdk/shared/memory.js'
import { openWorkerInSchema } from '@owlto/sdk/shared/open-in.js'
import {
  cloneProjectSchema,
  createProjectSchema,
  saveProjectSchema
} from '@owlto/sdk/shared/projects.js'
import {
  archiveThreadSchema,
  createThreadSchema,
  forwardSchema,
  owltoProviderSchema,
  pendingMessageActionSchema,
  pinThreadSchema,
  renameThreadSchema,
  resolveBatchSchema,
  sendRouterSchema,
  setRouterKeySchema,
  threadItemsSchema,
  workerActionSchema
} from '@owlto/sdk/shared/router.js'
import { usageStatsRequestSchema } from '@owlto/sdk/shared/usage-stats.js'
import { app, type BrowserWindow, dialog, type IpcMainInvokeEvent, ipcMain, shell } from 'electron'
import { z } from 'zod'
import type { AppUpdater } from '../updates/updater.js'
import { macAppIcon } from './app-icon.js'
import { applyAppLogo } from './app-logo.js'

/**
 * Since Electron 43 an open dialog without `defaultPath` starts in Downloads and no longer
 * remembers the last folder, so pickers start where the user last was, or in their home folder.
 */
const executableFolder = (path: string | null) => (path ? dirname(path) : app.getPath('home'))
const workspacePathSchema = z.string().min(1).max(4096)

export type { IpcHandle } from '@owlto/sdk/core/app/rpc.js'

export function registerIpc(
  host: OwltoHost,
  getWindow: () => BrowserWindow | null,
  /** This device's id from the local database. */
  deviceId: string,
  updates: Pick<AppUpdater, 'snapshot' | 'check' | 'install' | 'channelChanged'>,
  settingsSaved: (settings: AppSettings, previous: AppSettings) => void,
  /** Null in builds without analytics. */
  analytics: Pick<Analytics, 'flag' | 'ipcSucceeded'> | null,
  firstRun = false
): IpcHandle {
  let lastProjectParent = app.getPath('home')
  const openIn = new OpenInApps(nodeOpenInPlatform(macAppIcon))
  const handle: IpcHandle = <T>(channel: string, action: (input: unknown) => T | Promise<T>) => {
    ipcMain.handle(
      `owlto:${channel}`,
      async (event: IpcMainInvokeEvent, input: unknown): Promise<Reply<T>> => {
        const window = getWindow()
        if (
          !window ||
          event.sender !== window.webContents ||
          event.senderFrame !== window.webContents.mainFrame
        ) {
          return { ok: false, error: { code: 'invalid_request', message: '' } }
        }
        try {
          const value = await action(input)
          analytics?.ipcSucceeded(channel, value)
          return { ok: true, value }
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof z.ZodError
                ? { code: 'invalid_request', message: '' }
                : toFailure(error)
          }
        }
      }
    )
  }
  // Only the first renderer snapshot can open the guide. Reloads and device changes cannot.
  const offerGuide = startupGuide(firstRun)
  handle('snapshot', () => {
    const snapshot = host.snapshot()
    return { ...snapshot, openGuide: offerGuide(snapshot.settings) }
  })
  handle('connect', () => host.connect())
  handle('connect-claude', () => host.connectClaude())
  handle('connect-cursor', () => host.connectCursor())
  handle('connect-antigravity', () => host.connectAntigravity())
  handle('disconnect-agent', (input) => host.disconnectAgent(providerSchema.parse(input)))
  handle('detect-agents', () => host.detectAgents())
  handle('settings', (input) => {
    const previous = host.snapshot().settings
    const saved = host.saveSettings({ ...previous, ...settingsUpdateSchema.parse(input) })
    if (saved.appLogo !== previous.appLogo) applyAppLogo(saved.appLogo, getWindow())
    if (saved.updateChannel !== previous.updateChannel) updates.channelChanged()
    settingsSaved(saved, previous)
    return saved
  })
  handle('profile', (input) => host.saveProfile(input))
  handle('profile-github-avatar', () => host.applyGitHubAvatar())
  handle('device-id', () => deviceId)
  handle('feature-flag', (input) => {
    const key = featureFlagKeySchema.parse(input)
    return analytics ? analytics.flag(key) : null
  })
  handle('respond', (input) => host.respond(respondSchema.parse(input)))
  handle('router-create', (input) => host.createThread(createThreadSchema.parse(input)))
  handle('router-items', (input) => host.threadItems(threadItemsSchema.parse(input)))
  handle('router-send', (input) => host.sendRouter(sendRouterSchema.parse(input)))
  handle('attachment-stage', (input) => host.stageAttachment(stageAttachmentSchema.parse(input)))
  handle('attachment-preview', (input) => host.attachmentPreview(attachmentSchema.parse(input)))
  handle('attachment-open', async (input) => {
    const failure = await shell.openPath(await host.attachmentPath(attachmentSchema.parse(input)))
    if (failure) throw new OwltoError('native_error', 'The file could not be opened.')
  })
  handle('router-forward', (input) => host.forward(forwardSchema.parse(input)))
  handle('router-interrupt', (input) => host.interruptRouter(z.string().uuid().parse(input)))
  handle('router-archive', (input) => host.archiveThread(archiveThreadSchema.parse(input)))
  handle('router-rename', (input) => host.renameThread(renameThreadSchema.parse(input)))
  handle('router-pin', (input) => host.pinThread(pinThreadSchema.parse(input)))
  handle('router-delete', async (input) => {
    const routerId = z.string().uuid().parse(input)
    const chinese = host.snapshot().settings.language === 'zh-CN'
    const result = await dialog.showMessageBox({
      type: 'warning',
      message: chinese ? '彻底删除这个 Thread？' : 'Delete this thread for good?',
      detail: chinese
        ? '对话和它的 Worker 记录会被删除，无法恢复。已提交到分支的内容会保留。'
        : 'Its conversation and worker records are deleted and cannot be restored. Commits on branches are kept.',
      buttons: chinese ? ['取消', '删除'] : ['Cancel', 'Delete'],
      defaultId: 0,
      cancelId: 0
    })
    if (result.response !== 1) return false
    host.deleteThread(routerId)
    return true
  })
  handle('router-resolve-batch', (input) => host.resolveBatch(resolveBatchSchema.parse(input)))
  handle('router-discard-worktree', async (input) => {
    const request = workerActionSchema.parse(input)
    const chinese = host.snapshot().settings.language === 'zh-CN'
    const result = await dialog.showMessageBox({
      type: 'warning',
      message: chinese ? '丢弃这个 worktree？' : 'Discard this worktree?',
      detail: chinese
        ? '这会删除 worktree 中未提交的修改，无法恢复。已提交到分支的内容会保留。'
        : 'This deletes its uncommitted changes and cannot be undone. Commits on its branch are kept.',
      buttons: chinese ? ['取消', '丢弃'] : ['Cancel', 'Discard'],
      defaultId: 0,
      cancelId: 0
    })
    if (result.response === 1) await host.discardWorktree(request)
  })
  handle('router-stop-worker', (input) => host.stopWorker(workerActionSchema.parse(input)))
  handle('router-resolve-worker', (input) => host.resolveWorker(workerActionSchema.parse(input)))
  handle('router-steer-pending', (input) =>
    host.steerPending(pendingMessageActionSchema.parse(input))
  )
  handle('router-drop-pending', (input) =>
    host.dropPending(pendingMessageActionSchema.parse(input))
  )
  handle('router-remove-worker', async (input) => {
    const request = workerActionSchema.parse(input)
    const chinese = host.snapshot().settings.language === 'zh-CN'
    const result = await dialog.showMessageBox({
      type: 'question',
      message: chinese ? '移除这个 Worker？' : 'Remove this worker?',
      detail: chinese
        ? '已提交到分支的内容会保留，有未提交修改的 worktree 也会保留。'
        : 'Commits on its branch are kept, and so is a worktree with uncommitted changes.',
      buttons: chinese ? ['取消', '移除'] : ['Cancel', 'Remove'],
      defaultId: 0,
      cancelId: 0
    })
    if (result.response === 1) host.removeWorker(request)
  })
  handle('open-in-apps', () => openIn.list())
  handle('open-worker-in', (input) => {
    const { appId, ...worker } = openWorkerInSchema.parse(input)
    return openIn.open(appId, host.workerFolder(worker))
  })
  handle('file-preview', (input) => host.previewFile(fileTargetSchema.parse(input)))
  handle('open-file-in', async (input) => {
    const request = openFileInSchema.parse(input)
    const path = await host.previewedPath(request.path)
    if (request.appId === 'finder') return shell.showItemInFolder(path)
    return openIn.openFile(request.appId, path)
  })
  handle('router-providers', () => host.routerProviders())
  handle('router-set-key', (input) => host.setRouterKey(setRouterKeySchema.parse(input)))
  handle('router-remove-key', (input) => host.removeRouterKey(owltoProviderSchema.parse(input)))
  handle('github-sign-in', () => host.gitHubSignIn())
  handle('github-connect-cli', () => host.gitHubConnectCli())
  handle('github-connect-token', (input) => host.gitHubConnectToken(gitHubTokenSchema.parse(input)))
  handle('github-cancel-sign-in', () => host.gitHubCancelSignIn())
  handle('github-sign-out', () => host.gitHubSignOut())
  handle('github-watch-worker', (input) => host.watchWorkerGitHub(workerActionSchema.parse(input)))
  handle('github-unwatch-worker', (input) =>
    host.unwatchWorkerGitHub(workerActionSchema.parse(input))
  )
  handle('feedback-diagnostics', () => host.feedbackDiagnostics())
  handle('feedback-send', (input) => host.sendFeedback(feedbackInputSchema.parse(input)))
  handle('agent-usage', (input) => host.usage(z.boolean().parse(input)))
  handle('usage-stats', (input) => host.usageStats(usageStatsRequestSchema.parse(input)))
  handle('memory-list', (input) => host.memoryList(memoryListSchema.parse(input)))
  handle('memory-overview', () => host.memoryOverview())
  handle('memory-save', (input) => host.memorySave(memorySaveSchema.parse(input)))
  handle('memory-remove', (input) => host.memoryRemove(memoryRemoveSchema.parse(input)))
  handle('memory-category', (input) => host.memoryCategory(memoryCategoryActionSchema.parse(input)))
  handle('memory-run', () => host.memoryRunNow())
  handle('memory-dream-thread', (input) => host.memoryDreamThread(z.string().uuid().parse(input)))
  handle('memory-runs', () => host.memoryRuns())
  handle('cards-library', () => host.cardLibrary())
  handle('cards-save', (input) => host.cardSave(cardSaveSchema.parse(input)))
  handle('cards-capture', (input) => host.cardCapture(cardCaptureSchema.parse(input)))
  handle('cards-remove', (input) => host.cardRemove(cardRemoveSchema.parse(input)))
  handle('cards-save-board', (input) => host.boardSave(boardSaveSchema.parse(input)))
  handle('cards-remove-board', (input) => host.boardRemove(cardIdSchema.parse(input)))
  handle('cards-reveal', (input) => {
    shell.showItemInFolder(host.cardFilePath(cardIdSchema.parse(input)))
  })
  handle('automations-list', () => host.automationList())
  handle('automations-save', (input) => host.automationSave(automationSaveSchema.parse(input)))
  handle('automations-enable', (input) =>
    host.automationEnable(automationEnableSchema.parse(input))
  )
  handle('automations-remove', (input) => host.automationRemove(automationIdSchema.parse(input)))
  handle('automations-run', (input) => host.automationRun(automationIdSchema.parse(input)))
  handle('updates-snapshot', () => updates.snapshot())
  handle('updates-check', () => updates.check())
  handle('updates-install', () => updates.install())
  handle('memory-export', async (input) => {
    const format = memoryExportSchema.parse(input)
    const text = host.memoryExport(format)
    const window = getWindow()
    const options = {
      defaultPath: format === 'json' ? 'owlto-memory.json' : 'owlto-memory.md',
      filters: [
        format === 'json'
          ? { name: 'JSON', extensions: ['json'] }
          : { name: 'Markdown', extensions: ['md'] }
      ]
    }
    const result = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return false
    await writeFile(result.filePath, text, 'utf8')
    return true
  })
  handle('cancel-sign-in', () => host.cancelSignIn())
  handle('sign-in', async () => {
    await shell.openExternal(await host.signIn())
  })
  handle('pick-project', async () => {
    const result = await dialog.showOpenDialog({
      defaultPath: lastProjectParent,
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || !result.filePaths[0]) return null
    lastProjectParent = dirname(result.filePaths[0])
    return host.addProject(result.filePaths[0])
  })
  handle('home-folder', () => app.getPath('home'))
  handle('reveal-folder', async (input) => {
    const failure = await shell.openPath(host.folderFor(folderTargetSchema.parse(input)))
    if (failure) throw new OwltoError('request_unavailable', failure)
  })
  handle('projects-folder', () => host.projectsFolder())
  handle('choose-projects-folder', async () => {
    const result = await dialog.showOpenDialog({
      defaultPath: host.projectsFolder(),
      properties: ['openDirectory', 'createDirectory']
    })
    return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
  })
  handle('workspace-folder', () => host.workspaceFolder())
  handle('select-workspace-folder', async () => {
    const result = await dialog.showOpenDialog({
      defaultPath: host.workspaceFolder(),
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || !result.filePaths[0]) return null
    return host.setWorkspaceFolder(result.filePaths[0])
  })
  handle('reset-workspace-folder', () => host.setWorkspaceFolder(null))
  handle('apps-folder', () => host.appsFolder())
  handle('select-apps-folder', async () => {
    const result = await dialog.showOpenDialog({
      defaultPath: host.appsFolder(),
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || !result.filePaths[0]) return null
    return host.setAppsFolder(result.filePaths[0])
  })
  handle('reset-apps-folder', () => host.setAppsFolder(null))
  handle('workspace-listing', () => host.workspaceListing())
  handle('promote-workspace-folder', (input) =>
    host.promoteWorkspaceFolder(workspacePathSchema.parse(input))
  )
  handle('dismiss-workspace-folder', (input) =>
    host.dismissWorkspaceFolder(workspacePathSchema.parse(input))
  )
  handle('merge-into-workspace', (input) =>
    host.mergeIntoWorkspace(saveProjectSchema.shape.id.parse(input))
  )
  handle('clone-project', (input) => host.cloneProject(cloneProjectSchema.parse(input)))
  handle('create-project', (input) => host.createProject(createProjectSchema.parse(input)))
  handle('save-project', (input) => host.saveProject(saveProjectSchema.parse(input)))
  handle('project-git-refs', (input) =>
    host.projectGitRefs(saveProjectSchema.shape.id.parse(input))
  )
  handle('select-executable', async () => {
    const result = await dialog.showOpenDialog({
      defaultPath: executableFolder(host.snapshot().settings.executablePath),
      properties: ['openFile', 'showHiddenFiles']
    })
    if (result.canceled || !result.filePaths[0]) return null
    host.saveSettings({ ...host.snapshot().settings, executablePath: result.filePaths[0] })
    return host.connect()
  })
  handle('select-claude-executable', async () => {
    const result = await dialog.showOpenDialog({
      defaultPath: executableFolder(host.snapshot().settings.claudeExecutablePath),
      properties: ['openFile', 'showHiddenFiles']
    })
    if (result.canceled || !result.filePaths[0]) return null
    host.saveSettings({ ...host.snapshot().settings, claudeExecutablePath: result.filePaths[0] })
    return host.connectClaude()
  })
  handle('select-cursor-executable', async () => {
    const result = await dialog.showOpenDialog({
      defaultPath: executableFolder(host.snapshot().settings.cursorExecutablePath),
      properties: ['openFile', 'showHiddenFiles']
    })
    if (result.canceled || !result.filePaths[0]) return null
    host.saveSettings({ ...host.snapshot().settings, cursorExecutablePath: result.filePaths[0] })
    return host.connectCursor()
  })
  handle('select-antigravity-executable', async () => {
    const result = await dialog.showOpenDialog({
      defaultPath: executableFolder(host.snapshot().settings.antigravityExecutablePath),
      properties: ['openFile', 'showHiddenFiles']
    })
    if (result.canceled || !result.filePaths[0]) return null
    host.saveSettings({
      ...host.snapshot().settings,
      antigravityExecutablePath: result.filePaths[0]
    })
    return host.connectAntigravity()
  })
  return handle
}
