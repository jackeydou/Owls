import { chmodSync, existsSync, unlinkSync } from 'node:fs'
import { connect, createServer, type Server, type Socket } from 'node:net'
import type { UiRequest } from '@owlto/sdk/client/wire.js'
import type { Reply } from '@owlto/sdk/shared/app.js'

/** What the CLI asks the daemon for. */
export type ControlOp =
  | { op: 'call'; method: string; input?: unknown }
  | { op: 'status' }
  | { op: 'web-link' }
  | { op: 'web-sign-out' }
  | { op: 'watch' }
  | { op: 'stop' }
  /** Stops, then runs the same serve command again (after `owlto update`). */
  | { op: 'restart' }
/** CLI → daemon, one JSON object per line. */
export type ControlRequest =
  | (ControlOp & { id: number })
  | { op: 'ui-reply'; id: number; value: unknown }
/** Daemon → CLI. */
export type ControlResponse =
  | { id: number; reply: Reply<unknown> }
  | { t: 'ui'; id: number; request: UiRequest }
  | { t: 'event'; channel: string; payload: unknown }

export type ServerStatus = {
  version: string
  dataRoot: string
  pid: number
  urls: string[]
  webClients: number
  /** The release folder the server runs from. */
  installRoot: string
}

/** One CLI process on the control socket. */
export class ControlConnection {
  private buffer = ''
  private nextUi = 1
  private readonly pending = new Map<number, (value: unknown) => void>()
  watching = false

  constructor(
    readonly socket: Socket,
    private readonly handle: (
      request: ControlOp & { id: number },
      connection: ControlConnection
    ) => Promise<Reply<unknown>>
  ) {
    socket.setEncoding('utf8')
    socket.on('data', (chunk: string) => {
      this.buffer += chunk
      for (;;) {
        const end = this.buffer.indexOf('\n')
        if (end < 0) break
        const line = this.buffer.slice(0, end)
        this.buffer = this.buffer.slice(end + 1)
        this.receive(line)
      }
    })
    socket.on('error', () => {})
    socket.on('close', () => {
      for (const resolve of this.pending.values()) resolve(null)
      this.pending.clear()
    })
  }

  send(message: ControlResponse): void {
    if (!this.socket.destroyed) this.socket.write(`${JSON.stringify(message)}\n`)
  }

  /** Asks the person at the terminal, such as to open a sign-in link. */
  ask(request: UiRequest): Promise<unknown> {
    const id = this.nextUi++
    return new Promise((resolve) => {
      this.pending.set(id, resolve)
      this.send({ t: 'ui', id, request })
    })
  }

  private receive(line: string): void {
    let request: ControlRequest
    try {
      request = JSON.parse(line) as ControlRequest
    } catch {
      return
    }
    if (request.op === 'ui-reply') {
      const resolve = this.pending.get(request.id)
      this.pending.delete(request.id)
      resolve?.(request.value)
      return
    }
    void this.handle(request, this).then((reply) => this.send({ id: request.id, reply }))
  }
}

/** Whether a daemon already answers on `path`. */
export function controlAlive(path: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!existsSync(path)) {
      resolve(false)
      return
    }
    const socket = connect(path)
    socket.once('connect', () => {
      socket.end()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
}

/**
 * The CLI's way in: a Unix socket in the data root that only this user can open. Whoever
 * can open it is the server's owner, so it needs no sign-in.
 */
export async function listenControl(
  path: string,
  handle: (
    request: ControlOp & { id: number },
    connection: ControlConnection
  ) => Promise<Reply<unknown>>
): Promise<Server> {
  if (await controlAlive(path))
    throw new Error('An Owlto server is already running on this data root.')
  if (existsSync(path)) unlinkSync(path)
  const server = createServer((socket) => new ControlConnection(socket, handle))
  // The socket is created with the umask's mode; keep it private from the first moment.
  const umask = process.umask(0o077)
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(path, () => {
        server.off('error', reject)
        resolve()
      })
    })
  } finally {
    process.umask(umask)
  }
  chmodSync(path, 0o600)
  return server
}
