import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Server as McpServer } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import appPackage from '../../../package.json'

/** One tool a loopback endpoint serves. `ok: false` answers the call as an MCP tool error. */
export type LoopbackTool = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  call(input: unknown): Promise<{ ok: boolean; text: string }>
}

const HOST = '127.0.0.1'
const PATH = /^\/mcp\/([0-9a-f]{48})\/?$/

/**
 * A local Streamable HTTP MCP server for agents that only take MCP servers by
 * URL (Cursor and Antigravity over ACP). It listens on loopback only and starts
 * on first use. Each key (a worker session, a Router thread) gets its own
 * unguessable path, so a call always reaches the toolset it was given to.
 * Requests are stateless: every POST gets a fresh MCP server.
 */
export class LoopbackMcpServer {
  private server: Server | null = null
  private listening: Promise<number> | null = null
  private readonly tokens = new Map<string, string>()
  private readonly keys = new Map<string, string>()
  private closed = false

  /**
   * `tools` returns the key's toolset at call time, or null once the key has
   * none; `refusal` is the error text a call then gets.
   */
  constructor(
    private readonly name: string,
    private readonly tools: (key: string) => LoopbackTool[] | null,
    private readonly refusal: string
  ) {}

  /** The MCP URL for one key; the same key keeps the same URL. */
  async endpoint(key: string): Promise<string> {
    const port = await this.listen()
    let token = this.tokens.get(key)
    if (!token) {
      token = randomBytes(24).toString('hex')
      this.tokens.set(key, token)
      this.keys.set(token, key)
    }
    return `http://${HOST}:${port}/mcp/${token}`
  }

  /** Retires a key's endpoint, so its URL stops working. */
  forget(key: string): void {
    const token = this.tokens.get(key)
    if (!token) return
    this.tokens.delete(key)
    this.keys.delete(token)
  }

  close(): void {
    this.closed = true
    this.server?.close()
    this.server?.closeAllConnections()
    this.server = null
    this.listening = null
    this.tokens.clear()
    this.keys.clear()
  }

  private listen(): Promise<number> {
    if (this.closed) return Promise.reject(new Error(`The ${this.name} MCP server is closed.`))
    this.listening ??= new Promise<number>((resolve, reject) => {
      const server = createServer((req, res) => {
        void this.handle(req, res).catch(() => {
          if (!res.headersSent) res.writeHead(500)
          res.end()
        })
      })
      server.once('error', (error) => {
        this.listening = null
        reject(error)
      })
      server.listen(0, HOST, () => {
        this.server = server
        resolve((server.address() as AddressInfo).port)
      })
    })
    return this.listening
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const port = (this.server?.address() as AddressInfo | null)?.port
    const token = PATH.exec(new URL(req.url ?? '/', `http://${HOST}`).pathname)?.[1]
    const key = token ? this.keys.get(token) : undefined
    // A page in a browser can reach loopback too; the Host check stops DNS rebinding.
    const host = req.headers.host
    if (key === undefined || (host !== `${HOST}:${port}` && host !== `localhost:${port}`)) {
      res.writeHead(404).end()
      return
    }
    const mcp = new McpServer(
      { name: this.name, version: appPackage.version },
      { capabilities: { tools: {} } }
    )
    mcp.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: (this.tools(key) ?? []).map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema as { type: 'object' }
      }))
    }))
    mcp.setRequestHandler(CallToolRequestSchema, async (request) => {
      const tools = this.tools(key)
      const tool = tools?.find((t) => t.name === request.params.name)
      const result = !tools
        ? { ok: false, text: this.refusal }
        : tool
          ? await tool.call(request.params.arguments ?? {})
          : { ok: false, text: `Unknown tool ${request.params.name}.` }
      return { content: [{ type: 'text', text: result.text }], isError: !result.ok }
    })
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true
    })
    res.on('close', () => {
      void transport.close()
      void mcp.close()
    })
    await mcp.connect(transport)
    await transport.handleRequest(req, res)
  }
}
