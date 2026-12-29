import type { Failure, SessionItem } from '../../../shared/app.js'
import type { AcpRouterEngineId, RouterNative } from '../../../shared/router.js'
import type { AcpAgent } from '../../acp/agent.js'
import { AcpConnection, AcpReplyError, METHOD_NOT_FOUND } from '../../acp/connection.js'
import { chooseOption, mergeToolCall, type ToolState } from '../../acp/normalize.js'
import { TurnView } from '../../acp/projection.js'
import {
  ACP_IMAGE_MAX_BYTES,
  type AcpInit,
  configureSession,
  initializeAgent,
  notificationSchema,
  permissionSchema,
  promptResultSchema,
  type SessionResult,
  sessionResultSchema
} from '../../acp/protocol.js'
import { splitAttachments, turnText } from '../../app/attachments.js'
import { OwltoError, toFailure } from '../../app/errors.js'
import { recordSchema, safeText, string } from '../../app/values.js'
import type { RouterBatchInput, RouterBatchOutcome, RouterEngine, RouterSink } from '../engine.js'
import { ROUTER_TOOL_SERVER } from '../tool-server.js'

export type AcpRouterEngineOptions = {
  agent: AcpAgent
  executable: string
  /** The Router's project, so goals the model writes name the folder workers run in. */
  cwd: string
  model: string | null
  instructions: string
  promptVersion: number
  /** Identifies the user's own instructions; null for the defaults. */
  customInstructions: string | null
  /** The URL of the loopback MCP endpoint that serves this Router's tools. */
  toolsEndpoint: () => Promise<string>
  /** The Router tool names, to tell the agent's calls to them apart from its own tools. */
  toolNames: string[]
  /**
   * What the batches told the lost session (workers, projects, channel, memory), for a session
   * that had to be started over.
   */
  state: () => string
}

type Run = {
  batchId: string
  connection: AcpConnection
  sessionId: string | null
  /** True while `session/load` replays history the thread already shows. */
  replaying: boolean
  stopping: boolean
  stopTimer: ReturnType<typeof setTimeout> | null
  view: TurnView
  /** The batch's items as the agent's updates left them, and what the sink last got. */
  items: { items: SessionItem[] }
  sent: Map<string, string>
  sink: RouterSink
}

/**
 * The session a batch continues, or null when it starts a new one: a session reads the
 * instructions when it starts, so one that started with others is not used again.
 */
export function acpSession(
  native: RouterNative | null,
  engine: AcpRouterEngineId,
  promptVersion: number,
  custom: string | null
): string | null {
  return native?.engine === engine &&
    native.promptVersion === promptVersion &&
    (native.custom ?? null) === custom
    ? native.sessionId
    : null
}

/**
 * Runs each Router batch as one prompt turn of an ACP agent (Cursor, Antigravity).
 * Each batch starts the agent's ACP server, loads the Router's session (or starts
 * one), sends the batch, and stops the process when the turn ends, as worker
 * turns do. The Router tools reach the agent as a loopback HTTP MCP server, so
 * an agent that cannot take one cannot run the Router. Isolation is weaker than
 * Claude Code's: ACP has no way to turn the agent's own tools off, so every
 * permission request other than a Router tool call is refused.
 */
export class AcpRouterEngine implements RouterEngine {
  private run_: Run | null = null

  constructor(private readonly options: AcpRouterEngineOptions) {}

