import { createHash, randomUUID } from 'node:crypto'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import appPackage from '../../../../package.json'
import type { AgentProvider } from '../../../shared/agents.js'
import type {
  AcpAgentConnection,
  ClaudeConnection,
  CodexConnection,
  Failure,
  Router
} from '../../../shared/app.js'
import {
  type AcpRouterEngineId,
  isAcpRouterEngine,
  type RouterSettings
} from '../../../shared/router.js'
import { ROUTER_INSTRUCTIONS } from '../../../shared/router-instructions.js'
import type { AcpAgent } from '../../acp/agent.js'
import type { DreamingEngineFactory } from '../../memory/dreaming.js'
import { DREAMING_INSTRUCTIONS, DREAMING_PROMPT_VERSION } from '../../memory/prompt.js'
import type { RouterCredentials } from '../credentials.js'
import type { RouterEngine } from '../engine.js'
import { ROUTER_PROMPT_VERSION } from '../prompt.js'
import type { RouterToolServer } from '../tool-server.js'
import type { RouterTool } from '../tools.js'
import { AcpRouterEngine } from './acp.js'
import { ClaudeEngine, type ClaudeRouterSdk } from './claude.js'
import { CodexEngine, type CodexRouterServer } from './codex.js'
import { OwltoEngine } from './owlto.js'
import { resolveRouterModel } from './owlto-models.js'

export type EngineRequest = {
  router: Router
  settings: RouterSettings
  tools: RouterTool[]
  history: unknown[]
  /** Current worker summary, for a context that was trimmed or started over. */
  state: () => string
  /** Everything the batches told a session so far, for one that was lost and starts over. */
  restart: () => string
  persist: (batchId: string, messages: AgentMessage[]) => void
}
export type EngineFactory = (request: EngineRequest) => RouterEngine | Failure
/** What the CLI-backed engines need from the app. */
export type EngineDeps = {
  credentials: RouterCredentials
  claude: {
    sdk: ClaudeRouterSdk
    connection: () => ClaudeConnection
  }
  codex: {
    /** The Router's own app-server, shared by all Routers. */
    server: CodexRouterServer
    connection: () => CodexConnection
  }
  /** Cursor and Antigravity, which take the Router tools from a loopback MCP server. */
  acp?: {
    agents: Record<AcpRouterEngineId, { agent: AcpAgent; connection: () => AcpAgentConnection }>
    tools: RouterToolServer
  }
}
/** Sent to keyless OpenAI-compatible endpoints; not a secret. */
const LOCAL_KEY = 'owlto-local'
const version = `${appPackage.version}+router.${ROUTER_PROMPT_VERSION}`

/**
 * The instructions a Router runs with: the user's own text from Settings, or the
 * defaults. `custom` identifies the user's text, so an engine that fixes its
 * instructions at session start can tell when they changed; it is null for the defaults.
 */
export function routerInstructions(settings: RouterSettings): {
  text: string
  custom: string | null
} {
  // Blank text never saves; a missing field means settings that skipped the schema.
  if (!settings.instructions) return { text: ROUTER_INSTRUCTIONS, custom: null }
  const custom = createHash('sha256').update(settings.instructions).digest('hex').slice(0, 16)
  return { text: settings.instructions, custom }
}

/**
 * Builds the configured Router engine, or the failure that explains why it cannot
 * run. Owlto engine requests are never sent without a key Owlto stored, so pi-ai's
 * environment variable fallback is never reached.
 */
export function defaultEngineFactory(deps: EngineDeps): EngineFactory {
  return (request) => {
    const { settings } = request
    // Each thread runs on the agent and model it was created with.
    const { engine, model } = request.router
    const instructions = routerInstructions(settings)
    if (engine === 'claude-code') {
      const connection = deps.claude.connection()
      if (connection.status !== 'ready' || !connection.executablePath)
        return { code: 'claude_not_connected', message: '' } satisfies Failure
      return new ClaudeEngine({
        sdk: deps.claude.sdk,
        executable: connection.executablePath,
        cwd: request.router.cwd,
        model,
        instructions: instructions.text,
        tools: request.tools,
        version
      })
    }
    if (engine === 'codex') {
      const connection = deps.codex.connection()
      if (
        connection.status !== 'ready' ||
        !connection.executablePath ||
        connection.account.kind === 'signed-out'
      )
        return { code: 'not_connected', message: '' }
      return new CodexEngine({
        server: deps.codex.server,
        executable: connection.executablePath,
        cwd: request.router.cwd,
        model,
        instructions: instructions.text,
        promptVersion: ROUTER_PROMPT_VERSION,
        customInstructions: instructions.custom,
        tools: request.tools,
        state: request.restart
      })
    }
    if (isAcpRouterEngine(engine)) {
      const acp = deps.acp
      const notConnected =
        engine === 'cursor' ? 'cursor_not_connected' : 'antigravity_not_connected'
      if (!acp) return { code: notConnected, message: '' }
      const { agent, connection: current } = acp.agents[engine]
      const connection = current()
      if (
        connection.status !== 'ready' ||
        !connection.executablePath ||
        connection.account.kind === 'signed-out'
      )
        return { code: notConnected, message: '' }
      return new AcpRouterEngine({
        agent,
        executable: connection.executablePath,
        cwd: request.router.cwd,
        model,
        instructions: instructions.text,
        promptVersion: ROUTER_PROMPT_VERSION,
        customInstructions: instructions.custom,
        toolsEndpoint: acp.tools.serve(request.router.id, request.tools),
        toolNames: request.tools.map((tool) => tool.name),
        state: request.restart
      })
    }
    const owlto = settings.owlto
    if (!owlto) return { code: 'router_model_unconfigured', message: '' }
    const keyed = deps.credentials.has(owlto.provider)
    if (!keyed && owlto.provider !== 'custom')
      return { code: 'router_model_unconfigured', message: '' }
    const resolved = resolveRouterModel(owlto)
    if (!resolved) return { code: 'model_unavailable', message: '' }
    return new OwltoEngine({
      routerId: request.router.id,
      model: resolved.model,
      thinking: owlto.thinking,
      streamFn: resolved.models.streamSimple.bind(resolved.models),
      // The key is decrypted for each request. OpenAI-compatible clients require a key even
      // when a local server ignores it.
      getApiKey: async (provider) => {
        if (provider !== owlto.provider) return undefined
        const key = keyed ? await deps.credentials.key(owlto.provider) : null
        return key ?? (owlto.provider === 'custom' ? LOCAL_KEY : undefined)
      },
      instructions: instructions.text,
      tools: request.tools,
      history: request.history,
      state: request.state,
      persist: request.persist,
      version
    })
  }
}

