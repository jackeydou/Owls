import {
  ascAccountIdSchema,
  ascAddAccountSchema,
  ascAppsSchema,
  ascDistributeSchema,
  ascInviteSchema,
  ascProjectSchema,
  ascReplySchema
} from '../../shared/app-store.js'
import type { IpcHandle } from '../app/ipc.js'
import type { AppStoreService } from './service.js'

/** The `asc-*` channels behind `window.owlto.appStore`. */
export function registerAppStoreIpc(handle: IpcHandle, service: AppStoreService): void {
  handle('asc-accounts', () => service.accounts())
  handle('asc-add-account', (input) => service.addAccount(ascAddAccountSchema.parse(input)))
  handle('asc-remove-account', (input) => service.removeAccount(ascAccountIdSchema.parse(input)))
  handle('asc-apps', (input) => service.apps(ascAppsSchema.parse(input).accountId))
  handle('asc-overview', (input) => service.overview(ascProjectSchema.parse(input).projectId))
  handle('asc-distribute', (input) => service.distribute(ascDistributeSchema.parse(input)))
  handle('asc-invite', (input) => service.invite(ascInviteSchema.parse(input)))
  handle('asc-reply', (input) => service.reply(ascReplySchema.parse(input)))
}
