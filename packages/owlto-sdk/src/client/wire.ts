import type { ConfirmRequest } from '../core/app/rpc.js'
import type { Reply } from '../shared/app.js'

/**
 * The messages between the server and a Web UI tab over one WebSocket. Calls carry the
 * same channel names as Electron IPC; `ui` is the server asking the tab for something only
 * the person can answer, such as which folder to add.
 */
export type ClientMessage =
  | { t: 'call'; id: number; channel: string; input: unknown }
  | { t: 'ui-reply'; id: number; value: unknown }
export type ServerMessage =
  | { t: 'reply'; id: number; reply: Reply<unknown> }
  | { t: 'event'; channel: string; payload: unknown }
  | { t: 'ui'; id: number; request: UiRequest }

export type UiRequest =
  | { kind: 'confirm'; request: ConfirmRequest }
  | { kind: 'pick-folder'; defaultPath: string }
  | { kind: 'pick-file'; defaultPath: string }
  | { kind: 'save-text'; defaultName: string; text: string }
  | { kind: 'open-url'; url: string }

/** A directory listing for the Web UI's folder picker. */
export type DirectoryListing = {
  path: string
  parent: string | null
  entries: Array<{ name: string; kind: 'folder' | 'file' }>
}

const BYTES = '$owltoBytes'

function toBase64(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(text)
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0))
}

/** JSON that keeps `Uint8Array` values, which attachments and screenshots carry. */
export function encodeWire(message: ClientMessage | ServerMessage): string {
  // `this[key]` is the value before `toJSON`, which turns a Buffer into a plain array.
  return JSON.stringify(message, function (this: Record<string, unknown>, key, value: unknown) {
    const raw = this[key]
    return raw instanceof Uint8Array ? { [BYTES]: toBase64(raw) } : value
  })
}

export function decodeWire(text: string): unknown {
  return JSON.parse(text, (_key, value: unknown) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const bytes = (value as Record<string, unknown>)[BYTES]
      if (typeof bytes === 'string' && Object.keys(value).length === 1) return fromBase64(bytes)
    }
    return value
  })
}
