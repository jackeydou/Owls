import { dirname } from 'node:path'
import { z } from 'zod'
import { featureFlagKeySchema } from '../../shared/analytics.js'
import {
  type AppSettings,
  folderTargetSchema,
  providerSchema,
  type Reply,
  respondSchema,
  settingsUpdateSchema
} from '../../shared/app.js'
import { attachmentSchema, stageAttachmentSchema } from '../../shared/attachments.js'
import {
  automationEnableSchema,
  automationIdSchema,
  automationSaveSchema,
  automationScopeSchema
} from '../../shared/automations.js'
import {
  boardSaveSchema,
  cardCaptureSchema,
  cardIdSchema,
  cardRemoveSchema,
  cardRetagSchema,
  cardSaveSchema
} from '../../shared/cards.js'
import { feedbackInputSchema } from '../../shared/feedback.js'
import { fileRefsCheckSchema, fileTargetSchema } from '../../shared/file-preview.js'
import { gitHubTokenSchema } from '../../shared/github.js'
import { goalActionSchema, goalListSchema } from '../../shared/goals.js'
import {
  memoryCategoryActionSchema,
  memoryExportSchema,
  memoryListSchema,
  memoryRemoveSchema,
  memorySaveSchema
} from '../../shared/memory.js'
import {
  openArtifactsConnectKeySchema,
  openArtifactsServerSchema
} from '../../shared/openartifacts.js'
import {
  cloneProjectSchema,
  createProjectSchema,
  saveProjectSchema
} from '../../shared/projects.js'
import {
  archiveThreadSchema,
  createChannelSchema,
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
  updateChannelSchema,
  workerActionSchema
} from '../../shared/router.js'
import {
  toolkitImportMcpJsonSchema,
  toolkitItemSchema,
  toolkitSaveMcpSchema,
  toolkitSetAgentsSchema,
  toolkitTestMcpSchema
} from '../../shared/toolkit.js'
import type { UpdateSnapshot } from '../../shared/updates.js'
import { usageStatsRequestSchema } from '../../shared/usage-stats.js'
import type { Analytics } from '../analytics/service.js'
import { toFailure } from './errors.js'
import type { OwltoHost } from './host.js'
import { startupGuide } from './startup-guide.js'

/**
 * The methods every Owlto window calls, one table for every host: the Electron app
 * registers them on `ipcMain`, the server on its sockets. What only a desktop can do
 * (native dialogs, Finder, opening files) goes through `HostUi`.
 */
export type IpcHandle = <T>(channel: string, action: (input: unknown) => T | Promise<T>) => void

/** A yes/no question, such as "Delete this thread for good?". */
export type ConfirmRequest = {
  kind: 'warning' | 'question'
  message: string
  detail: string
  confirm: string
  cancel: string
}

/** What the host's own UI does for a method: dialogs and handing paths to the OS. */
export type HostUi = {
  confirm(request: ConfirmRequest): Promise<boolean>
  /** A folder the user picked, or null when they cancelled. */
  pickFolder(defaultPath: string): Promise<string | null>
  /** A file the user picked, or null when they cancelled. */
  pickFile(defaultPath: string): Promise<string | null>
  /** Saves `text` where the user chooses; false when they cancelled. */
  saveText(
    defaultName: string,
    filter: { name: string; extensions: string[] },
    text: string
  ): Promise<boolean>
  /** Opens a file or folder in its default app; throws an `OwltoError` when it cannot. */
  openPath(path: string): Promise<void>
  /** Shows a file in the file manager. */
  revealPath(path: string): void
  openExternal(url: string): Promise<void>
  homeFolder(): string
}

/** The update channel's calls; a host without in-app updates answers `unsupported`. */
export type RpcUpdates = Pick<
  { snapshot(): UpdateSnapshot; check(): unknown; install(): unknown; channelChanged(): void },
  'snapshot' | 'check' | 'install' | 'channelChanged'
>

export type CoreRpcDeps = {
  host: OwltoHost
  ui: HostUi
  /** This device's id from the local database. */
  deviceId: string
  updates: RpcUpdates
  settingsSaved: (settings: AppSettings, previous: AppSettings) => void
  /** Null in builds without analytics. */
  analytics: Pick<Analytics, 'flag'> | null
  firstRun: boolean
}

