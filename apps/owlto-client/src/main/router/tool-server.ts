import { LoopbackMcpServer, type LoopbackTool } from './loopback-mcp.js'
import { type RouterTool, toolErrorText, toolJsonSchema } from './tools.js'

/** The MCP server name an ACP Router engine sees its tools under. */
export const ROUTER_TOOL_SERVER = 'owlto'

function loopbackTool(tool: RouterTool): LoopbackTool {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: toolJsonSchema(tool),
    async call(input) {
      try {
        return { ok: true, text: await tool.execute(input) }
      } catch (error) {
        return { ok: false, text: toolErrorText(error) }
      }
    }
  }
}

/**
 * Serves each Router thread's tools over loopback MCP, for Router engines that
 * take tools only as MCP servers by URL (Cursor and Antigravity over ACP). A
 * thread keeps one endpoint; serving it again replaces its tools, so a rebuilt
 * engine never leaves the old set reachable.
 */
export class RouterToolServer {
  private readonly toolsets = new Map<string, LoopbackTool[]>()
  private readonly server = new LoopbackMcpServer(
    ROUTER_TOOL_SERVER,
    (routerId) => this.toolsets.get(routerId) ?? null,
    'Owlto takes Router tool calls only from a running Router.'
  )

  /** Puts `tools` behind the thread's endpoint and returns a lookup of its URL. */
  serve(routerId: string, tools: RouterTool[]): () => Promise<string> {
    this.toolsets.set(routerId, tools.map(loopbackTool))
    return () => this.server.endpoint(routerId)
  }

  /** Takes a thread's tools and endpoint away; its URL stops working. */
  release(routerId: string): void {
    this.toolsets.delete(routerId)
    this.server.forget(routerId)
  }

  close(): void {
    this.toolsets.clear()
    this.server.close()
  }
}
