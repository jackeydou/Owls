import type { Failure, Reply } from '@owlto/sdk/shared/app'
import type { PeerPermission } from '@owlto/sdk/shared/peers'
import type {
  RemoteMacPair,
  RemoteOverview,
  RemotePaired,
  RemoteRelayMac,
  RemoteRelayProvider
} from '@owlto/sdk/shared/remote'
import { create } from 'zustand'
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
  /** Uses a relay the user deployed, or the Owlto relay (null); the failure is for the form. */
  setRelayServer(url: string | null): Promise<Failure | null>
  setKeepAwake(enabled: boolean): Promise<void>
  dismissJustPaired(): Promise<void>
  startPairing(): Promise<void>
  cancelPairing(): Promise<void>
  revokeClient(deviceId: string): Promise<void>
  /** Resolves to the paired device with its safety code, or the failure for the form to show. */
  pair(input: RemoteMacPair): Promise<{ paired: RemotePaired } | { failure: Failure }>
  removeDevice(deviceId: string): Promise<void>
  /** Lets a paired device use this Mac, or turns it away while it stays paired. */
  setClientAllowed(deviceId: string, allowed: boolean): Promise<void>
  /** The safety code matched on both devices. */
  verifyDevice(deviceId: string): Promise<void>
  /**
   * Ends every pairing with a device: this Mac's with it and its access here. Stops at the
   * first failure, which shows in `error`.
   */
  forgetDevice(device: { deviceId: string; used: boolean; uses: boolean }): Promise<void>
  /**
   * Reconnects to a device now, whatever the backoff. Resolves true when this Mac's link to
   * it is open afterwards; a failure shows in `error`.
   */
  reconnectDevice(deviceId: string): Promise<boolean>
  /** The device whose details the Devices page shows, by its entry key; null for none. */
  detail: string | null
  showDetail(key: string | null): void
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
    setRelayServer: async (url) => {
      try {
        set({ overview: unwrap(await window.owlto.remote.setRelayServer(url)) })
        return null
      } catch (error) {
        return uiFailure(error)
      }
    },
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
    setClientAllowed: (deviceId, allowed) =>
      update(() => window.owlto.remote.setClientAllowed({ deviceId, allowed })),
    verifyDevice: (deviceId) => update(() => window.owlto.remote.verifyDevice(deviceId)),
    reconnectDevice: async (deviceId) => {
      await update(() => window.owlto.remote.reconnectDevice(deviceId))
      const device = get().overview?.devices.find((d) => d.deviceId === deviceId)
      return device?.status === 'online'
    },
    forgetDevice: async ({ deviceId, used, uses }) => {
      const steps = [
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
    detail: null,
    showDetail: (detail) => set({ detail }),
    setPeerPermission: (deviceId, permission) =>
      update(() => window.owlto.remote.setPeerPermission({ deviceId, permission }))
  }
})

/** Keeps the overview current while mounted; returns the cleanup. */
export function watchRemote(): () => void {
  void useRemoteStore.getState().load()
  return window.owlto.remote.onChanged((overview) => useRemoteStore.setState({ overview }))
}
