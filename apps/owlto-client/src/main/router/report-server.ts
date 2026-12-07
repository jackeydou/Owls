import { LoopbackMcpServer } from './loopback-mcp.js'
import {
  REPORT_SERVER_NAME,
  REPORT_TOOL_DESCRIPTION,
  REPORT_TOOL_INPUT_SCHEMA,
  REPORT_TOOL_NAME,
  type ReportToolResult
} from './report.js'
import type { WorkerTool } from './worker-tools.js'

/** What one worker session's MCP endpoint serves; null once the session has no worker. */
export type WorkerToolset = {
  report: { call(input: unknown): ReportToolResult }
  tools: WorkerTool[]
} | null

/**
 * Serves the `report` tool and the other worker tools to agents that only
 * take MCP servers by URL (Cursor and Antigravity over ACP). Each worker
 * session gets its own endpoint, so a call always reports for the session it
 * was given to.
 */
export class WorkerReportServer {
  private readonly server: LoopbackMcpServer

  constructor(toolset: (sessionId: string) => WorkerToolset) {
    this.server = new LoopbackMcpServer(
      REPORT_SERVER_NAME,
      (sessionId) => {
        const set = toolset(sessionId)
        if (!set) return null
        return [
          {
            name: REPORT_TOOL_NAME,
            description: REPORT_TOOL_DESCRIPTION,
            inputSchema: REPORT_TOOL_INPUT_SCHEMA,
            call: async (input) => set.report.call(input)
          },
          ...set.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
            call: async (input: unknown) => tool.call(input)
          }))
        ]
      },
      'Owlto takes tool calls only from a running worker.'
    )
  }

  /** The MCP URL for one worker session; the same session keeps the same URL. */
  endpoint(sessionId: string): Promise<string> {
    return this.server.endpoint(sessionId)
  }

  close(): void {
    this.server.close()
  }
}
