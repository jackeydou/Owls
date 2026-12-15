import { type ChildProcess, spawn } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'

export type CdpParams = Record<string, unknown> | undefined
export type CdpEvent = { method: string; params: Record<string, unknown>; sessionId?: string }

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void }

export class CdpError extends Error {}

/** The line of Chromium's stderr that says why it stopped: its FATAL line, else the last one. */
export function exitReason(stderr: string): string {
  const lines = stderr
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const fatal = lines.find((line) => line.includes(':FATAL:') || /no usable sandbox/i.test(line))
  return (fatal ?? lines.at(-1) ?? '').slice(0, 500)
}

/**
 * Chromium's DevTools protocol over `--remote-debugging-pipe`: fd 3 into the browser, fd 4
 * out, one NUL-terminated JSON message each. A pipe opens no port, so no other process on
 * the server can reach the browser; workers only get the gate's per-worker endpoints.
 */
export class CdpPipe {
  private nextId = 1
  private buffer = ''
  private readonly pending = new Map<number, Pending>()
  private readonly listeners = new Set<(event: CdpEvent) => void>()
  private closed = false
  /** Chromium's last stderr lines, to say why it would not start or stopped. */
  private stderr = ''
  readonly exited: Promise<void>

  private constructor(
    readonly child: ChildProcess,
    private readonly input: Writable,
    output: Readable
  ) {
    output.setEncoding('utf8')
    output.on('data', (chunk: string) => this.receive(chunk))
    // A browser that dies resets its pipes; the exit below reports it, so these must not throw.
    output.on('error', () => {})
    input.on('error', () => {})
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-20_000)
    })
    this.exited = new Promise((resolve) => {
      let done = false
      const exit = () => {
        if (done) return
        done = true
        this.closed = true
        const why = exitReason(this.stderr)
        const error = new CdpError(why ? `The browser exited: ${why}` : 'The browser exited.')
        for (const entry of this.pending.values()) entry.reject(error)
        this.pending.clear()
        resolve()
      }
      child.once('exit', exit)
      // A missing or unrunnable binary emits 'error' and may never emit 'exit'.
      child.once('error', (error) => {
        this.stderr += `\n${error.message}`
        exit()
      })
    })
  }

  static launch(executable: string, args: string[]): CdpPipe {
    const child = spawn(executable, [...args, '--remote-debugging-pipe'], {
      stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe']
    })
    const input = child.stdio[3] as Writable
    const output = child.stdio[4] as Readable
    return new CdpPipe(child, input, output)
  }

  send(method: string, params?: CdpParams, sessionId?: string): Promise<unknown> {
    if (this.closed) return Promise.reject(new CdpError('The browser is not running.'))
    const id = this.nextId++
    const message = JSON.stringify({
      id,
      method,
      params: params ?? {},
      ...(sessionId ? { sessionId } : {})
    })
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.input.write(`${message}\0`)
    })
  }

  onEvent(listener: (event: CdpEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  close(): void {
    if (this.closed) return
    void this.send('Browser.close').catch(() => {})
    setTimeout(() => this.child.kill('SIGKILL'), 3_000).unref()
  }

  private receive(chunk: string): void {
    this.buffer += chunk
    for (;;) {
      const end = this.buffer.indexOf('\0')
      if (end < 0) return
      const text = this.buffer.slice(0, end)
      this.buffer = this.buffer.slice(end + 1)
      let message: {
        id?: number
        result?: unknown
        error?: { message?: string }
        method?: string
        params?: Record<string, unknown>
        sessionId?: string
      }
      try {
        message = JSON.parse(text)
      } catch {
        continue
      }
      if (typeof message.id === 'number') {
        const entry = this.pending.get(message.id)
        this.pending.delete(message.id)
        if (!entry) continue
        if (message.error) entry.reject(new CdpError(message.error.message ?? 'CDP error'))
        else entry.resolve(message.result ?? {})
        continue
      }
      if (typeof message.method !== 'string') continue
      const event: CdpEvent = {
        method: message.method,
        params: message.params ?? {},
        ...(message.sessionId ? { sessionId: message.sessionId } : {})
      }
      for (const listener of this.listeners) listener(event)
    }
  }
}
