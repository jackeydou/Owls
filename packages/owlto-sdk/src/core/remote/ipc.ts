import { z } from 'zod'
import { deviceIdSchema } from '../../shared/app.js'
import { resolvePeerAskSchema, setPeerPermissionSchema } from '../../shared/peers.js'
import { relayServerInputSchema } from '../../shared/relay-server.js'
import {
  relayMailboxSchema,
  remoteCallSchema,
  remoteMacPairSchema,
  remoteRelayProviderSchema,
  setClientAllowedSchema
} from '../../shared/remote.js'
import { OwltoError } from '../app/errors.js'
import type { IpcHandle } from '../app/rpc.js'
import type { PeerService } from './peer-service.js'
import type { RemoteService } from './service.js'

/** The `remote-*` channels behind `window.owlto.remote`. */
export function registerRemoteIpc(
  handle: IpcHandle,
  remote: RemoteService,
  peers: PeerService
): void {
  handle('remote-peer-permission', (input) => {
    const { deviceId, permission } = setPeerPermissionSchema.parse(input)
    peers.setPermission(deviceId, permission)
    return remote.overview()
  })
  handle('remote-peer-resolve-ask', (input) => {
    peers.resolveAsk(resolvePeerAskSchema.parse(input))
    return null
  })
  handle('remote-peer-asks', () => peers.recentAsks())
  handle('remote-overview', () => remote.overview())
  handle('remote-set-access', (input) => remote.setAccess(z.boolean().parse(input)))
  handle('remote-set-relay', (input) => remote.setRelay(z.boolean().parse(input)))
  handle('remote-set-relay-server', (input) =>
    remote.setRelayServer(relayServerInputSchema.parse(input))
  )
  handle('remote-start-pairing', () => remote.startPairing())
  handle('remote-cancel-pairing', () => remote.cancelPairing())
  handle('remote-set-keep-awake', (input) => remote.setKeepAwake(z.boolean().parse(input)))
  handle('remote-dismiss-just-paired', () => remote.dismissJustPaired())
  handle('remote-revoke-client', (input) => remote.revokeClient(deviceIdSchema.parse(input)))
  handle('remote-pair', (input) => {
    // Through the relay, Macs connect only to Macs on their own relay account, which pair on
    // their own; by hand, a Mac pairs on the same network.
    const parsed = remoteMacPairSchema.safeParse(input)
    if (!parsed.success)
      throw new OwltoError(
        'remote_pairing_failed',
        'Enter the address and code the other Mac shows. Over the internet, sign both Macs in to the same relay account instead.'
      )
    return remote.pair(parsed.data)
  })
  handle('remote-set-client-allowed', (input) => {
    const { deviceId, allowed } = setClientAllowedSchema.parse(input)
    return remote.setClientAllowed(deviceId, allowed)
  })
  handle('remote-verify-device', (input) => remote.verifyDevice(deviceIdSchema.parse(input)))
  handle('remote-remove-device', (input) => remote.removeDevice(deviceIdSchema.parse(input)))
  handle('remote-reconnect-device', (input) => remote.reconnectDevice(deviceIdSchema.parse(input)))
  handle('remote-relay-sign-in', (input) =>
    remote.relaySignIn(remoteRelayProviderSchema.parse(input))
  )
  handle('remote-relay-retry', () => remote.relayRetry())
  handle('remote-relay-cancel-sign-in', () => remote.relayCancelSignIn())
  handle('remote-relay-sign-out', () => remote.relaySignOut())
  handle('remote-relay-macs', () => remote.relayMacs())
  handle('remote-relay-remove-mac', (input) =>
    remote.relayRemoveMac(relayMailboxSchema.parse(input))
  )
  handle('remote-call', (input) => {
    const { deviceId, method, params } = remoteCallSchema.parse(input)
    return remote.call(deviceId, method, params)
  })
}