  async run(input: RouterBatchInput, sink: RouterSink): Promise<RouterBatchOutcome> {
    if (this.run_) throw new Error('A Router batch is already running.')
    const { options } = this
    const { agent } = options
    const engine = agent.provider
    const custom = options.customInstructions
    const previous = acpSession(input.native, engine, options.promptVersion, custom)
    const native = (sessionId: string | null): RouterNative => ({
      engine,
      sessionId,
      promptVersion: options.promptVersion,
      ...(custom ? { custom } : {})
    })
    const connection = new AcpConnection(
      {
        notification: (method, params) => this.notification(run, method, params),
        request: (method, params) => this.request(run, method, params),
        closed: () => {}
      },
      { label: agent.label, disconnected: agent.codes.disconnected }
    )
    const run: Run = {
      batchId: input.batchId,
      connection,
      sessionId: null,
      replaying: false,
      stopping: false,
      stopTimer: null,
      view: new TurnView(input.batchId),
      items: { items: [] },
      sent: new Map(),
      sink
    }
    this.run_ = run
    let stopReason: string | null = null
    let error: Failure | null = null
    try {
      connection.start(options.executable, agent.args({ model: options.model }), options.cwd)
      const init = await initializeAgent(connection, agent)
      // The Router works only through its tools; ACP clients may hand an agent MCP
      // servers by URL only when it says it takes them.
      if (!init.agentCapabilities.mcpCapabilities.http) throw routerToolsUnsupported(agent.label)
      const url = await options.toolsEndpoint()
      const systemPrompt = Boolean(init.agentCapabilities.sessionCapabilities.systemPrompt)
      const base = {
        cwd: options.cwd,
        mcpServers: [{ type: 'http', name: ROUTER_TOOL_SERVER, url, headers: [] }],
        ...(systemPrompt
          ? {
              systemPrompt: {
                mode: 'append',
                content: [{ type: 'text', text: options.instructions }]
              }
            }
          : {})
      }
      const opened = await this.openSession(run, init, base, previous)
      await configureSession(connection, run.sessionId, agent, opened.result, {
        permission: 'workspace-write',
        model: options.model,
        // The Router keeps the agent's default thinking level.
        effort: null
      })
      if (run.stopping) return { status: 'interrupted', error: null, native: native(previous) }
      const { images, rest } = await splitAttachments(
        input.attachments,
        init.agentCapabilities.promptCapabilities.image ? ACP_IMAGE_MAX_BYTES : null
      )
      let text = turnText(input.text, rest)
      if (opened.fresh && previous)
        // The service rendered this batch for a session that knew the history.
        text = `Earlier Router history is not available. Current workers:\n${options.state()}\n\n${text}`
      if (opened.fresh && !systemPrompt) text = `${options.instructions}\n\n---\n\n${text}`
      const result = promptResultSchema.parse(
        await connection.request(
          'session/prompt',
          {
            sessionId: run.sessionId,
            prompt: [
              { type: 'text', text },
              ...images.map((image) => ({
                type: 'image',
                mimeType: image.mimeType,
                data: image.data
              }))
            ]
          },
          null
        )
      )
      stopReason = result.stopReason
      if (result.usage) {
        const cacheRead = result.usage.cachedReadTokens ?? 0
        const cacheWrite = result.usage.cachedWriteTokens ?? 0
        sink.usage({
          model: options.model,
          // ACP counts cached tokens inside the input total.
          input: Math.max(0, result.usage.inputTokens - cacheRead - cacheWrite),
          output: result.usage.outputTokens,
          cacheRead,
          cacheWrite,
          reasoning: result.usage.thoughtTokens ?? 0,
          costUsd: null
        })
      }
    } catch (caught) {
      if (!run.stopping) {
        const failure = toFailure(caught)
        const detail = connection.diagnostics()
        error = {
          code:
            failure.code === 'native_error' && !failure.message
              ? agent.codes.disconnected
              : failure.code,
          message: [failure.message, detail].filter(Boolean).join('\n').slice(-1000)
        }
      }
    } finally {
      if (run.stopTimer) clearTimeout(run.stopTimer)
      connection.close()
      this.run_ = null
    }
    const status: RouterBatchOutcome['status'] =
      run.stopping || stopReason === 'cancelled'
        ? 'interrupted'
        : stopReason === null || stopReason === 'refusal'
          ? 'failed'
          : 'completed'
    this.flush(run, status)
    if (status === 'failed' && !error)
      error =
        stopReason === 'refusal'
          ? { code: 'native_error', message: `${agent.label} refused this request.` }
          : { code: agent.codes.disconnected, message: '' }
    return {
      status,
      error: status === 'failed' ? error : null,
      // A new session counts only once it took the batch, or the next batch would leave out
      // what this session never read.
      native: native(tookPrompt(run, stopReason) ? run.sessionId : previous)
    }
  }

  /** ACP has no way to add a message to a running turn, so the service queues it. */
  async steer(): Promise<'steered' | 'not_running'> {
    return 'not_running'
  }

  abort(): void {
    const run = this.run_
    if (!run || run.stopping) return
    run.stopping = true
    if (!run.sessionId) {
      run.connection.close()
      return
    }
    run.connection.notify('session/cancel', { sessionId: run.sessionId })
    // Stop the process if the agent does not end the turn after the cancel notification.
    run.stopTimer = setTimeout(() => run.connection.close(), 5000)
  }

  /** Loads the Router's session, or starts one; `fresh` means it has not seen the history. */
  private async openSession(
    run: Run,
    init: AcpInit,
    base: Record<string, unknown>,
    previous: string | null
  ): Promise<{ result: SessionResult; fresh: boolean }> {
    const { connection } = run
    if (previous && init.agentCapabilities.loadSession) {
      run.replaying = true
      try {
        const result = sessionResultSchema.parse(
          await connection.request('session/load', { ...base, sessionId: previous }, 120_000)
        )
        run.sessionId = previous
        return { result, fresh: false }
      } catch {
        // A session the agent no longer has starts over, as a lost Claude Code session does.
        if (run.stopping) throw new Error('stopped')
      } finally {
        run.replaying = false
      }
    }
    const result = sessionResultSchema.parse(await connection.request('session/new', base, 60_000))
    if (!result.sessionId)
      throw new OwltoError('protocol_error', `${this.options.agent.label} did not start a session.`)
    run.sessionId = result.sessionId
    return { result, fresh: true }
  }

