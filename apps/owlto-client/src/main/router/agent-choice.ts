import {
  type AgentConfigs,
  type AgentProvider,
  type AgentTiers,
  type Permission,
  pickedAgents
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
  /** The 1-based row of the model tiers the Router chose. */
  tier?: number
  permission?: Permission
  /** The agents the user picked with `@`; the worker must run on one of them. */
  picked?: readonly AgentProvider[]
  /** Model and effort a sender already chose, as another device's command carries them. */
  selection?: { model: string | null; effort: Effort | null }
}

export type AgentChoiceContext = {
  /** The model tiers the task follows: its project's own, or the app's, never empty. */
  tiers: AgentTiers
  agents: AgentConfigs
  ready(provider: AgentProvider): boolean
  /** The models the agent offers now; empty while unknown. */
  models(provider: AgentProvider): AgentModel[]
}

/**
 * Picks the agent, model, and effort for a new worker from the model tiers: the row the
 * Router asked for, else the first connected row (of the asked or `@`-picked agents). A
 * permission asked for may only lower the agent's own: the agent's setting is the most a
 * worker on it gets.
 */
export function chooseAgent(request: AgentChoiceRequest, context: AgentChoiceContext): AgentChoice {
  const rows = context.tiers.map((tier, i) => ({ ...tier, number: i + 1 }))
  const picked = request.picked ?? []
  if (request.provider && picked.length && !picked.includes(request.provider))
    throw new RouterToolError(
      'invalid_request',
      `The user picked ${picked.join(', ')} for this task. Dispatch it with provider ${picked
        .map((p) => `"${p}"`)
        .join(' or ')}.`
    )
  const wanted = request.provider ? [request.provider] : picked
  const candidates = wanted.length ? rows.filter((r) => wanted.includes(r.provider)) : rows
  const numbers = (list: typeof rows) => list.map((r) => `${r.number} (${r.provider})`).join(', ')
  if (!candidates.length)
    throw new RouterToolError(
      'provider_unavailable',
      `This project's model tiers do not use ${wanted.join(' or ')}. Use one of tiers ${numbers(rows)}.`
    )
  const row =
    request.tier === undefined
      ? candidates.find((r) => context.ready(r.provider))
      : candidates.find((r) => r.number === request.tier)
  if (!row)
    throw request.tier === undefined
      ? new RouterToolError(
          'provider_unavailable',
          `No coding agent in this project's model tiers is connected (${[
            ...new Set(candidates.map((r) => r.provider))
          ].join(', ')}).`
        )
      : new RouterToolError(
          'invalid_request',
          `Tier ${request.tier} is not one you can use here. Use one of tiers ${numbers(candidates)}.`
        )
  const provider = row.provider
  if (!context.ready(provider))
    throw new RouterToolError(
      'provider_unavailable',
      `${provider} (tier ${row.number}) is not connected. Pick another tier.`
    )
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
  // A row's model the agent no longer offers falls back to the agent's own default.
  const model =
    row.model && offered.length && !offered.some((m) => m.id === row.model) ? null : row.model
  const efforts = (model ? offered.find((m) => m.id === model) : offered.find((m) => m.isDefault))
    ?.efforts
  const effort = row.effort && (!efforts || efforts.includes(row.effort)) ? row.effort : null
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