const workspacePathSchema = z.string().min(1).max(4096)

/**
 * Pickers start where the executable is, or in the home folder: since Electron 43 a dialog
 * without `defaultPath` starts in Downloads.
 */
const executableFolder = (ui: HostUi, path: string | null) =>
  path ? dirname(path) : ui.homeFolder()

export function registerCoreRpc(handle: IpcHandle, deps: CoreRpcDeps): void {
  const { host, ui, deviceId, updates, settingsSaved, analytics, firstRun } = deps
  let lastProjectParent = ui.homeFolder()
  // Only the first renderer snapshot can open the guide. Reloads and device changes cannot.
  const offerGuide = startupGuide(firstRun)
  handle('snapshot', () => {
    const snapshot = host.snapshot()
    return { ...snapshot, openGuide: offerGuide(snapshot.settings) }
  })
  handle('session', (input) => host.session(z.string().uuid().parse(input)))
  handle('connect', () => host.connect())
  handle('connect-claude', () => host.connectClaude())
  handle('connect-cursor', () => host.connectCursor())
  handle('connect-antigravity', () => host.connectAntigravity())
  handle('disconnect-agent', (input) => host.disconnectAgent(providerSchema.parse(input)))
  handle('detect-agents', () => host.detectAgents())
  handle('settings', (input) => {
    const previous = host.snapshot().settings
    const saved = host.saveSettings({ ...previous, ...settingsUpdateSchema.parse(input) })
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
    await ui.openPath(await host.attachmentPath(attachmentSchema.parse(input)))
  })
  handle('router-forward', (input) => host.forward(forwardSchema.parse(input)))
  handle('router-interrupt', (input) => host.interruptRouter(z.string().uuid().parse(input)))
  handle('router-archive', (input) => host.archiveThread(archiveThreadSchema.parse(input)))
  handle('router-rename', (input) => host.renameThread(renameThreadSchema.parse(input)))
  handle('router-pin', (input) => host.pinThread(pinThreadSchema.parse(input)))
  handle('channel-create', (input) => host.createChannel(createChannelSchema.parse(input)))
  handle('channel-update', (input) => host.updateChannel(updateChannelSchema.parse(input)))
  /** Asks before a thread or channel is deleted for good; `channel` is the channel's name. */
  const confirmDelete = (channel: string | null) => {
    const chinese = host.snapshot().settings.language === 'zh-CN'
    return ui.confirm({
      kind: 'warning',
      message:
        channel !== null
          ? chinese
            ? `彻底删除频道 #${channel}？`
            : `Delete #${channel} for good?`
          : chinese
            ? '彻底删除这个 Thread？'
            : 'Delete this thread for good?',
      detail:
        channel !== null
          ? chinese
            ? '频道的指令、里面所有 Thread 和 Worker 记录都会被删除，无法恢复。已提交到分支的内容会保留。'
            : 'Its instructions, every thread in it, and their worker records are deleted and cannot be restored. Commits on branches are kept.'
          : chinese
            ? '对话和它的 Worker 记录会被删除，无法恢复。已提交到分支的内容会保留。'
            : 'Its conversation and worker records are deleted and cannot be restored. Commits on branches are kept.',
      cancel: chinese ? '取消' : 'Cancel',
      confirm: chinese ? '删除' : 'Delete'
    })
  }
  handle('router-delete', async (input) => {
    const routerId = z.string().uuid().parse(input)
    const channel = host.snapshot().routers.find((r) => r.id === routerId)?.channel
    if (!(await confirmDelete(channel?.name ?? null))) return false
    host.deleteThread(routerId)
    return true
  })
  // Another Mac's channel is deleted there; this Mac only asks first.
  handle('channel-confirm-delete', (input) =>
    confirmDelete(createChannelSchema.shape.name.parse(input))
  )
  handle('router-resolve-batch', (input) => host.resolveBatch(resolveBatchSchema.parse(input)))
  handle('router-discard-worktree', async (input) => {
    const request = workerActionSchema.parse(input)
    const chinese = host.snapshot().settings.language === 'zh-CN'
    const confirmed = await ui.confirm({
      kind: 'warning',
      message: chinese ? '丢弃这个 worktree？' : 'Discard this worktree?',
      detail: chinese
        ? '这会删除 worktree 中未提交的修改，无法恢复。已提交到分支的内容会保留。'
        : 'This deletes its uncommitted changes and cannot be undone. Commits on its branch are kept.',
      cancel: chinese ? '取消' : 'Cancel',
      confirm: chinese ? '丢弃' : 'Discard'
    })
    if (confirmed) await host.discardWorktree(request)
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
    const confirmed = await ui.confirm({
      kind: 'question',
      message: chinese ? '移除这个 Worker？' : 'Remove this worker?',
      detail: chinese
        ? '已提交到分支的内容会保留，有未提交修改的 worktree 也会保留。'
        : 'Commits on its branch are kept, and so is a worktree with uncommitted changes.',
      cancel: chinese ? '取消' : 'Cancel',
      confirm: chinese ? '移除' : 'Remove'
    })
    if (confirmed) host.removeWorker(request)
  })
  handle('file-preview', (input) => host.previewFile(fileTargetSchema.parse(input)))
  handle('file-refs-check', (input) => host.checkFileRefs(fileRefsCheckSchema.parse(input)))
  handle('router-providers', () => host.routerProviders())
  handle('router-set-key', (input) => host.setRouterKey(setRouterKeySchema.parse(input)))
  handle('router-remove-key', (input) => host.removeRouterKey(owltoProviderSchema.parse(input)))
  handle('github-sign-in', () => host.gitHubSignIn())
  handle('github-connect-cli', () => host.gitHubConnectCli())
  handle('github-connect-token', (input) => host.gitHubConnectToken(gitHubTokenSchema.parse(input)))
  handle('github-cancel-sign-in', () => host.gitHubCancelSignIn())
  handle('github-sign-out', () => host.gitHubSignOut())
  handle('openartifacts-sign-in', (input) =>
    host.openArtifactsSignIn(openArtifactsServerSchema.parse(input))
  )
  handle('openartifacts-connect-key', (input) =>
    host.openArtifactsConnectKey(openArtifactsConnectKeySchema.parse(input))
  )
  handle('openartifacts-cancel-sign-in', () => host.openArtifactsCancelSignIn())
  handle('openartifacts-sign-out', () => host.openArtifactsSignOut())
  handle('toolkit-add-skill', async () => {
    const folder = await ui.pickFolder(ui.homeFolder())
    return folder ? host.toolkit().addSkill(folder) : null
  })
  handle('toolkit-reveal-skill', (input) =>
    ui.revealPath(host.toolkit().skillFolder(z.string().parse(input)))
  )
  handle('toolkit-save-mcp', (input) => host.toolkit().saveMcp(toolkitSaveMcpSchema.parse(input)))
  handle('toolkit-import-mcp-json', (input) =>
    host.toolkit().importMcpJson(toolkitImportMcpJsonSchema.parse(input))
  )
  handle('toolkit-test-mcp', (input) => host.toolkit().testMcp(toolkitTestMcpSchema.parse(input)))
  handle('toolkit-set-agents', (input) =>
    host.toolkit().setAgents(toolkitSetAgentsSchema.parse(input))
  )
  handle('toolkit-remove', (input) => host.toolkit().remove(toolkitItemSchema.parse(input)))
  handle('github-watch-worker', (input) => host.watchWorkerGitHub(workerActionSchema.parse(input)))
  handle('github-unwatch-worker', (input) =>
    host.unwatchWorkerGitHub(workerActionSchema.parse(input))
  )
  handle('feedback-diagnostics', () => host.feedbackDiagnostics())
  handle('feedback-send', (input) => host.sendFeedback(feedbackInputSchema.parse(input)))
  handle('agent-latest-versions', (input) => host.agentLatestVersions(z.boolean().parse(input)))
  handle('agent-update', (input) => host.updateAgent(providerSchema.parse(input)))
  handle('antigravity-usage', () => host.antigravityUsage())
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
  handle('cards-retag', (input) => host.cardRetag(cardRetagSchema.parse(input)))
  handle('cards-save-board', (input) => host.boardSave(boardSaveSchema.parse(input)))
  handle('cards-remove-board', (input) => host.boardRemove(cardIdSchema.parse(input)))
  handle('cards-reveal', (input) => {
    ui.revealPath(host.cardFilePath(cardIdSchema.parse(input)))
  })
  handle('automations-list', (input) =>
    host.automationList(input === undefined ? undefined : automationScopeSchema.parse(input))
  )
  handle('automations-save', (input) => host.automationSave(automationSaveSchema.parse(input)))
  handle('automations-enable', (input) =>
    host.automationEnable(automationEnableSchema.parse(input))
  )
  handle('automations-remove', (input) => host.automationRemove(automationIdSchema.parse(input)))
  handle('automations-run', (input) => host.automationRun(automationIdSchema.parse(input)))
  handle('goals-list', (input) => host.goalList(goalListSchema.parse(input)))
  handle('goals-act', (input) => host.goalAct(goalActionSchema.parse(input)))
  handle('updates-snapshot', () => updates.snapshot())
  handle('updates-check', () => updates.check())
  handle('updates-install', () => updates.install())
  handle('memory-export', async (input) => {
    const format = memoryExportSchema.parse(input)
    return ui.saveText(
      format === 'json' ? 'owlto-memory.json' : 'owlto-memory.md',
      format === 'json'
        ? { name: 'JSON', extensions: ['json'] }
        : { name: 'Markdown', extensions: ['md'] },
      host.memoryExport(format)
    )
  })
  handle('cancel-sign-in', () => host.cancelSignIn())
  handle('sign-in', async () => {
    await ui.openExternal(await host.signIn())
  })
  handle('pick-project', async () => {
    const folder = await ui.pickFolder(lastProjectParent)
    if (!folder) return null
    lastProjectParent = dirname(folder)
    return host.addProject(folder)
  })
  handle('home-folder', () => ui.homeFolder())
  handle('reveal-folder', async (input) => {
    await ui.openPath(host.folderFor(folderTargetSchema.parse(input)))
  })
  handle('projects-folder', () => host.projectsFolder())
  handle('choose-projects-folder', async () => {
    return ui.pickFolder(host.projectsFolder())
  })
  handle('workspace-folder', () => host.workspaceFolder())
  handle('inbox-router-folder', () => host.inboxRouterFolder())
  handle('select-workspace-folder', async () => {
    const folder = await ui.pickFolder(host.workspaceFolder())
    return folder ? host.setWorkspaceFolder(folder) : null
  })
  handle('reset-workspace-folder', () => host.setWorkspaceFolder(null))
  handle('apps-folder', () => host.appsFolder())
  handle('select-apps-folder', async () => {
    const folder = await ui.pickFolder(host.appsFolder())
    return folder ? host.setAppsFolder(folder) : null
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
    const file = await ui.pickFile(executableFolder(ui, host.snapshot().settings.executablePath))
    if (!file) return null
    host.saveSettings({ ...host.snapshot().settings, executablePath: file })
    return host.connect()
  })
  handle('select-claude-executable', async () => {
    const file = await ui.pickFile(
      executableFolder(ui, host.snapshot().settings.claudeExecutablePath)
    )
    if (!file) return null
    host.saveSettings({ ...host.snapshot().settings, claudeExecutablePath: file })
    return host.connectClaude()
  })
  handle('select-cursor-executable', async () => {
    const file = await ui.pickFile(
      executableFolder(ui, host.snapshot().settings.cursorExecutablePath)
    )
    if (!file) return null
    host.saveSettings({ ...host.snapshot().settings, cursorExecutablePath: file })
    return host.connectCursor()
  })
  handle('select-antigravity-executable', async () => {
    const file = await ui.pickFile(
      executableFolder(ui, host.snapshot().settings.antigravityExecutablePath)
    )
    if (!file) return null
    host.saveSettings({
      ...host.snapshot().settings,
      antigravityExecutablePath: file
    })
    return host.connectAntigravity()
  })
}

/**
 * Runs one method and shapes its result as a `Reply`: a bad request never echoes its
 * validation details, and other errors go through `toFailure`.
 */
export async function rpcReply<T>(
  action: (input: unknown) => T | Promise<T>,
  input: unknown
): Promise<Reply<T>> {
  try {
    return { ok: true, value: await action(input) }
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof z.ZodError ? { code: 'invalid_request', message: '' } : toFailure(error)
    }
  }
}
