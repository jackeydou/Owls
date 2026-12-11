import { z } from 'zod'

export const permissionSchema = z.enum(['read-only', 'workspace-write', 'full-access'])
export const providerSchema = z.enum(['codex', 'claude-code', 'cursor', 'antigravity'])
export const effortSchema = z.string().min(1).max(64)
export type AgentProvider = z.infer<typeof providerSchema>
export type Permission = z.infer<typeof permissionSchema>

/**
 * How new workers run on one coding agent. Its permission is the most a worker on it gets;
 * the model and effort come from the model tiers.
 */
export const agentConfigSchema = z.object({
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
    antigravity: browserAgentConfigSchema.default({ permission: 'full-access', browser: true })
  })
  // Settings saved before Cursor dropped workspace access move to its agent mode.
  .transform((configs) =>
    configs.cursor.permission === 'workspace-write'
      ? { ...configs, cursor: { ...configs.cursor, permission: 'full-access' as const } }
      : configs
  )
export type AgentConfigs = z.infer<typeof agentConfigsSchema>
export const defaultAgentConfig: AgentConfig = { permission: 'workspace-write' }
export const defaultAgentConfigs: AgentConfigs = {
  codex: { ...defaultAgentConfig, browser: true },
  'claude-code': { ...defaultAgentConfig, browser: true, chrome: false },
  cursor: { ...defaultAgentConfig, permission: 'full-access', browser: true },
  antigravity: { ...defaultAgentConfig, permission: 'full-access', browser: true }
}

/** Most rows a model tier list holds. */
export const TIER_LIMIT = 16
/**
 * One row of the model tiers: an agent with a model and effort. A null model or effort uses
 * the agent's own default.
 */
export const agentTierSchema = z.object({
  provider: providerSchema,
  model: z.string().min(1).max(200).nullable(),
  effort: effortSchema.nullable()
})
export type AgentTier = z.infer<typeof agentTierSchema>
/**
 * The model tiers, from the hardest tasks to the easiest. The Router picks a row by how hard
 * the task is: harder tasks take rows nearer the top. An agent may appear in several rows.
 */
export const agentTiersSchema = z.array(agentTierSchema).max(TIER_LIMIT)
export type AgentTiers = z.infer<typeof agentTiersSchema>

/**
 * Which coding agents one project's tasks use. Off (`custom` false) it follows the app's
 * model tiers; on, its own.
 */
export const projectAgentsSchema = z.object({
  custom: z.boolean(),
  tiers: agentTiersSchema
})
export type ProjectAgents = z.infer<typeof projectAgentsSchema>
export const defaultProjectAgents: ProjectAgents = { custom: false, tiers: [] }

/** One row per agent on its own defaults: the tiers before the user sets any. */
export function defaultTiers(): AgentTiers {
  return providerSchema.options.map((provider) => ({ provider, model: null, effort: null }))
}
/** The tiers tasks use: the saved ones, or one row per agent when none are saved. */
export function effectiveTiers(tiers: AgentTiers): AgentTiers {
  return tiers.length ? tiers : defaultTiers()
}
/** The tiers a project's tasks follow: its own when it sets them, else the app's. */
export function projectTiers(project: ProjectAgents | null, defaults: AgentTiers): AgentTiers {
  return effectiveTiers(project?.custom ? project.tiers : defaults)
}
/** The agents the tiers use, in the order they first appear. */
export function tierAgents(tiers: AgentTiers): AgentProvider[] {
  return [...new Set(effectiveTiers(tiers).map((t) => t.provider))]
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
