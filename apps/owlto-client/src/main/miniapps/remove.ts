import { miniappIdSchema } from '../../shared/miniapps.js'
import type { MiniappService } from './service.js'
import type { MiniappStore } from './store.js'

/** Everything that holds a deleted app: its folder, its data, and what this session keeps. */
export type MiniappRemoveDeps = {
  miniapps: Pick<MiniappService, 'remove'>
  store: Pick<MiniappStore, 'forget' | 'hotkeys'>
  /** Closes the app's window and panel, so nothing keeps running it. */
  close: (appId: string) => void
  /** Drops what this session remembers for the app: declined asks, the app it acts on. */
  forget: (appId: string) => void
  /** Registers the hotkeys still saved, which no longer include the app's. */
  syncHotkeys: (entries: { appId: string; hotkey: string }[]) => void
}

/**
 * Deletes a mini app for good: closes it, removes its folder (source and build output), then
 * the data Owlto keeps for it in owlto.db (storage, permissions, settings, call log) and its
 * hotkey. The folder goes first: when that fails, the app and its data stay whole.
 */
export async function removeMiniapp(deps: MiniappRemoveDeps, appId: string): Promise<void> {
  const id = miniappIdSchema.parse(appId)
  deps.close(id)
  await deps.miniapps.remove(id)
  deps.store.forget(id)
  deps.forget(id)
  deps.syncHotkeys(deps.store.hotkeys())
}
