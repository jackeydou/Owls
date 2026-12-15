import type { OwltoTransport } from '@owlto/sdk/client/owlto-api.js'
import {
  type ClientMessage,
  decodeWire,
  encodeWire,
  type ServerMessage,
  type UiRequest
} from '@owlto/sdk/client/wire.js'
import type { Reply } from '@owlto/sdk/shared/app.js'

const RETRY_MS = [500, 1000, 2000, 5000]

export type WebTransport = OwltoTransport & {
  /** Calls a method the Electron preload does not have, such as the folder picker's listing. */
  call<T>(method: string, input?: unknown): Promise<Reply<T>>
  /** Fires when the link to the server drops or comes back. */
  onConnection(listener: (connected: boolean) => void): () => void
}

/**
 * `window.owlto` over one WebSocket to the server, reconnecting on its own. Calls made
 * while the link is down wait for it; events resume once it is back.
 */
export function connectWebTransport(
  answer: (request: UiRequest) => Promise<unknown>
): WebTransport {
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
  const pending = new Map<number, (reply: Reply<unknown>) => void>()
  const queue: string[] = []
  const listeners = new Map<string, Set<(payload: unknown) => void>>()
  const connectionListeners = new Set<(connected: boolean) => void>()
  let socket: WebSocket | null = null
  let nextId = 1
  let attempt = 0

  const send = (message: ClientMessage) => {
    const text = encodeWire(message)
    if (socket?.readyState === WebSocket.OPEN) socket.send(text)
    else queue.push(text)
  }

  const open = () => {
    const ws = new WebSocket(url)
    socket = ws
    ws.onopen = () => {
      attempt = 0
      for (const text of queue.splice(0)) ws.send(text)
      for (const listener of connectionListeners) listener(true)
    }
    ws.onmessage = (event) => {
      const message = decodeWire(String(event.data)) as ServerMessage
      if (message.t === 'reply') {
        const resolve = pending.get(message.id)
        pending.delete(message.id)
        resolve?.(message.reply)
      } else if (message.t === 'event') {
        for (const listener of listeners.get(message.channel) ?? []) listener(message.payload)
      } else if (message.t === 'ui') {
        void answer(message.request).then((value) => send({ t: 'ui-reply', id: message.id, value }))
      }
    }
    ws.onclose = () => {
      socket = null
      for (const listener of connectionListeners) listener(false)
      const delay = RETRY_MS[Math.min(attempt++, RETRY_MS.length - 1)]
      // A refused upgrade looks like any drop; a signed-out page load tells them apart.
      void fetch('/', { method: 'HEAD', cache: 'no-store' })
        .then((response) => {
          if (response.status === 401) location.reload()
          else setTimeout(open, delay)
        })
        .catch(() => setTimeout(open, delay))
    }
  }
  open()

  const call = <T>(channel: string, input?: unknown): Promise<Reply<T>> => {
    const id = nextId++
    return new Promise((resolve) => {
      pending.set(id, resolve as (reply: Reply<unknown>) => void)
      send({ t: 'call', id, channel, input })
    })
  }

  return {
    invoke: <T>(channel: string, ...args: unknown[]) => call(channel, args[0]) as Promise<T>,
    on: <T>(channel: string, listener: (payload: T) => void) => {
      const set = listeners.get(channel) ?? new Set()
      listeners.set(channel, set)
      const wrapped = listener as (payload: unknown) => void
      set.add(wrapped)
      return () => set.delete(wrapped)
    },
    call,
    onConnection: (listener) => {
      connectionListeners.add(listener)
      return () => connectionListeners.delete(listener)
    }
  }
}
