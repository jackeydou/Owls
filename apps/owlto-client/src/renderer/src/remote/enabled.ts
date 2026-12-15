import { remoteRouterAvailable } from '@owlto/sdk/shared/updates'
import { useAppStore } from '../app/store'

/**
 * Remote Router is still being tried out: debug packages ("Owlto Debug"), `pnpm dev` and beta
 * releases ship it (electron.vite.config.ts), and stable builds show it on the beta channel.
 * Elsewhere Settings → Devices, the device filter and the cross-device experiment are hidden.
 */
export function useRemoteRouterEnabled(): boolean {
  return useAppStore((s) =>
    remoteRouterAvailable(__OWLTO_REMOTE_ROUTER__, s.settings.updateChannel)
  )
}
