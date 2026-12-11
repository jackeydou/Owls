import { z } from 'zod'

export const permissionSchema = z.enum(['read-only', 'workspace-write', 'full-access'])
export const providerSchema = z.enum(['codex', 'claude-code', 'cursor', 'antigravity'])
export const effortSchema = z.string().min(1).max(64)
export type AgentProvider = z.infer<typeof providerSchema>
export type Permission = z.infer<typeof permissionSchema>

/** How new workers run on one coding agent. A null model or effort uses the agent's own default. */
export const agentConfigSchema = z.object({
  model: z.string().min(1).max(200).nullable(),
  effort: effortSchema.nullable(),
  permission: permissionSchema
})
export type AgentConfig = z.infer<typeof agentConfigSchema>
/** Whether a coding agent's workers get Owlto's browser tool (the Browser panel's tabs). */
export const browserAgentConfigSchema = agentConfigSchema.extend({
  browser: z.boolean().default(true)
})
export type BrowserAgentConfig = z.infer<typeof browserAgentConfigSchema>
/**
 * Claude Code also chooses whether its workers get Claude in Chrome (`--chrome`), which drives
 * the user's own Chrome. Off by default: Owlto's browser covers the same ground in the app.
 */
export const claudeAgentConfigSchema = browserAgentConfigSchema.extend({
  chrome: z.boolean().default(false)
})
export type ClaudeAgentConfig = z.infer<typeof claudeAgentConfigSchema>
/** Whether a worker on this agent gets Owlto's browser tool. */
export function workerBrowserEnabled(configs: AgentConfigs, provider: AgentProvider): boolean {
  return configs[provider].browser
}
/** Worker-only agents Owlto drives over the Agent Client Protocol. */
export const acpProviders = ['cursor', 'antigravity'] as const satisfies AgentProvider[]
export type AcpProvider = (typeof acpProviders)[number]
export function isAcpProvider(provider: AgentProvider): provider is AcpProvider {
  return (acpProviders as readonly AgentProvider[]).includes(provider)
}
/**
 * The permissions each agent offers in Settings. ACP agents (Cursor, Antigravity)
 * have no reviewer that works over ACP, so they keep only read only (Cursor's
 * `ask`, Antigravity's `plan` mode) and full access.
 */
export function agentPermissions(provider: AgentProvider): Permission[] {
  return isAcpProvider(provider) ? ['read-only', 'full-access'] : [...permissionSchema.options]
}
export const agentConfigsSchema = z
  .object({
    codex: browserAgentConfigSchema,
    'claude-code': claudeAgentConfigSchema,
    cursor: browserAgentConfigSchema,
    /** Added with the Antigravity agent, so older rows get its defaults. */
    antigravity: browserAgentConfigSchema.default({
      model: null,
      effort: null,
      permission: 'full-access',
      browser: true
    })
  })
  // Settings saved before Cursor dropped workspace access move to its agent mode.
  .transform((configs) =>
    configs.cursor.permission === 'workspace-write'
      ? { ...configs, cursor: { ...configs.cursor, permission: 'full-access' as const } }
      : configs
  )
export type AgentConfigs = z.infer<typeof agentConfigsSchema>
export const defaultAgentConfig: AgentConfig = {
  model: null,
  effort: null,
  permission: 'workspace-write'
}
export const defaultAgentConfigs: AgentConfigs = {
  codex: { ...defaultAgentConfig, browser: true },
  'claude-code': { ...defaultAgentConfig, browser: true, chrome: false },
  cursor: { ...defaultAgentConfig, permission: 'full-access', browser: true },
  antigravity: { ...defaultAgentConfig, permission: 'full-access', browser: true }
}

const agentOrderEntrySchema = z.object({ id: providerSchema, on: z.boolean() })
/**
 * The order coding agents take tasks in: the first ready agent that is on takes a task. Off
 * entries stay in the list so an agent the user set aside keeps its place.
 */
export const agentOrderSchema = z
  .array(agentOrderEntrySchema)
  .max(providerSchema.options.length)
  .refine((list) => new Set(list.map((a) => a.id)).size === list.length, 'Duplicate agent')
export type AgentOrder = z.infer<typeof agentOrderSchema>

