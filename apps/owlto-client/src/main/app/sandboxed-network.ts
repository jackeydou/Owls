import {
  publicWebRequestAllowed,
  type ResolveHost,
  resolveHost
} from '@owlto/sdk/core/app/network-guard.js'
import { NOTE_ASSET_SCHEME } from '@owlto/sdk/shared/note-directives.js'
import type { Session } from 'electron'

export { privateAddress, publicWebRequestAllowed } from '@owlto/sdk/core/app/network-guard.js'

const frameUrl = (frame: { url: string } | null | undefined): string => {
  try {
    return frame?.url ?? ''
  } catch {
    return ''
  }
}

/**
 * Checks the web requests of note frames in `session` (`publicWebRequestAllowed`); every other
 * request passes untouched. A session takes one `onBeforeRequest` listener, so this must be
 * the only one on the app window's session.
 */
export function guardNoteNetwork(session: Session, resolve: ResolveHost = resolveHost): void {
  session.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (details, callback) => {
      if (!frameUrl(details.frame).startsWith(`${NOTE_ASSET_SCHEME}:`)) {
        callback({})
        return
      }
      void publicWebRequestAllowed(details.url, resolve).then(
        (allowed) => callback({ cancel: !allowed }),
        () => callback({ cancel: true })
      )
    }
  )
}
