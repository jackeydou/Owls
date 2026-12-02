import {
  ascAccountIdSchema,
  ascAddAccountSchema,
  ascAppsSchema,
  ascCreateVersionSchema,
  ascDeleteScreenshotSchema,
  ascDistributeSchema,
  ascInviteSchema,
  ascProjectSchema,
  ascReplySchema,
  ascSaveVersionSchema,
  ascScreenshotsSchema,
  ascSetVendorSchema,
  ascUploadScreenshotSchema,
  ascVersionActionSchema,
  ascVersionSchema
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
  handle('asc-create-version', (input) =>
    service.createVersion(ascCreateVersionSchema.parse(input))
  )
  handle('asc-version', (input) => service.version(ascVersionSchema.parse(input)))
  handle('asc-save-version', (input) => service.saveVersion(ascSaveVersionSchema.parse(input)))
  handle('asc-version-action', (input) =>
    service.versionAction(ascVersionActionSchema.parse(input))
  )
  handle('asc-screenshots', (input) => {
    const { projectId, localizationId } = ascScreenshotsSchema.parse(input)
    return service.screenshots(projectId, localizationId)
  })
  handle('asc-upload-screenshot', (input) =>
    service.uploadScreenshot(ascUploadScreenshotSchema.parse(input))
  )
  handle('asc-set-vendor', (input) => service.setVendorNumber(ascSetVendorSchema.parse(input)))
  handle('asc-sales', (input) => service.sales(ascProjectSchema.parse(input).projectId))
  handle('asc-delete-screenshot', (input) =>
    service.deleteScreenshot(ascDeleteScreenshotSchema.parse(input))
  )
}