/** One project's own model and effort for an agent; null keeps the agent's setting. */
/** Most models a project lists for one agent. */
export const PROJECT_MODEL_LIMIT = 8
/**
 * One agent's models and effort in a project. `models` is in the user's order of preference;
 * the Router picks among them by the task, and the first is the default. Empty and null keep
 * the agent's own settings.
 */
export const agentPickSchema = z.object({
  models: z
    .array(z.string().min(1).max(200))
    .max(PROJECT_MODEL_LIMIT)
    .refine((ids) => new Set(ids).size === ids.length, 'Each model once'),
  effort: effortSchema.nullable()
})
export type AgentPick = z.infer<typeof agentPickSchema>
const noPick: AgentPick = { models: [], effort: null }

/**
 * Which coding agents one project's tasks use. Off (`custom` false) it follows the app's
 * agent order and each agent's settings; on, its own order and its own model and effort.
 */
export const projectAgentsSchema = z.object({
  custom: z.boolean(),
  order: agentOrderSchema,
  picks: z.object({
    codex: agentPickSchema.default(noPick),
    'claude-code': agentPickSchema.default(noPick),
    cursor: agentPickSchema.default(noPick),
    antigravity: agentPickSchema.default(noPick)
  })
})
export type ProjectAgents = z.infer<typeof projectAgentsSchema>
export const defaultProjectAgents: ProjectAgents = {
  custom: false,
  order: [],
  picks: { codex: noPick, 'claude-code': noPick, cursor: noPick, antigravity: noPick }
}

/**
 * Every agent in order: the saved entries first, then agents the order does not name yet,
 * which are on, so an agent added to Owlto later takes tasks without the user listing it.
 */
export function fullOrder(order: AgentOrder): AgentOrder {
  const known = new Set(order.map((a) => a.id))
  return [
    ...order,
    ...providerSchema.options.filter((id) => !known.has(id)).map((id) => ({ id, on: true }))
  ]
}
/** The agents an order lets take tasks, first preferred first; every agent when none is on. */
export function usableAgents(order: AgentOrder): AgentProvider[] {
  const on = fullOrder(order)
    .filter((a) => a.on)
    .map((a) => a.id)
  return on.length ? on : [...providerSchema.options]
}
/** The order a project's tasks follow: its own when it sets one, else the app's. */
export function projectOrder(project: ProjectAgents | null, defaults: AgentOrder): AgentOrder {
  return project?.custom ? project.order : defaults
}
/** The model and effort a project sets for one agent; nulls keep the agent's settings. */
export function projectPick(project: ProjectAgents | null, provider: AgentProvider): AgentPick {
  return project?.custom ? project.picks[provider] : noPick
}
/**
 * Puts `visible` (some of the order's ids, in their new order) back into the full order:
 * each slot that held one of them takes the next one, and every other entry keeps its place.
 */
export function reorderVisible(order: AgentOrder, visible: readonly AgentProvider[]): AgentOrder {
  const full = fullOrder(order)
  const shown = new Set(visible)
  const next = [...visible]
  return full.map((entry) => {
    if (!shown.has(entry.id)) return entry
    const id = next.shift() ?? entry.id
    return { id, on: full.find((a) => a.id === id)?.on ?? true }
  })
}
/** Turns an agent on or off; one turned on goes after the agents already on. */
export function setAgentOn(order: AgentOrder, id: AgentProvider, on: boolean): AgentOrder {
  const rest = fullOrder(order).filter((a) => a.id !== id)
  if (!on) {
    const at = fullOrder(order).findIndex((a) => a.id === id)
    return [...rest.slice(0, at), { id, on: false }, ...rest.slice(at)]
  }
  const lastOn = rest.reduce((last, a, i) => (a.on ? i : last), -1)
  return [...rest.slice(0, lastOn + 1), { id, on: true }, ...rest.slice(lastOn + 1)]
}

/**
 * The agents a message picked with `@`. Messages from before several could be picked carry
 * one `agent` instead.
 */
export function pickedAgents(message: {
  agents?: AgentProvider[]
  agent?: AgentProvider
}): AgentProvider[] {
  return message.agents?.length ? message.agents : message.agent ? [message.agent] : []
}
