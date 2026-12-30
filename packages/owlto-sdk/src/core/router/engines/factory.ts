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

type CliEngineSpec = {
  provider: AgentProvider
  cwd: string
  model: string | null
  instructions: string
  customInstructions: string | null
  promptVersion: number
  version: string
  tools: RouterTool[]
  state: () => string
  acpEndpointId: string
  releaseAcpOnFinish?: boolean
  ephemeral?: boolean
  replaceBase?: boolean
}

function buildCliEngine(deps: EngineDeps, spec: CliEngineSpec): RouterEngine | Failure {
  if (spec.provider === 'claude-code') {
    const connection = deps.claude.connection()
    if (connection.status !== 'ready' || !connection.executablePath)
      return { code: 'claude_not_connected', message: '' }
    return new ClaudeEngine({
      sdk: deps.claude.sdk,
      executable: connection.executablePath,
      cwd: spec.cwd,
      model: spec.model,
      instructions: spec.instructions,
      tools: spec.tools,
      version: spec.version,
      ...(spec.ephemeral ? { ephemeral: true } : {})
    })
  }
  if (isAcpRouterEngine(spec.provider)) {
    const acp = deps.acp
    const notConnected =
      spec.provider === 'cursor' ? 'cursor_not_connected' : 'antigravity_not_connected'
    if (!acp) return { code: notConnected, message: '' }
    const { agent, connection: current } = acp.agents[spec.provider]
    const connection = current()
    if (
      connection.status !== 'ready' ||
      !connection.executablePath ||
      connection.account.kind === 'signed-out'
    )
      return { code: notConnected, message: '' }
    const engine = new AcpRouterEngine({
      agent,
      executable: connection.executablePath,
      cwd: spec.cwd,
      model: spec.model,
      instructions: spec.instructions,
      promptVersion: spec.promptVersion,
      customInstructions: spec.customInstructions,
      toolsEndpoint: acp.tools.serve(spec.acpEndpointId, spec.tools),
      toolNames: spec.tools.map((tool) => tool.name),
      state: spec.state
    })
    if (!spec.releaseAcpOnFinish) return engine
    return {
      run: (input, sink) =>
        engine.run(input, sink).finally(() => acp.tools.release(spec.acpEndpointId)),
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
    cwd: spec.cwd,
    model: spec.model,
    instructions: spec.instructions,
    promptVersion: spec.promptVersion,
    customInstructions: spec.customInstructions,
    tools: spec.tools,
    state: spec.state,
    ...(spec.ephemeral ? { ephemeral: true, replaceBase: spec.replaceBase ?? false } : {})
  })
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
    if (engine !== 'owlto')
      return buildCliEngine(deps, {
        provider: engine,
        cwd: request.router.cwd,
        model,
        instructions: instructions.text,
        customInstructions: instructions.custom,
        promptVersion: ROUTER_PROMPT_VERSION,
        version,
        tools: request.tools,
        state: request.restart,
        acpEndpointId: request.router.id
      })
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
  const tagVersion = `${appPackage.version}+${prompt.tag}.${prompt.promptVersion}`
  return (request) =>
    buildCliEngine(deps, {
      provider: request.provider,
      cwd: deps.cwd(),
      model: request.model,
      instructions: prompt.instructions,
      customInstructions: null,
      promptVersion: prompt.promptVersion,
      version: tagVersion,
      tools: request.tools,
      state: () => '',
      // Each engine gets its own endpoint, dropped when its one run ends.
      acpEndpointId: `${prompt.tag}:${randomUUID()}`,
      releaseAcpOnFinish: true,
      ephemeral: true,
      replaceBase: prompt.replaceBase
    })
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