  private notification(run: Run, method: string, params: unknown): void {
    if (this.run_ !== run || run.replaying) return
    let changed = false
    if (method === 'session/update') {
      const parsed = notificationSchema.safeParse(params)
      if (parsed.success && parsed.data.sessionId === run.sessionId) {
        const title = sessionInfoTitle(parsed.data.update)
        if (title) run.sink.title?.(title)
        else changed = run.view.update(run.items, parsed.data.update)
      }
    } else if (this.options.agent.extensions)
      changed = this.options.agent.extensions.notification(run.view, run.items, method, params)
    if (changed) this.flush(run, null)
  }

  /**
   * Answers what the agent asks of its client. Router tool calls are approved;
   * everything else is refused, since the Router hands real work to workers.
   * An agent's own questions (such as Cursor's) are answered as cancelled: the
   * Router asks the user in its reply instead.
   */
  private request(run: Run, method: string, params: unknown): Promise<unknown> {
    const cancelled = { outcome: { outcome: 'cancelled' } }
    if (method === 'session/request_permission') {
      const input = permissionSchema.parse(params)
      if (this.run_ !== run || run.stopping) return Promise.resolve(cancelled)
      const callId = string(recordSchema.catch({}).parse(input.toolCall ?? {}).toolCallId)
      const state = mergeToolCall(run.view.tools.get(callId), input.toolCall)
      if (!state) return Promise.resolve(cancelled)
      run.view.tools.set(state.id, state)
      const decision = routerToolName(state, this.options.toolNames) ? 'allow' : 'reject'
      const optionId = chooseOption(input.options, decision)
      return Promise.resolve(optionId ? { outcome: { outcome: 'selected', optionId } } : cancelled)
    }
    const extension = this.options.agent.extensions?.request(
      method,
      params,
      run.batchId,
      () => Promise.resolve(cancelled),
      cancelled
    )
    if (extension) return extension
    return Promise.reject(new AcpReplyError(METHOD_NOT_FOUND, `${method} is not supported.`))
  }

  /**
   * Sends the sink every Router-visible item that changed. Thoughts and plans
   * stay out of the thread, as with the other engines; tool calls show the
   * Router tool's name. `settled` finishes items still running when the turn ends.
   */
  private flush(run: Run, settled: RouterBatchOutcome['status'] | null): void {
    for (const raw of run.items.items) {
      const item = routerItem(raw, run, this.options.toolNames)
      if (!item) continue
      const final =
        settled && item.status === 'running'
          ? { ...item, status: settled === 'completed' ? ('completed' as const) : settled }
          : item
      const key = JSON.stringify(final)
      if (run.sent.get(final.id) === key) continue
      run.sent.set(final.id, key)
      run.sink.item(final)
    }
  }
}

/**
 * Whether the session's history now holds the batch. The agent says so by ending the turn, or,
 * when the turn broke off, by having worked on it. ACP leaves a refused prompt out of the history.
 */
function tookPrompt(run: Run, stopReason: string | null): boolean {
  if (stopReason !== null) return stopReason !== 'refusal'
  return run.items.items.length > 0 || run.view.tools.size > 0
}

function routerItem(raw: SessionItem, run: Run, toolNames: string[]): SessionItem | null {
  // Item ids are the agent's own (tool call ids) or random; the batch id keeps them apart
  // from other batches' items in the thread.
  const id = `${run.batchId}:${raw.id}`
  if (raw.kind === 'assistant') return raw.text ? { ...raw, id } : null
  if (raw.kind !== 'tool' && raw.kind !== 'command' && raw.kind !== 'files') return null
  const state = run.view.tools.get(raw.id)
  const name = state ? routerToolName(state, toolNames) : null
  return {
    id,
    kind: 'tool',
    status: raw.status,
    text: name ?? raw.text,
    detail: safeText(
      name && state && Object.keys(state.input).length ? JSON.stringify(state.input) : raw.detail
    ).slice(0, 4000),
    turnId: run.batchId
  }
}

/**
 * The Router tool an ACP tool call is, or null for one of the agent's own tools.
 * Agents title MCP calls in their own way (`dispatch_task`, `owlto-dispatch_task`,
 * `MCP: owlto / dispatch_task`), so the title is searched for a whole tool name;
 * the longest match wins.
 */
export function routerToolName(state: Pick<ToolState, 'title'>, names: string[]): string | null {
  const title = state.title
  let found: string | null = null
  for (const name of names) {
    const pattern = new RegExp(`(^|[^A-Za-z0-9_])${name}($|[^A-Za-z0-9_])`)
    if (pattern.test(title) && (!found || name.length > found.length)) found = name
  }
  return found
}

function routerToolsUnsupported(label: string): OwltoError {
  return new OwltoError(
    'native_error',
    `${label} cannot take Owlto's Router tools: it does not accept MCP servers over HTTP. Update ${label}, or choose another Router engine.`
  )
}

/** The title in a `session_info_update`; null for any other update or one without a title. */
function sessionInfoTitle(
  update: { sessionUpdate: string } & Record<string, unknown>
): string | null {
  if (update.sessionUpdate !== 'session_info_update') return null
  return typeof update.title === 'string' && update.title.trim() ? update.title : null
}
