import { connect, type Socket } from 'node:net'
import { createInterface } from 'node:readline/promises'
import type { UiRequest } from '@owlto/sdk/client/wire.js'
import type { Reply } from '@owlto/sdk/shared/app.js'
import type { ControlOp, ControlResponse } from './control.js'

/** The CLI's end of the control socket. */
export class ControlClient {
  private nextId = 1
  private buffer = ''
  private readonly pending = new Map<number, (reply: Reply<unknown>) => void>()
  private readonly listeners = new Set<(channel: string, payload: unknown) => void>()

  private constructor(private readonly socket: Socket) {
    socket.setEncoding('utf8')
    socket.on('data', (chunk: string) => {
      this.buffer += chunk
      for (;;) {
        const end = this.buffer.indexOf('\n')
        if (end < 0) break
        const line = this.buffer.slice(0, end)
        this.buffer = this.buffer.slice(end + 1)
        void this.receive(JSON.parse(line) as ControlResponse)
      }
    })
    socket.on('close', () => {
      for (const resolve of this.pending.values()) {
        resolve({
          ok: false,
          error: { code: 'not_connected', message: 'The server closed the connection.' }
        })
      }
      this.pending.clear()
    })
  }

  static open(path: string): Promise<ControlClient> {
    return new Promise((resolve, reject) => {
      const socket = connect(path)
      socket.once('connect', () => resolve(new ControlClient(socket)))
      socket.once('error', () =>
        reject(new Error('No Owlto server is running. Start one with `owlto serve`.'))
      )
    })
  }

  request(body: ControlOp): Promise<Reply<unknown>> {
    const id = this.nextId++
    return new Promise((resolve) => {
      this.pending.set(id, resolve)
      this.socket.write(`${JSON.stringify({ ...body, id })}\n`)
    })
  }

  /** Calls a core method and returns its value, or throws its failure. */
  async call<T>(method: string, input?: unknown): Promise<T> {
    const reply = await this.request({ op: 'call', method, input })
    if (!reply.ok) throw new Error(reply.error.message || reply.error.code)
    return reply.value as T
  }

  onEvent(listener: (channel: string, payload: unknown) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  close(): void {
    this.socket.end()
  }

  private async receive(message: ControlResponse): Promise<void> {
    if ('reply' in message) {
      const resolve = this.pending.get(message.id)
      this.pending.delete(message.id)
      resolve?.(message.reply)
      return
    }
    if (message.t === 'event') {
      for (const listener of this.listeners) listener(message.channel, message.payload)
      return
    }
    const value = await answer(message.request)
    this.socket.write(`${JSON.stringify({ op: 'ui-reply', id: message.id, value })}\n`)
  }
}

/** What a terminal can answer for the server. */
async function answer(request: UiRequest): Promise<unknown> {
  switch (request.kind) {
    case 'open-url':
      console.log(`Open this link to continue: ${request.url}`)
      return null
    case 'confirm': {
      const prompt = createInterface({ input: process.stdin, output: process.stdout })
      const text = await prompt.question(`${request.request.message} [y/N] `)
      prompt.close()
      return /^y(es)?$/i.test(text.trim())
    }
    case 'save-text':
      process.stdout.write(request.text)
      return true
    default:
      return null
  }
}
