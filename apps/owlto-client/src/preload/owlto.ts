import type { AppEvent, OpenWorkerTarget, OwltoAPI } from '@owlto/sdk/shared/app.js'
import type { AscChanged } from '@owlto/sdk/shared/app-store.js'
import type { BrowserSnapshot } from '@owlto/sdk/shared/browser-panel.js'
import type { MenuCommand } from '@owlto/sdk/shared/menu.js'
import type {
  MiniappAccessNeeded,
  MiniappAppearance,
  MiniappAsk,
  MiniappPanelOpen,
  MiniappStreamText
} from '@owlto/sdk/shared/miniapps.js'
import type { RemoteEventEnvelope, RemoteOverview } from '@owlto/sdk/shared/remote.js'
import type { SimulatorSnapshot } from '@owlto/sdk/shared/simulator.js'
import {
  SIMULATOR_STREAM_MESSAGE,
  type SimulatorStreamEnvelope
} from '@owlto/sdk/shared/simulator-stream.js'
import type { UpdateSnapshot } from '@owlto/sdk/shared/updates.js'
import { contextBridge, ipcRenderer } from 'electron'

const api: OwltoAPI = {
  snapshot: () => ipcRenderer.invoke('owlto:snapshot'),
  connect: () => ipcRenderer.invoke('owlto:connect'),
  selectExecutable: () => ipcRenderer.invoke('owlto:select-executable'),
  connectClaude: () => ipcRenderer.invoke('owlto:connect-claude'),
  selectClaudeExecutable: () => ipcRenderer.invoke('owlto:select-claude-executable'),
  connectCursor: () => ipcRenderer.invoke('owlto:connect-cursor'),
  selectCursorExecutable: () => ipcRenderer.invoke('owlto:select-cursor-executable'),
  connectAntigravity: () => ipcRenderer.invoke('owlto:connect-antigravity'),
  selectAntigravityExecutable: () => ipcRenderer.invoke('owlto:select-antigravity-executable'),
  disconnectAgent: (provider) => ipcRenderer.invoke('owlto:disconnect-agent', provider),
  detectAgents: () => ipcRenderer.invoke('owlto:detect-agents'),
  signIn: () => ipcRenderer.invoke('owlto:sign-in'),
  cancelSignIn: () => ipcRenderer.invoke('owlto:cancel-sign-in'),
  saveSettings: (settings) => ipcRenderer.invoke('owlto:settings', settings),
  saveProfile: (update) => ipcRenderer.invoke('owlto:profile', update),
  applyGitHubAvatar: () => ipcRenderer.invoke('owlto:profile-github-avatar'),
  pickProject: () => ipcRenderer.invoke('owlto:pick-project'),
  homeFolder: () => ipcRenderer.invoke('owlto:home-folder'),
  revealFolder: (target) => ipcRenderer.invoke('owlto:reveal-folder', target),
  projectsFolder: () => ipcRenderer.invoke('owlto:projects-folder'),
  chooseProjectsFolder: () => ipcRenderer.invoke('owlto:choose-projects-folder'),
  workspaceFolder: () => ipcRenderer.invoke('owlto:workspace-folder'),
  selectWorkspaceFolder: () => ipcRenderer.invoke('owlto:select-workspace-folder'),
  resetWorkspaceFolder: () => ipcRenderer.invoke('owlto:reset-workspace-folder'),
  appsFolder: () => ipcRenderer.invoke('owlto:apps-folder'),
  selectAppsFolder: () => ipcRenderer.invoke('owlto:select-apps-folder'),
  resetAppsFolder: () => ipcRenderer.invoke('owlto:reset-apps-folder'),
  workspaceListing: () => ipcRenderer.invoke('owlto:workspace-listing'),
  promoteWorkspaceFolder: (path) => ipcRenderer.invoke('owlto:promote-workspace-folder', path),
  dismissWorkspaceFolder: (path) => ipcRenderer.invoke('owlto:dismiss-workspace-folder', path),
  mergeIntoWorkspace: (projectId) => ipcRenderer.invoke('owlto:merge-into-workspace', projectId),
  cloneProject: (input) => ipcRenderer.invoke('owlto:clone-project', input),
  createProject: (input) => ipcRenderer.invoke('owlto:create-project', input),
  saveProject: (input) => ipcRenderer.invoke('owlto:save-project', input),
  projectGitRefs: (projectId) => ipcRenderer.invoke('owlto:project-git-refs', projectId),
  respond: (input) => ipcRenderer.invoke('owlto:respond', input),
  createThread: (input) => ipcRenderer.invoke('owlto:router-create', input),
  threadItems: (input) => ipcRenderer.invoke('owlto:router-items', input),
  sendRouter: (input) => ipcRenderer.invoke('owlto:router-send', input),
  stageAttachment: (input) => ipcRenderer.invoke('owlto:attachment-stage', input),
  attachmentPreview: (attachment) => ipcRenderer.invoke('owlto:attachment-preview', attachment),
  openAttachment: (attachment) => ipcRenderer.invoke('owlto:attachment-open', attachment),
  forward: (input) => ipcRenderer.invoke('owlto:router-forward', input),
  interruptRouter: (id) => ipcRenderer.invoke('owlto:router-interrupt', id),
  deleteThread: (id) => ipcRenderer.invoke('owlto:router-delete', id),
  archiveThread: (input) => ipcRenderer.invoke('owlto:router-archive', input),
  renameThread: (input) => ipcRenderer.invoke('owlto:router-rename', input),
  pinThread: (input) => ipcRenderer.invoke('owlto:router-pin', input),
  resolveBatch: (input) => ipcRenderer.invoke('owlto:router-resolve-batch', input),
  discardWorktree: (input) => ipcRenderer.invoke('owlto:router-discard-worktree', input),
  stopWorker: (input) => ipcRenderer.invoke('owlto:router-stop-worker', input),
  resolveWorker: (input) => ipcRenderer.invoke('owlto:router-resolve-worker', input),
  steerPendingMessage: (input) => ipcRenderer.invoke('owlto:router-steer-pending', input),
  dropPendingMessage: (input) => ipcRenderer.invoke('owlto:router-drop-pending', input),
  removeWorker: (input) => ipcRenderer.invoke('owlto:router-remove-worker', input),
  openInApps: () => ipcRenderer.invoke('owlto:open-in-apps'),
  openWorkerIn: (input) => ipcRenderer.invoke('owlto:open-worker-in', input),
  previewFile: (input) => ipcRenderer.invoke('owlto:file-preview', input),
  openFileIn: (input) => ipcRenderer.invoke('owlto:open-file-in', input),
  routerProviders: () => ipcRenderer.invoke('owlto:router-providers'),
  setRouterKey: (input) => ipcRenderer.invoke('owlto:router-set-key', input),
  removeRouterKey: (providerId) => ipcRenderer.invoke('owlto:router-remove-key', providerId),
  gitHubSignIn: () => ipcRenderer.invoke('owlto:github-sign-in'),
  gitHubConnectCli: () => ipcRenderer.invoke('owlto:github-connect-cli'),
  gitHubConnectToken: (token) => ipcRenderer.invoke('owlto:github-connect-token', token),
  gitHubCancelSignIn: () => ipcRenderer.invoke('owlto:github-cancel-sign-in'),
  gitHubSignOut: () => ipcRenderer.invoke('owlto:github-sign-out'),
  watchWorkerGitHub: (input) => ipcRenderer.invoke('owlto:github-watch-worker', input),
  unwatchWorkerGitHub: (input) => ipcRenderer.invoke('owlto:github-unwatch-worker', input),
  feedbackDiagnostics: () => ipcRenderer.invoke('owlto:feedback-diagnostics'),
  sendFeedback: (input) => ipcRenderer.invoke('owlto:feedback-send', input),
  agentUsage: (refresh: boolean) => ipcRenderer.invoke('owlto:agent-usage', refresh),
  usageStats: (request) => ipcRenderer.invoke('owlto:usage-stats', request),
  deviceId: () => ipcRenderer.invoke('owlto:device-id'),
  featureFlag: (key) => ipcRenderer.invoke('owlto:feature-flag', key),
  onEvent: (listener) => {
    const handler = (_: Electron.IpcRendererEvent, event: AppEvent) => listener(event)
    ipcRenderer.on('owlto:event', handler)
    return () => ipcRenderer.removeListener('owlto:event', handler)
  },
  onMenuCommand: (listener) => {
    const handler = (_: Electron.IpcRendererEvent, command: MenuCommand) => listener(command)
    ipcRenderer.on('owlto:menu-command', handler)
    return () => ipcRenderer.removeListener('owlto:menu-command', handler)
  },
  onOpenWorker: (listener) => {
    const handler = (_: Electron.IpcRendererEvent, target: OpenWorkerTarget) => listener(target)
    ipcRenderer.on('owlto:open-worker', handler)
    return () => ipcRenderer.removeListener('owlto:open-worker', handler)
  },
  memory: {
    list: (input) => ipcRenderer.invoke('owlto:memory-list', input),
    overview: () => ipcRenderer.invoke('owlto:memory-overview'),
    save: (input) => ipcRenderer.invoke('owlto:memory-save', input),
    remove: (input) => ipcRenderer.invoke('owlto:memory-remove', input),
    category: (input) => ipcRenderer.invoke('owlto:memory-category', input),
    runNow: () => ipcRenderer.invoke('owlto:memory-run'),
    dreamThread: (threadId) => ipcRenderer.invoke('owlto:memory-dream-thread', threadId),
    runs: () => ipcRenderer.invoke('owlto:memory-runs'),
    export: (format) => ipcRenderer.invoke('owlto:memory-export', format),
    onChanged: (listener) => {
      const handler = () => listener()
      ipcRenderer.on('owlto:memory-changed', handler)
      return () => ipcRenderer.removeListener('owlto:memory-changed', handler)
    }
  },
  cards: {
    library: () => ipcRenderer.invoke('owlto:cards-library'),
    save: (input) => ipcRenderer.invoke('owlto:cards-save', input),
    capture: (input) => ipcRenderer.invoke('owlto:cards-capture', input),
    remove: (cardIds) => ipcRenderer.invoke('owlto:cards-remove', cardIds),
    saveBoard: (input) => ipcRenderer.invoke('owlto:cards-save-board', input),
    removeBoard: (boardId) => ipcRenderer.invoke('owlto:cards-remove-board', boardId),
    reveal: (cardId) => ipcRenderer.invoke('owlto:cards-reveal', cardId),
    storage: () => ipcRenderer.invoke('owlto:cards-storage'),
    revealStorage: () => ipcRenderer.invoke('owlto:cards-reveal-storage'),
    setStorage: (location) => ipcRenderer.invoke('owlto:cards-set-storage', location),
    onChanged: (listener) => {
      const handler = () => listener()
      ipcRenderer.on('owlto:cards-changed', handler)
      return () => ipcRenderer.removeListener('owlto:cards-changed', handler)
    }
  },
  automations: {
    list: () => ipcRenderer.invoke('owlto:automations-list'),
    save: (input) => ipcRenderer.invoke('owlto:automations-save', input),
    setEnabled: (input) => ipcRenderer.invoke('owlto:automations-enable', input),
    remove: (id) => ipcRenderer.invoke('owlto:automations-remove', id),
    runNow: (id) => ipcRenderer.invoke('owlto:automations-run', id),
    onChanged: (listener) => {
      const handler = () => listener()
      ipcRenderer.on('owlto:automations-changed', handler)
      return () => ipcRenderer.removeListener('owlto:automations-changed', handler)
    }
  },
  updates: {
    snapshot: () => ipcRenderer.invoke('owlto:updates-snapshot'),
    check: () => ipcRenderer.invoke('owlto:updates-check'),
    install: () => ipcRenderer.invoke('owlto:updates-install'),
    onChanged: (listener) => {
      const handler = (_: Electron.IpcRendererEvent, snapshot: UpdateSnapshot) => listener(snapshot)
      ipcRenderer.on('owlto:updates-changed', handler)
      return () => ipcRenderer.removeListener('owlto:updates-changed', handler)
    }
  },
  remote: {
    overview: () => ipcRenderer.invoke('owlto:remote-overview'),
    setAccess: (enabled) => ipcRenderer.invoke('owlto:remote-set-access', enabled),
    setRelay: (enabled) => ipcRenderer.invoke('owlto:remote-set-relay', enabled),
    startPairing: () => ipcRenderer.invoke('owlto:remote-start-pairing'),
    cancelPairing: () => ipcRenderer.invoke('owlto:remote-cancel-pairing'),
    setKeepAwake: (enabled) => ipcRenderer.invoke('owlto:remote-set-keep-awake', enabled),
    dismissJustPaired: () => ipcRenderer.invoke('owlto:remote-dismiss-just-paired'),
    revokeClient: (deviceId) => ipcRenderer.invoke('owlto:remote-revoke-client', deviceId),
    pair: (input) => ipcRenderer.invoke('owlto:remote-pair', input),
    removeDevice: (deviceId) => ipcRenderer.invoke('owlto:remote-remove-device', deviceId),
    relaySignIn: (provider) => ipcRenderer.invoke('owlto:remote-relay-sign-in', provider),
    relayRetry: () => ipcRenderer.invoke('owlto:remote-relay-retry'),
    relayCancelSignIn: () => ipcRenderer.invoke('owlto:remote-relay-cancel-sign-in'),
    relaySignOut: () => ipcRenderer.invoke('owlto:remote-relay-sign-out'),
    relayMacs: () => ipcRenderer.invoke('owlto:remote-relay-macs'),
    relayRemoveMac: (mailbox) => ipcRenderer.invoke('owlto:remote-relay-remove-mac', mailbox),
    setClientAllowed: (input) => ipcRenderer.invoke('owlto:remote-set-client-allowed', input),
    verifyDevice: (deviceId) => ipcRenderer.invoke('owlto:remote-verify-device', deviceId),
    setPeerPermission: (input) => ipcRenderer.invoke('owlto:remote-peer-permission', input),
    resolvePeerAsk: (input) => ipcRenderer.invoke('owlto:remote-peer-resolve-ask', input),
    peerAsks: () => ipcRenderer.invoke('owlto:remote-peer-asks'),
    call: (input) => ipcRenderer.invoke('owlto:remote-call', input),
    onEvent: (listener) => {
      const handler = (_: Electron.IpcRendererEvent, envelope: RemoteEventEnvelope) =>
        listener(envelope)
      ipcRenderer.on('owlto:remote-event', handler)
      return () => ipcRenderer.removeListener('owlto:remote-event', handler)
    },
    onChanged: (listener) => {
      const handler = (_: Electron.IpcRendererEvent, overview: RemoteOverview) => listener(overview)
      ipcRenderer.on('owlto:remote-changed', handler)
      return () => ipcRenderer.removeListener('owlto:remote-changed', handler)
    }
  },
  browser: {
    snapshot: () => ipcRenderer.invoke('owlto:browser-snapshot'),
    activate: (tabId) => ipcRenderer.invoke('owlto:browser-activate', tabId),
    close: (tabId) => ipcRenderer.invoke('owlto:browser-close', tabId),
    newTab: () => ipcRenderer.invoke('owlto:browser-new-tab'),
    navigate: (input) => ipcRenderer.invoke('owlto:browser-navigate', input),
    history: (input) => ipcRenderer.invoke('owlto:browser-history', input),
    takeOver: (tabId) => ipcRenderer.invoke('owlto:browser-take-over', tabId),
    handBack: (tabId) => ipcRenderer.invoke('owlto:browser-hand-back', tabId),
    setBounds: (bounds) => ipcRenderer.invoke('owlto:browser-bounds', bounds),
    answer: (input) => ipcRenderer.invoke('owlto:browser-answer', input),
    clearSignIns: () => ipcRenderer.invoke('owlto:browser-clear-sign-ins'),
    downloadsFolder: () => ipcRenderer.invoke('owlto:browser-downloads-folder'),
    pickDownloadsFolder: () => ipcRenderer.invoke('owlto:browser-pick-downloads'),
    revealDownloadsFolder: () => ipcRenderer.invoke('owlto:browser-reveal-downloads'),
    onChanged: (listener) => {
      const handler = (_: Electron.IpcRendererEvent, snapshot: BrowserSnapshot) =>
        listener(snapshot)
      ipcRenderer.on('owlto:browser-changed', handler)
      return () => ipcRenderer.removeListener('owlto:browser-changed', handler)
    }
  },
  simulator: {
    snapshot: () => ipcRenderer.invoke('owlto:simulator-snapshot'),
    refresh: () => ipcRenderer.invoke('owlto:simulator-refresh'),
    attach: (udid) => ipcRenderer.invoke('owlto:simulator-attach', udid),
    detach: (udid) => ipcRenderer.invoke('owlto:simulator-detach', udid),
    shutdown: (udid) => ipcRenderer.invoke('owlto:simulator-shutdown', udid),
    repairInput: (udid) => ipcRenderer.invoke('owlto:simulator-repair-input', udid),
    answer: (input) => ipcRenderer.invoke('owlto:simulator-answer', input),
    openStream: (udid) => ipcRenderer.invoke('owlto:simulator-open-stream', udid),
    onChanged: (listener) => {
      const handler = (_: Electron.IpcRendererEvent, snapshot: SimulatorSnapshot) =>
        listener(snapshot)
      ipcRenderer.on('owlto:simulator-changed', handler)
      return () => ipcRenderer.removeListener('owlto:simulator-changed', handler)
    }
  },
  appStore: {
    accounts: () => ipcRenderer.invoke('owlto:asc-accounts'),
    addAccount: (input) => ipcRenderer.invoke('owlto:asc-add-account', input),
    removeAccount: (accountId) => ipcRenderer.invoke('owlto:asc-remove-account', accountId),
    apps: (accountId) => ipcRenderer.invoke('owlto:asc-apps', { accountId }),
    overview: (projectId) => ipcRenderer.invoke('owlto:asc-overview', { projectId }),
    distribute: (input) => ipcRenderer.invoke('owlto:asc-distribute', input),
    invite: (input) => ipcRenderer.invoke('owlto:asc-invite', input),
    createVersion: (input) => ipcRenderer.invoke('owlto:asc-create-version', input),
    version: (input) => ipcRenderer.invoke('owlto:asc-version', input),
    saveVersion: (input) => ipcRenderer.invoke('owlto:asc-save-version', input),
    versionAction: (input) => ipcRenderer.invoke('owlto:asc-version-action', input),
    screenshots: (projectId, localizationId) =>
      ipcRenderer.invoke('owlto:asc-screenshots', { projectId, localizationId }),
    uploadScreenshot: (input) => ipcRenderer.invoke('owlto:asc-upload-screenshot', input),
    deleteScreenshot: (input) => ipcRenderer.invoke('owlto:asc-delete-screenshot', input),
    onChanged: (listener) => {
      const handler = (_: Electron.IpcRendererEvent, payload: AscChanged) => listener(payload)
      ipcRenderer.on('owlto:asc-changed', handler)
      return () => ipcRenderer.removeListener('owlto:asc-changed', handler)
    },
    onOpen: (listener) => {
      const handler = (_: Electron.IpcRendererEvent, payload: AscChanged) => listener(payload)
      ipcRenderer.on('owlto:asc-open', handler)
      return () => ipcRenderer.removeListener('owlto:asc-open', handler)
    }
  },
  miniapps: {
    list: () => ipcRenderer.invoke('owlto:miniapps-list'),
    build: (appId) => ipcRenderer.invoke('owlto:miniapps-build', appId),
    open: (appId) => ipcRenderer.invoke('owlto:miniapps-open', appId),
    call: (input) => ipcRenderer.invoke('owlto:miniapps-call', input),
    answerAsk: (answer) => ipcRenderer.invoke('owlto:miniapps-answer', answer),
    onAsk: (listener) => {
      const handler = (_: Electron.IpcRendererEvent, ask: MiniappAsk) => listener(ask)
      ipcRenderer.on('owlto:miniapps-ask', handler)
      return () => ipcRenderer.removeListener('owlto:miniapps-ask', handler)
    },
    onChanged: (listener) => {
      const handler = () => listener()
      ipcRenderer.on('owlto:miniapps-changed', handler)
      return () => ipcRenderer.removeListener('owlto:miniapps-changed', handler)
    },
    onStream: (listener) => {
      const handler = (_: Electron.IpcRendererEvent, text: MiniappStreamText) => listener(text)
      ipcRenderer.on('owlto:miniapps-stream', handler)
      return () => ipcRenderer.removeListener('owlto:miniapps-stream', handler)
    },
    detail: (appId) => ipcRenderer.invoke('owlto:miniapps-detail', appId),
    saveSettings: (update) => ipcRenderer.invoke('owlto:miniapps-save-settings', update),
    setGrant: (input) => ipcRenderer.invoke('owlto:miniapps-set-grant', input),
    remove: (appId) => ipcRenderer.invoke('owlto:miniapps-remove', appId),
    openSystemSettings: (access) =>
      ipcRenderer.invoke('owlto:miniapps-open-system-settings', access),
    onAccessNeeded: (listener) => {
      const handler = (_: Electron.IpcRendererEvent, needed: MiniappAccessNeeded) =>
        listener(needed)
      ipcRenderer.on('owlto:miniapps-access-needed', handler)
      return () => ipcRenderer.removeListener('owlto:miniapps-access-needed', handler)
    },
    appearance: () => ipcRenderer.invoke('owlto:miniapps-appearance'),
    onAppearance: (listener) => {
      const handler = (_: Electron.IpcRendererEvent, appearance: MiniappAppearance) =>
        listener(appearance)
      ipcRenderer.on('owlto:miniapps-appearance', handler)
      return () => ipcRenderer.removeListener('owlto:miniapps-appearance', handler)
    },
    hidePanel: () => ipcRenderer.invoke('owlto:miniapps-hide-panel'),
    onPanelOpen: (listener) => {
      const handler = (_: Electron.IpcRendererEvent, open: MiniappPanelOpen) => listener(open)
      ipcRenderer.on('owlto:miniapps-panel-open', handler)
      return () => ipcRenderer.removeListener('owlto:miniapps-panel-open', handler)
    },
    skillTargets: () => ipcRenderer.invoke('owlto:miniapps-skill-targets'),
    installSkill: (target) => ipcRenderer.invoke('owlto:miniapps-skill-install', target),
    removeSkill: (target) => ipcRenderer.invoke('owlto:miniapps-skill-remove', target),
    exportShare: (appId) => ipcRenderer.invoke('owlto:miniapps-share-export', appId),
    openShare: () => ipcRenderer.invoke('owlto:miniapps-share-open'),
    importShare: (token) => ipcRenderer.invoke('owlto:miniapps-share-import', token)
  }
}
// A stream port cannot cross the context bridge, so it goes to the page as a window message.
ipcRenderer.on(SIMULATOR_STREAM_MESSAGE, (event, udid: string) => {
  const envelope: SimulatorStreamEnvelope = { type: SIMULATOR_STREAM_MESSAGE, udid }
  window.postMessage(envelope, window.location.origin, event.ports)
})
contextBridge.exposeInMainWorld('owlto', api)
contextBridge.exposeInMainWorld(
  'owltoPlatform',
  ['darwin', 'win32', 'linux'].includes(process.platform) ? process.platform : 'other'
)
