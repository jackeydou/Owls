import type { AppEvent, OpenWorkerTarget, OwltoAPI } from '../shared/app.js'
import type { AscChanged } from '../shared/app-store.js'
import type { BrowserFrame, BrowserSnapshot, BrowserSurface } from '../shared/browser-panel.js'
import type { MenuCommand } from '../shared/menu.js'
import type {
  MiniappAccessNeeded,
  MiniappAppearance,
  MiniappAsk,
  MiniappPanelOpen,
  MiniappStreamText
} from '../shared/miniapps.js'
import type { RemoteEventEnvelope, RemoteOverview } from '../shared/remote.js'
import type { SimulatorSnapshot } from '../shared/simulator.js'
import type { UpdateSnapshot } from '../shared/updates.js'

/**
 * How the renderer reaches its host. Electron's preload passes ipcRenderer;
 * the server's Web UI passes a WebSocket. Channel names are the same for both.
 */
export interface OwltoTransport {
  invoke<T>(channel: string, ...args: unknown[]): Promise<T>
  on<T = void>(channel: string, listener: (payload: T) => void): () => void
}

export type OwltoApiOptions = {
  /** How the Browser panel shows pages: over the window, or as streamed frames. */
  browserSurface: BrowserSurface
}

/** Builds `window.owlto` over any transport. */
export function createOwltoApi(t: OwltoTransport, options: OwltoApiOptions): OwltoAPI {
  return {
    snapshot: () => t.invoke('owlto:snapshot'),
    connect: () => t.invoke('owlto:connect'),
    selectExecutable: () => t.invoke('owlto:select-executable'),
    connectClaude: () => t.invoke('owlto:connect-claude'),
    selectClaudeExecutable: () => t.invoke('owlto:select-claude-executable'),
    connectCursor: () => t.invoke('owlto:connect-cursor'),
    selectCursorExecutable: () => t.invoke('owlto:select-cursor-executable'),
    connectAntigravity: () => t.invoke('owlto:connect-antigravity'),
    selectAntigravityExecutable: () => t.invoke('owlto:select-antigravity-executable'),
    disconnectAgent: (provider) => t.invoke('owlto:disconnect-agent', provider),
    detectAgents: () => t.invoke('owlto:detect-agents'),
    signIn: () => t.invoke('owlto:sign-in'),
    cancelSignIn: () => t.invoke('owlto:cancel-sign-in'),
    saveSettings: (settings) => t.invoke('owlto:settings', settings),
    saveProfile: (update) => t.invoke('owlto:profile', update),
    applyGitHubAvatar: () => t.invoke('owlto:profile-github-avatar'),
    pickProject: () => t.invoke('owlto:pick-project'),
    homeFolder: () => t.invoke('owlto:home-folder'),
    revealFolder: (target) => t.invoke('owlto:reveal-folder', target),
    projectsFolder: () => t.invoke('owlto:projects-folder'),
    chooseProjectsFolder: () => t.invoke('owlto:choose-projects-folder'),
    workspaceFolder: () => t.invoke('owlto:workspace-folder'),
    inboxRouterFolder: () => t.invoke('owlto:inbox-router-folder'),
    selectWorkspaceFolder: () => t.invoke('owlto:select-workspace-folder'),
    resetWorkspaceFolder: () => t.invoke('owlto:reset-workspace-folder'),
    appsFolder: () => t.invoke('owlto:apps-folder'),
    selectAppsFolder: () => t.invoke('owlto:select-apps-folder'),
    resetAppsFolder: () => t.invoke('owlto:reset-apps-folder'),
    workspaceListing: () => t.invoke('owlto:workspace-listing'),
    promoteWorkspaceFolder: (path) => t.invoke('owlto:promote-workspace-folder', path),
    dismissWorkspaceFolder: (path) => t.invoke('owlto:dismiss-workspace-folder', path),
    mergeIntoWorkspace: (projectId) => t.invoke('owlto:merge-into-workspace', projectId),
    cloneProject: (input) => t.invoke('owlto:clone-project', input),
    createProject: (input) => t.invoke('owlto:create-project', input),
    saveProject: (input) => t.invoke('owlto:save-project', input),
    projectGitRefs: (projectId) => t.invoke('owlto:project-git-refs', projectId),
    respond: (input) => t.invoke('owlto:respond', input),
    createThread: (input) => t.invoke('owlto:router-create', input),
    threadItems: (input) => t.invoke('owlto:router-items', input),
    sendRouter: (input) => t.invoke('owlto:router-send', input),
    stageAttachment: (input) => t.invoke('owlto:attachment-stage', input),
    attachmentPreview: (attachment) => t.invoke('owlto:attachment-preview', attachment),
    openAttachment: (attachment) => t.invoke('owlto:attachment-open', attachment),
    forward: (input) => t.invoke('owlto:router-forward', input),
    interruptRouter: (id) => t.invoke('owlto:router-interrupt', id),
    deleteThread: (id) => t.invoke('owlto:router-delete', id),
    archiveThread: (input) => t.invoke('owlto:router-archive', input),
    renameThread: (input) => t.invoke('owlto:router-rename', input),
    pinThread: (input) => t.invoke('owlto:router-pin', input),
    createChannel: (input) => t.invoke('owlto:channel-create', input),
    updateChannel: (input) => t.invoke('owlto:channel-update', input),
    resolveBatch: (input) => t.invoke('owlto:router-resolve-batch', input),
    discardWorktree: (input) => t.invoke('owlto:router-discard-worktree', input),
    stopWorker: (input) => t.invoke('owlto:router-stop-worker', input),
    resolveWorker: (input) => t.invoke('owlto:router-resolve-worker', input),
    steerPendingMessage: (input) => t.invoke('owlto:router-steer-pending', input),
    dropPendingMessage: (input) => t.invoke('owlto:router-drop-pending', input),
    removeWorker: (input) => t.invoke('owlto:router-remove-worker', input),
    openInApps: () => t.invoke('owlto:open-in-apps'),
    openWorkerIn: (input) => t.invoke('owlto:open-worker-in', input),
    previewFile: (input) => t.invoke('owlto:file-preview', input),
    openFileIn: (input) => t.invoke('owlto:open-file-in', input),
    routerProviders: () => t.invoke('owlto:router-providers'),
    setRouterKey: (input) => t.invoke('owlto:router-set-key', input),
    removeRouterKey: (providerId) => t.invoke('owlto:router-remove-key', providerId),
    gitHubSignIn: () => t.invoke('owlto:github-sign-in'),
    gitHubConnectCli: () => t.invoke('owlto:github-connect-cli'),
    gitHubConnectToken: (token) => t.invoke('owlto:github-connect-token', token),
    gitHubCancelSignIn: () => t.invoke('owlto:github-cancel-sign-in'),
    gitHubSignOut: () => t.invoke('owlto:github-sign-out'),
    watchWorkerGitHub: (input) => t.invoke('owlto:github-watch-worker', input),
    unwatchWorkerGitHub: (input) => t.invoke('owlto:github-unwatch-worker', input),
    feedbackDiagnostics: () => t.invoke('owlto:feedback-diagnostics'),
    sendFeedback: (input) => t.invoke('owlto:feedback-send', input),
    agentUsage: (refresh: boolean) => t.invoke('owlto:agent-usage', refresh),
    usageStats: (request) => t.invoke('owlto:usage-stats', request),
    deviceId: () => t.invoke('owlto:device-id'),
    featureFlag: (key) => t.invoke('owlto:feature-flag', key),
    onEvent: (listener) => t.on<AppEvent>('owlto:event', listener),
    onMenuCommand: (listener) => t.on<MenuCommand>('owlto:menu-command', listener),
    onOpenWorker: (listener) => t.on<OpenWorkerTarget>('owlto:open-worker', listener),
    memory: {
      list: (input) => t.invoke('owlto:memory-list', input),
      overview: () => t.invoke('owlto:memory-overview'),
      save: (input) => t.invoke('owlto:memory-save', input),
      remove: (input) => t.invoke('owlto:memory-remove', input),
      category: (input) => t.invoke('owlto:memory-category', input),
      runNow: () => t.invoke('owlto:memory-run'),
      dreamThread: (threadId) => t.invoke('owlto:memory-dream-thread', threadId),
      runs: () => t.invoke('owlto:memory-runs'),
      export: (format) => t.invoke('owlto:memory-export', format),
      onChanged: (listener) => t.on('owlto:memory-changed', () => listener())
    },
    cards: {
      library: () => t.invoke('owlto:cards-library'),
      save: (input) => t.invoke('owlto:cards-save', input),
      capture: (input) => t.invoke('owlto:cards-capture', input),
      remove: (cardIds) => t.invoke('owlto:cards-remove', cardIds),
      saveBoard: (input) => t.invoke('owlto:cards-save-board', input),
      removeBoard: (boardId) => t.invoke('owlto:cards-remove-board', boardId),
      reveal: (cardId) => t.invoke('owlto:cards-reveal', cardId),
      storage: () => t.invoke('owlto:cards-storage'),
      revealStorage: () => t.invoke('owlto:cards-reveal-storage'),
      setStorage: (location) => t.invoke('owlto:cards-set-storage', location),
      onChanged: (listener) => t.on('owlto:cards-changed', () => listener())
    },
    automations: {
      list: (scope) => t.invoke('owlto:automations-list', scope),
      save: (input) => t.invoke('owlto:automations-save', input),
      setEnabled: (input) => t.invoke('owlto:automations-enable', input),
      remove: (id) => t.invoke('owlto:automations-remove', id),
      runNow: (id) => t.invoke('owlto:automations-run', id),
      onChanged: (listener) => t.on('owlto:automations-changed', () => listener())
    },
    updates: {
      snapshot: () => t.invoke('owlto:updates-snapshot'),
      check: () => t.invoke('owlto:updates-check'),
      install: () => t.invoke('owlto:updates-install'),
      onChanged: (listener) => t.on<UpdateSnapshot>('owlto:updates-changed', listener)
    },
    remote: {
      overview: () => t.invoke('owlto:remote-overview'),
      setAccess: (enabled) => t.invoke('owlto:remote-set-access', enabled),
      setRelay: (enabled) => t.invoke('owlto:remote-set-relay', enabled),
      startPairing: () => t.invoke('owlto:remote-start-pairing'),
      cancelPairing: () => t.invoke('owlto:remote-cancel-pairing'),
      setKeepAwake: (enabled) => t.invoke('owlto:remote-set-keep-awake', enabled),
      dismissJustPaired: () => t.invoke('owlto:remote-dismiss-just-paired'),
      revokeClient: (deviceId) => t.invoke('owlto:remote-revoke-client', deviceId),
      pair: (input) => t.invoke('owlto:remote-pair', input),
      removeDevice: (deviceId) => t.invoke('owlto:remote-remove-device', deviceId),
      relaySignIn: (provider) => t.invoke('owlto:remote-relay-sign-in', provider),
      relayRetry: () => t.invoke('owlto:remote-relay-retry'),
      relayCancelSignIn: () => t.invoke('owlto:remote-relay-cancel-sign-in'),
      relaySignOut: () => t.invoke('owlto:remote-relay-sign-out'),
      relayMacs: () => t.invoke('owlto:remote-relay-macs'),
      relayRemoveMac: (mailbox) => t.invoke('owlto:remote-relay-remove-mac', mailbox),
      setClientAllowed: (input) => t.invoke('owlto:remote-set-client-allowed', input),
      verifyDevice: (deviceId) => t.invoke('owlto:remote-verify-device', deviceId),
      setPeerPermission: (input) => t.invoke('owlto:remote-peer-permission', input),
      resolvePeerAsk: (input) => t.invoke('owlto:remote-peer-resolve-ask', input),
      peerAsks: () => t.invoke('owlto:remote-peer-asks'),
      call: (input) => t.invoke('owlto:remote-call', input),
      onEvent: (listener) => t.on<RemoteEventEnvelope>('owlto:remote-event', listener),
      onChanged: (listener) => t.on<RemoteOverview>('owlto:remote-changed', listener)
    },
    browser: {
      surface: options.browserSurface,
      watch: (watch) => t.invoke('owlto:browser-watch', watch),
      input: (input) => t.invoke('owlto:browser-input', input),
      onFrame: (listener) => t.on<BrowserFrame>('owlto:browser-frame', listener),
      snapshot: () => t.invoke('owlto:browser-snapshot'),
      activate: (tabId) => t.invoke('owlto:browser-activate', tabId),
      close: (tabId) => t.invoke('owlto:browser-close', tabId),
      newTab: () => t.invoke('owlto:browser-new-tab'),
      navigate: (input) => t.invoke('owlto:browser-navigate', input),
      history: (input) => t.invoke('owlto:browser-history', input),
      takeOver: (tabId) => t.invoke('owlto:browser-take-over', tabId),
      handBack: (tabId) => t.invoke('owlto:browser-hand-back', tabId),
      setBounds: (bounds) => t.invoke('owlto:browser-bounds', bounds),
      answer: (input) => t.invoke('owlto:browser-answer', input),
      clearSignIns: () => t.invoke('owlto:browser-clear-sign-ins'),
      downloadsFolder: () => t.invoke('owlto:browser-downloads-folder'),
      pickDownloadsFolder: () => t.invoke('owlto:browser-pick-downloads'),
      revealDownloadsFolder: () => t.invoke('owlto:browser-reveal-downloads'),
      onChanged: (listener) => t.on<BrowserSnapshot>('owlto:browser-changed', listener)
    },
    simulator: {
      snapshot: () => t.invoke('owlto:simulator-snapshot'),
      refresh: () => t.invoke('owlto:simulator-refresh'),
      attach: (udid) => t.invoke('owlto:simulator-attach', udid),
      detach: (udid) => t.invoke('owlto:simulator-detach', udid),
      shutdown: (udid) => t.invoke('owlto:simulator-shutdown', udid),
      repairInput: (udid) => t.invoke('owlto:simulator-repair-input', udid),
      answer: (input) => t.invoke('owlto:simulator-answer', input),
      openStream: (udid) => t.invoke('owlto:simulator-open-stream', udid),
      onChanged: (listener) => t.on<SimulatorSnapshot>('owlto:simulator-changed', listener)
    },
    appStore: {
      accounts: () => t.invoke('owlto:asc-accounts'),
      addAccount: (input) => t.invoke('owlto:asc-add-account', input),
      removeAccount: (accountId) => t.invoke('owlto:asc-remove-account', accountId),
      apps: (accountId) => t.invoke('owlto:asc-apps', { accountId }),
      overview: (projectId) => t.invoke('owlto:asc-overview', { projectId }),
      distribute: (input) => t.invoke('owlto:asc-distribute', input),
      invite: (input) => t.invoke('owlto:asc-invite', input),
      createVersion: (input) => t.invoke('owlto:asc-create-version', input),
      version: (input) => t.invoke('owlto:asc-version', input),
      saveVersion: (input) => t.invoke('owlto:asc-save-version', input),
      versionAction: (input) => t.invoke('owlto:asc-version-action', input),
      screenshots: (projectId, localizationId) =>
        t.invoke('owlto:asc-screenshots', { projectId, localizationId }),
      uploadScreenshot: (input) => t.invoke('owlto:asc-upload-screenshot', input),
      deleteScreenshot: (input) => t.invoke('owlto:asc-delete-screenshot', input),
      onChanged: (listener) => t.on<AscChanged>('owlto:asc-changed', listener),
      onOpen: (listener) => t.on<AscChanged>('owlto:asc-open', listener)
    },
    miniapps: {
      list: () => t.invoke('owlto:miniapps-list'),
      build: (appId) => t.invoke('owlto:miniapps-build', appId),
      open: (appId) => t.invoke('owlto:miniapps-open', appId),
      call: (input) => t.invoke('owlto:miniapps-call', input),
      answerAsk: (answer) => t.invoke('owlto:miniapps-answer', answer),
      onAsk: (listener) => t.on<MiniappAsk>('owlto:miniapps-ask', listener),
      onChanged: (listener) => t.on('owlto:miniapps-changed', () => listener()),
      onStream: (listener) => t.on<MiniappStreamText>('owlto:miniapps-stream', listener),
      detail: (appId) => t.invoke('owlto:miniapps-detail', appId),
      saveSettings: (update) => t.invoke('owlto:miniapps-save-settings', update),
      setGrant: (input) => t.invoke('owlto:miniapps-set-grant', input),
      remove: (appId) => t.invoke('owlto:miniapps-remove', appId),
      openSystemSettings: (access) => t.invoke('owlto:miniapps-open-system-settings', access),
      onAccessNeeded: (listener) =>
        t.on<MiniappAccessNeeded>('owlto:miniapps-access-needed', listener),
      appearance: () => t.invoke('owlto:miniapps-appearance'),
      onAppearance: (listener) => t.on<MiniappAppearance>('owlto:miniapps-appearance', listener),
      hidePanel: () => t.invoke('owlto:miniapps-hide-panel'),
      onPanelOpen: (listener) => t.on<MiniappPanelOpen>('owlto:miniapps-panel-open', listener),
      skillTargets: () => t.invoke('owlto:miniapps-skill-targets'),
      installSkill: (target) => t.invoke('owlto:miniapps-skill-install', target),
      removeSkill: (target) => t.invoke('owlto:miniapps-skill-remove', target),
      exportShare: (appId) => t.invoke('owlto:miniapps-share-export', appId),
      openShare: () => t.invoke('owlto:miniapps-share-open'),
      importShare: (token) => t.invoke('owlto:miniapps-share-import', token)
    }
  }
}
