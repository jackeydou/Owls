import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'
import {
  type ClientMessage,
  decodeWire,
  encodeWire,
  type ServerMessage,
  type UiRequest
} from '@owlto/sdk/client/wire.js'
import { type WebSocket, WebSocketServer } from 'ws'
import type { ListenAddress } from './listen.js'
import type { RpcTable } from './rpc-table.js'
import { readCookie, SESSION_COOKIE, type WebAuth } from './web-auth.js'

const CHANNEL_PREFIX = 'owlto:'
const MAX_MESSAGE_BYTES = 64 * 1024 * 1024
const UI_TIMEOUT_MS = 10 * 60 * 1000

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon'
}

const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self' blob:; frame-ancestors 'none'",
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff'
}

const SIGNED_OUT = `<!doctype html><meta charset="utf-8"><title>Owlto</title>
<body style="font:15px system-ui;margin:15vh auto;max-width:32rem;color:#333">
<h1 style="font-size:20px">Sign in to Owlto</h1>
<p>Run <code>owlto web link</code> on the server and open the link it prints.</p></body>`

/** One signed-in browser tab. */
class WebClient {
  private nextUi = 1
  private readonly pending = new Map<number, (value: unknown) => void>()

  constructor(
    private readonly socket: WebSocket,
    private readonly table: RpcTable
  ) {
    socket.on('message', (data, binary) => {
      if (binary) return
      void this.receive(data.toString())
    })
    socket.on('close', () => {
      for (const resolve of this.pending.values()) resolve(null)
      this.pending.clear()
    })
  }

  send(message: ServerMessage): void {
    if (this.socket.readyState === this.socket.OPEN) this.socket.send(encodeWire(message))
  }

  ask(request: UiRequest): Promise<unknown> {
    const id = this.nextUi++
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        resolve(null)
      }, UI_TIMEOUT_MS)
      this.pending.set(id, (value) => {
        clearTimeout(timer)
        resolve(value)
      })
      this.send({ t: 'ui', id, request })
    })
  }

  private async receive(text: string): Promise<void> {
    let message: ClientMessage
    try {
      message = decodeWire(text) as ClientMessage
    } catch {
      return
    }
    if (message.t === 'ui-reply') {
      const resolve = this.pending.get(message.id)
      this.pending.delete(message.id)
      resolve?.(message.value)
      return
    }
    if (message.t !== 'call' || typeof message.channel !== 'string') return
    const method = message.channel.startsWith(CHANNEL_PREFIX)
      ? message.channel.slice(CHANNEL_PREFIX.length)
      : message.channel
    const reply = await this.table.call(
      { kind: 'web', ask: (request) => this.ask(request) },
      method,
      message.input
    )
    this.send({ t: 'reply', id: message.id, reply })
  }
}

export type WebServerDeps = {
  table: RpcTable
  auth: WebAuth
  /** The built Web UI (`dist/web`). */
  webRoot: string
  /** The last tab closed. */
  empty: () => void
}

/** The Web UI: static files, the sign-in link, and one WebSocket per tab. */
export class WebServer {
  private readonly servers: Server[] = []
  private readonly clients = new Set<WebClient>()
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES })

  constructor(private readonly deps: WebServerDeps) {}

  async listen(addresses: ListenAddress[]): Promise<void> {
    for (const address of addresses) {
      const server = createServer((request, response) => this.request(request, response))
      server.on('upgrade', (request, socket, head) => {
        if (!this.signedIn(request) || !this.sameOrigin(request) || this.path(request) !== '/ws') {
          socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
          return
        }
        this.sockets.handleUpgrade(request, socket, head, (ws) => {
          const client = new WebClient(ws, this.deps.table)
          this.clients.add(client)
          ws.on('close', () => {
            this.clients.delete(client)
            if (this.clients.size === 0) this.deps.empty()
          })
        })
      })
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(address.port, address.host, () => {
          server.off('error', reject)
          resolve()
        })
      })
      this.servers.push(server)
    }
  }

  /** Sends an app event to every tab. */
  broadcast(channel: string, payload?: unknown): void {
    for (const client of this.clients) client.send({ t: 'event', channel, payload })
  }

  clientCount(): number {
    return this.clients.size
  }

  close(): void {
    for (const server of this.servers) server.close()
    for (const socket of this.sockets.clients) socket.terminate()
  }

  private path(request: IncomingMessage): string {
    return new URL(request.url ?? '/', 'http://owlto').pathname
  }

  private signedIn(request: IncomingMessage): boolean {
    return this.deps.auth.valid(readCookie(request.headers.cookie, SESSION_COOKIE))
  }

  /** WebSockets skip the same-origin policy, so a tab on any other site is turned away here. */
  private sameOrigin(request: IncomingMessage): boolean {
    const origin = request.headers.origin
    const host = request.headers.host
    if (!origin || !host) return false
    try {
      return new URL(origin).host === host
    } catch {
      return false
    }
  }

  private request(request: IncomingMessage, response: ServerResponse): void {
    const url = new URL(request.url ?? '/', 'http://owlto')
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, SECURITY_HEADERS).end()
      return
    }
    if (url.pathname === '/login') {
      const granted = this.deps.auth.redeem(url.searchParams.get('token') ?? '')
      if (!granted) {
        response.writeHead(401, { ...SECURITY_HEADERS, 'content-type': TYPES['.html'] })
        response.end(SIGNED_OUT.replace('Sign in to Owlto', 'This link has expired or was used'))
        return
      }
      response.writeHead(302, {
        ...SECURITY_HEADERS,
        location: '/',
        'set-cookie': `${SESSION_COOKIE}=${granted.session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${granted.maxAgeSeconds}`
      })
      response.end()
      return
    }
    if (!this.signedIn(request)) {
      response.writeHead(401, { ...SECURITY_HEADERS, 'content-type': TYPES['.html'] })
      response.end(SIGNED_OUT)
      return
    }
    this.serveFile(url.pathname, response)
  }

  private serveFile(pathname: string, response: ServerResponse): void {
    const root = resolve(this.deps.webRoot)
    let decoded: string
    try {
      decoded = decodeURIComponent(pathname)
    } catch {
      response.writeHead(400, SECURITY_HEADERS).end()
      return
    }
    let file = resolve(join(root, normalize(decoded)))
    if (file !== root && !file.startsWith(root + sep)) {
      response.writeHead(404, SECURITY_HEADERS).end()
      return
    }
    // Single-page app: unknown paths get the page itself.
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html')
    if (!existsSync(file)) {
      response.writeHead(500, SECURITY_HEADERS).end('The Web UI is not built: run pnpm build.')
      return
    }
    const hashed = file.includes(`${sep}assets${sep}`)
    response.writeHead(200, {
      ...SECURITY_HEADERS,
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache'
    })
    createReadStream(file).pipe(response)
  }
}
