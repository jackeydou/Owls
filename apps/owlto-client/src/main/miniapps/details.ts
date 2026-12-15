import type { MiniappService } from '@owlto/sdk/core/miniapps/service.js'
import type { MiniappStore } from '@owlto/sdk/core/miniapps/store.js'
import type {
  MiniappAppSettings,
  MiniappDetail,
  MiniappMacAccess
} from '@owlto/sdk/shared/miniapps.js'
import type { MiniappHotkeyStatus } from './hotkeys.js'

/** Calls the app settings dialog lists. */
const CALL_LOG_SHOWN = 50

/** What the settings dialog asks main besides the store: hotkeys and macOS access. */
export type MiniappDetailState = {
  hotkeyStatus: (appId: string) => MiniappHotkeyStatus
  macAccess: () => Record<MiniappMacAccess, boolean>
}

/** One app's manifest, settings, grants, and call log, for its settings dialog. */
export function miniappDetail(
  service: MiniappService,
  store: MiniappStore,
  state: MiniappDetailState,
  appId: string
): MiniappDetail {
  const summary = service.list().find((app) => app.id === appId)
  if (!summary) throw new Error('That mini app does not exist.')
  const read = service.readManifest(appId)
  return {
    id: summary.id,
    name: summary.name,
    manifest: read.ok
      ? {
          permissions: read.manifest.permissions,
          hosts: [...new Set(read.manifest.network?.hosts ?? [])].sort(),
          suggested: read.manifest.ai?.suggested ?? null
        }
      : null,
    manifestProblem: read.ok ? null : read.problem,
    surface: service.surface(appId).kind,
    settings: store.settings(appId),
    hotkeyStatus: state.hotkeyStatus(appId),
    granted: store.grants(appId),
    macAccess: state.macAccess(),
    usage: {
      lastMinute: store.callsSince(appId, 60_000),
      lastDay: store.callsSince(appId, 86_400_000)
    },
    calls: store.calls(appId, CALL_LOG_SHOWN)
  }
}

/**
 * Saves an app's settings. Only hosts the app declares are kept, and a hotkey another app
 * has is refused. Returns whether the hosts its page may reach changed, so an open window
 * can reload under the new policy, and whether the hotkey changed.
 */
export function saveMiniappSettings(
  service: MiniappService,
  store: MiniappStore,
  appId: string,
  settings: MiniappAppSettings
): { hostsChanged: boolean; hotkeyChanged: boolean } {
  const apps = service.list()
  if (!apps.some((app) => app.id === appId)) throw new Error('That mini app does not exist.')
  const other = settings.hotkey
    ? store.hotkeys().find((entry) => entry.hotkey === settings.hotkey && entry.appId !== appId)
    : undefined
  if (other) {
    const name = apps.find((app) => app.id === other.appId)?.name ?? other.appId
    throw new Error(`“${name}” already uses that hotkey.`)
  }
  const hotkeyBefore = store.settings(appId).hotkey
  const read = service.readManifest(appId)
  const declared = new Set(read.ok ? (read.manifest.network?.hosts ?? []) : [])
  const before = service.allowedHosts(appId).join('\n')
  store.saveSettings(appId, {
    ...settings,
    hosts: settings.hosts.filter((host) => declared.has(host))
  })
  return {
    hostsChanged: service.allowedHosts(appId).join('\n') !== before,
    hotkeyChanged: settings.hotkey !== hotkeyBefore
  }
}
