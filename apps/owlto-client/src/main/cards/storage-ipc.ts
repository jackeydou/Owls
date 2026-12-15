import type { IpcHandle } from '@owlto/sdk/core/app/rpc.js'
import type { NotesStorageService } from '@owlto/sdk/core/cards/storage.js'
import { notesLocationSchema } from '@owlto/sdk/shared/app.js'
import { shell } from 'electron'

/** Settings → Experiments: where notes live, and the switch that moves them. */
export function registerNotesStorageIpc(handle: IpcHandle, storage: NotesStorageService): void {
  handle('cards-storage', () => storage.storage())
  handle('cards-reveal-storage', async () => {
    const failure = await shell.openPath((await storage.storage()).folder)
    if (failure) throw new Error(failure)
  })
  handle('cards-set-storage', (input) => storage.setLocation(notesLocationSchema.parse(input)))
}