/** A one-off engine's request: which of the user's agents, which model, and its only tools. */
export type EphemeralEngineRequest = {
  provider: AgentProvider
  model: string | null
  tools: RouterTool[]
}
export type EphemeralEngineFactory = (request: EphemeralEngineRequest) => RouterEngine | Failure

/**
 * Builds engines on one of the user's agents with fixed instructions and only the given
 * tools. Claude Code and Codex sessions are not kept, so they never show up in the user's own
 * history; ACP has no such option, so Cursor and Antigravity keep theirs, in `cwd`. A
 * provider that is not connected fails instead of falling back to another one.
 */
export function ephemeralEngineFactory(
  deps: EngineDeps & { cwd: () => string },
  prompt: {
    instructions: string
    promptVersion: number
    tag: string
    /** The instructions replace the agent's own system prompt where it allows (Codex). */
    replaceBase?: boolean
  }
): EphemeralEngineFactory {
  const version = `${appPackage.version}+${prompt.tag}.${prompt.promptVersion}`
  return (request) => {
    if (request.provider === 'claude-code') {
      const connection = deps.claude.connection()
      if (connection.status !== 'ready' || !connection.executablePath)
        return { code: 'claude_not_connected', message: '' } satisfies Failure
      return new ClaudeEngine({
        sdk: deps.claude.sdk,
        executable: connection.executablePath,
        cwd: deps.cwd(),
        model: request.model,
        instructions: prompt.instructions,
        tools: request.tools,
        version,
        ephemeral: true
      })
    }
    if (isAcpRouterEngine(request.provider)) {
      const acp = deps.acp
      const notConnected =
        request.provider === 'cursor' ? 'cursor_not_connected' : 'antigravity_not_connected'
      if (!acp) return { code: notConnected, message: '' }
      const { agent, connection: current } = acp.agents[request.provider]
      const connection = current()
      if (
        connection.status !== 'ready' ||
        !connection.executablePath ||
        connection.account.kind === 'signed-out'
      )
        return { code: notConnected, message: '' }
      // Each engine gets its own endpoint, dropped when its one run ends.
      const id = `${prompt.tag}:${randomUUID()}`
      const engine = new AcpRouterEngine({
        agent,
        executable: connection.executablePath,
        cwd: deps.cwd(),
        model: request.model,
        instructions: prompt.instructions,
        promptVersion: prompt.promptVersion,
        customInstructions: null,
        toolsEndpoint: acp.tools.serve(id, request.tools),
        toolNames: request.tools.map((tool) => tool.name),
        state: () => ''
      })
      return {
        run: (input, sink) => engine.run(input, sink).finally(() => acp.tools.release(id)),
        steer: () => engine.steer(),
        abort: () => engine.abort()
      }
    }
    const connection = deps.codex.connection()
    if (
      connection.status !== 'ready' ||
      !connection.executablePath ||
      connection.account.kind === 'signed-out'
    )
      return { code: 'not_connected', message: '' }
    return new CodexEngine({
      server: deps.codex.server,
      executable: connection.executablePath,
      cwd: deps.cwd(),
      model: request.model,
      instructions: prompt.instructions,
      promptVersion: prompt.promptVersion,
      tools: request.tools,
      state: () => '',
      ephemeral: true,
      replaceBase: prompt.replaceBase ?? false
    })
  }
}

/** The engine a Dreaming run uses: the Dreaming instructions and memory tools only. */
export function dreamingEngineFactory(
  deps: EngineDeps & { cwd: () => string }
): DreamingEngineFactory {
  return ephemeralEngineFactory(deps, {
    instructions: DREAMING_INSTRUCTIONS,
    promptVersion: DREAMING_PROMPT_VERSION,
    tag: 'dreaming'
  })
}
