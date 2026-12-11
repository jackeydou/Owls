import {
  type AgentConfigs,
  type AgentOrder,
  type AgentPick,
  type AgentProvider,
  type Permission,
  pickedAgents,
  usableAgents
} from '../../shared/agents.js'
import type { AgentModel, Effort } from '../../shared/app.js'
import { RouterToolError } from './tools.js'

/** What a worker runs on: the agent, its model and effort (null for the agent's own), and access. */
export type AgentChoice = {
  provider: AgentProvider
  model: string | null
  effort: Effort | null
  permission: Permission
}

export type AgentChoiceRequest = {
  provider?: AgentProvider
  model?: string
  permission?: Permission
  /** Model and effort a sender already chose, as another device's command carries them. */
  selection?: { model: string | null; effort: Effort | null }
}

export type AgentChoiceContext = {
  /** The agent order the task follows: its project's own, or the app's. */
  order: AgentOrder
  /** The model and effort the task's project sets for an agent; nulls keep the agent's. */
  pick(provider: AgentProvider): AgentPick
  agents: AgentConfigs
  ready(provider: AgentProvider): boolean
  /** The models the agent offers now; empty while unknown. */
  models(provider: AgentProvider): AgentModel[]
}

/**
 * Picks the agent and model for a new worker. The agent is the one asked for, or the first
 * ready agent of the order; the model is the one asked for, or the project's, or the
 * agent's own setting, and the effort likewise. A permission asked for may only lower the
 * agent's own: the agent's setting is the most a worker on it gets.
 */
export function chooseAgent(request: AgentChoiceRequest, context: AgentChoiceContext): AgentChoice {
  const allowed = usableAgents(context.order)
  if (request.provider && !allowed.includes(request.provider))
    throw new RouterToolError(
      'provider_unavailable',
      `This project does not use ${request.provider}. Use one of: ${allowed.join(', ')}.`
    )
  const provider = request.provider ?? allowed.find((p) => context.ready(p))
  if (!provider)
    throw new RouterToolError(
      'provider_unavailable',
      `No coding agent for this project is connected (${allowed.join(', ')}).`
    )
  if (!context.ready(provider))
    throw new RouterToolError('provider_unavailable', `${provider} is not connected.`)
  const config = context.agents[provider]
  if (
    request.permission &&
    PERMISSION_RANK[request.permission] > PERMISSION_RANK[config.permission]
  )
    throw new RouterToolError(
      'permission_not_allowed',
      `${provider} workers may have at most ${config.permission}.`
    )
  const permission = request.permission ?? config.permission
  if (request.selection) return { provider, permission, ...request.selection }
  const offered = context.models(provider)
  const offers = (id: string) => !offered.length || offered.some((m) => m.id === id)
  const pick = context.pick(provider)
  if (request.model && !offers(request.model))
    throw new RouterToolError('invalid_request', `${provider} cannot use model ${request.model}.`)
  if (request.model && pick.models.length && !pick.models.includes(request.model))
    throw new RouterToolError(
      'invalid_request',
      `This project uses ${provider} with ${pick.models.join(', ')}. Pick one of those, or omit model.`
    )
  // The project's first model the agent still offers, else the agent's own setting.
  const preferred = pick.models.find(offers) ?? config.model
  const model = request.model ?? preferred
  const wanted = pick.effort ?? config.effort
  // The model the effort was set with; it carries over to another model that supports it.
  const setWith = pick.effort ? (pick.models[0] ?? config.model) : config.model
  const efforts = offered.find((m) => m.id === model)?.efforts
  const effort = wanted && (model === setWith || efforts?.includes(wanted)) ? wanted : null
  return { provider, permission, model, effort }
}

const PERMISSION_RANK: Record<Permission, number> = {
  'read-only': 0,
  'workspace-write': 1,
  'full-access': 2
}

/**
 * The agents the user picked with `@` in a batch's messages to the Router; the latest
 * message that picks any wins. Empty when none picked one.
 */
export function batchAgents(
  events: ReadonlyArray<{
    seq: number
    kind: string
    workerId?: string
    agents?: AgentProvider[]
    agent?: AgentProvider
  }>
): AgentProvider[] {
  let picked: { seq: number; agents: AgentProvider[] } | null = null
  for (const event of events) {
    if (event.kind !== 'user_message' || event.workerId) continue
    const agents = pickedAgents(event)
    if (agents.length && (!picked || event.seq > picked.seq)) picked = { seq: event.seq, agents }
  }
  return picked?.agents ?? []
}

/**
 * Holds a dispatch to the agents the user picked: it fills in the first one for a missing
 * provider and refuses any other, so no worker for that message runs on an agent the user
 * did not choose.
 */
export function withPickedAgents<T extends { provider?: AgentProvider }>(
  input: T,
  picked: readonly AgentProvider[]
): T {
  if (!picked.length) return input
  if (input.provider && !picked.includes(input.provider))
    throw new RouterToolError(
      'invalid_request',
      `The user picked ${picked.join(', ')} for this task. Dispatch it with provider ${picked
        .map((p) => `"${p}"`)
        .join(' or ')}.`
    )
  return { ...input, provider: input.provider ?? picked[0] }
}
