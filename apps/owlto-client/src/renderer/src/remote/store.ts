import { create } from 'zustand'
import type { Failure, Reply } from '../../../shared/app'
import type { PeerPermission } from '../../../shared/peers'
import type {
  RemoteOverview,
  RemotePair,
  RemotePaired,
  RemoteRelayMac,
  RemoteRelayProvider
} from '../../../shared/remote'
import { UIError, uiFailure } from '../app/failures'
import { useAppStore } from '../app/store'
import { viewingDevice } from './viewing'

type RemoteState = {
  overview: RemoteOverview | null
  /** The last failure of a settings action, shown inline on the Devices page. */
  error: Failure | null
  load(): Promise<void>
  setAccess(enabled: boolean): Promise<void>
  setRelay(enabled: boolean): Promise<void>
  setKeepAwake(enabled: boolean): Promise<void>
  dismissJustPaired(): Promise<void>
  startPairing(): Promise<void>
  cancelPairing(): Promise<void>
  revokeClient(deviceId: string): Promise<void>
  /** Resolves to the paired device with its safety code, or the failure for the form to show. */
  pair(input: RemotePair): Promise<{ paired: RemotePaired } | { failure: Failure }>
  removeDevice(deviceId: string): Promise<void>
  /**
   * Ends every relation with a device: its link, this Mac's pairing with it, and its access
   * here. Stops at the first failure, which shows in `error`.
   */
  forgetDevice(device: {
    deviceId: string
    linked: boolean
    used: boolean
    uses: boolean
  }): Promise<void>
  relaySignIn(provider: RemoteRelayProvider): Promise<void>
  relayCancelSignIn(): Promise<void>
  relayRetry(): Promise<void>
  relaySignOut(): Promise<void>
  /** The Macs on this relay account; null until loaded. */
  relayMacs: RemoteRelayMac[] | null
  relayMacsError: Failure | null
  loadRelayMacs(): Promise<void>
  relayRemoveMac(mailbox: string): Promise<void>
  clearError(): void
  linkPeer(deviceId: string): Promise<void>
  acceptPeer(deviceId: string): Promise<void>
  unlinkPeer(deviceId: string): Promise<void>
  setPeerPermission(deviceId: string, permission: PeerPermission): Promise<void>
}

function unwrap<T>(reply: Reply<T>): T {
  if (!reply.ok) throw new UIError(reply.error)
  return reply.value
}

export const useRemoteStore = create<RemoteState>((set, get) => {
  async function update(fn: () => Promise<Reply<RemoteOverview>>): Promise<void> {
    try {
      set({ error: null })
      set({ overview: unwrap(await fn()) })
    } catch (error) {
      set({ error: uiFailure(error) })
    }
  }
  return {
    overview: null,
    error: null,
    load: () => update(() => window.owlto.remote.overview()),
    setAccess: (enabled) => update(() => window.owlto.remote.setAccess(enabled)),
    setRelay: (enabled) => update(() => window.owlto.remote.setRelay(enabled)),
    setKeepAwake: (enabled) => update(() => window.owlto.remote.setKeepAwake(enabled)),
    dismissJustPaired: () => update(() => window.owlto.remote.dismissJustPaired()),
    startPairing: () => update(() => window.owlto.remote.startPairing()),
    cancelPairing: () => update(() => window.owlto.remote.cancelPairing()),
    revokeClient: (deviceId) => update(() => window.owlto.remote.revokeClient(deviceId)),
    pair: async (input) => {
      try {
        const paired = unwrap(await window.owlto.remote.pair(input))
        await get().load()
        return { paired }
      } catch (error) {
        return { failure: uiFailure(error) }
      }
    },
    removeDevice: async (deviceId) => {
      if (viewingDevice() === deviceId) await useAppStore.getState().viewDevice(null)
      await update(() => window.owlto.remote.removeDevice(deviceId))
    },
    forgetDevice: async ({ deviceId, linked, used, uses }) => {
      const steps = [
        linked ? () => get().unlinkPeer(deviceId) : null,
        used ? () => get().removeDevice(deviceId) : null,
        uses ? () => get().revokeClient(deviceId) : null
      ]
      for (const step of steps) {
        if (!step) continue
        await step()
        if (get().error) return
      }
    },
    relaySignIn: (provider) => update(() => window.owlto.remote.relaySignIn(provider)),
    relayCancelSignIn: () => update(() => window.owlto.remote.relayCancelSignIn()),
    relayRetry: () => update(() => window.owlto.remote.relayRetry()),
    relaySignOut: async () => {
      await update(() => window.owlto.remote.relaySignOut())
      set({ relayMacs: null, relayMacsError: null })
    },
    relayMacs: null,
    relayMacsError: null,
    loadRelayMacs: async () => {
      try {
        set({ relayMacs: unwrap(await window.owlto.remote.relayMacs()), relayMacsError: null })
      } catch (error) {
        set({ relayMacsError: uiFailure(error) })
      }
    },
    relayRemoveMac: async (mailbox) => {
      try {
        set({
          relayMacs: unwrap(await window.owlto.remote.relayRemoveMac(mailbox)),
          relayMacsError: null
        })
      } catch (error) {
        set({ relayMacsError: uiFailure(error) })
      }
    },
    clearError: () => set({ error: null }),
    linkPeer: (deviceId) => update(() => window.owlto.remote.linkPeer(deviceId)),
    acceptPeer: (deviceId) => update(() => window.owlto.remote.acceptPeer(deviceId)),
    unlinkPeer: (deviceId) => update(() => window.owlto.remote.unlinkPeer(deviceId)),
    setPeerPermission: (deviceId, permission) =>
      update(() => window.owlto.remote.setPeerPermission({ deviceId, permission }))
  }
})

/** Keeps the overview current while mounted; returns the cleanup. */
export function watchRemote(): () => void {
  void useRemoteStore.getState().load()
  return window.owlto.remote.onChanged((overview) => useRemoteStore.setState({ overview }))
}
