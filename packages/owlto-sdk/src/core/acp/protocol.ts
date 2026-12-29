import { z } from 'zod'
import appPackage from '../../../package.json'
import type { Permission } from '../../shared/agents.js'
import type { AcpAgent } from './agent.js'
import type { AcpConnection } from './connection.js'
import { permissionOptionSchema } from './normalize.js'

/** The ACP version Owlto speaks. */
export const PROTOCOL_VERSION = 1

const noCapabilities = {
  loadSession: false,
  mcpCapabilities: { http: false },
  sessionCapabilities: {},
  promptCapabilities: { image: false }
}
/** Keeps an inline image's base64 copy to a size agents accept. */
export const ACP_IMAGE_MAX_BYTES = 3_750_000
export const initializeSchema = z.object({
  protocolVersion: z.number().optional(),
  agentCapabilities: z
    .object({
      loadSession: z.boolean().catch(false).default(false),
      mcpCapabilities: z
        .object({ http: z.boolean().catch(false).default(false) })
        .loose()
        .catch({ http: false })
        .default({ http: false }),
      sessionCapabilities: z
        .object({ systemPrompt: z.unknown().optional() })
        .loose()
        .catch({})
        .default({}),
      /** Whether a prompt may carry image blocks; text and resource links always work. */
      promptCapabilities: z
        .object({ image: z.boolean().catch(false).default(false) })
        .loose()
        .catch({ image: false })
        .default({ image: false })
    })
    .loose()
    .catch(noCapabilities)
    .default(noCapabilities),
  authMethods: z
    .array(z.object({ id: z.string() }).loose())
    .catch([])
    .default([])
})
const modesSchema = z
  .object({
    currentModeId: z.string(),
    availableModes: z.array(z.object({ id: z.string() }).loose()).catch([])
  })
  .nullish()
  .catch(null)
/** ACP's draft model picker, sent by agents that let a client choose the session's model. */
const sessionModelsSchema = z
  .object({
    currentModelId: z.string(),
    availableModels: z.array(z.object({ modelId: z.string() }).loose()).catch([])
  })
  .nullish()
  .catch(null)
const configOptionValueSchema = z.object({ value: z.string() }).loose()
/** ACP session config options; only select options are read. */
const configOptionsSchema = z
  .array(
    z
      .object({
        id: z.string(),
        category: z.string().nullish(),
        currentValue: z.unknown().optional(),
        options: z
          .array(
            z.union([
              configOptionValueSchema,
              z.object({ options: z.array(configOptionValueSchema).catch([]) }).loose()
            ])
          )
          .catch([])
          .default([])
      })
      .loose()
  )
  .nullish()
  .catch(null)
export type SessionConfigOption = NonNullable<z.infer<typeof configOptionsSchema>>[number]
export const sessionResultSchema = z.object({
  sessionId: z.string().min(1).optional(),
  modes: modesSchema,
  models: sessionModelsSchema,
  configOptions: configOptionsSchema
})
export type SessionResult = z.infer<typeof sessionResultSchema>

/** The values a select config option offers, flattened out of any groups. */
function optionValues(option: SessionConfigOption): string[] {
  return option.options.flatMap((entry) =>
    'value' in entry && typeof entry.value === 'string'
      ? [entry.value]
      : 'options' in entry && Array.isArray(entry.options)
        ? entry.options.map((o) => o.value)
        : []
  )
}
/** The config option a session offers for `category`, such as `model` or `thought_level`. */
export function configOption(
  options: SessionConfigOption[] | null | undefined,
  category: string
): SessionConfigOption | null {
  return options?.find((o) => o.category === category || o.id === category) ?? null
}
/** True when `value` is one of the option's choices and not already chosen. */
export function shouldSet(option: SessionConfigOption | null, value: string | null): boolean {
  if (!option || !value || option.currentValue === value) return false
  return optionValues(option).includes(value)
}
const count = z.number().nonnegative().catch(0)
export const promptResultSchema = z.object({
  stopReason: z.string(),
  // ACP's draft usage field; sent only by agents that support it.
  usage: z
    .object({
      inputTokens: count,
      outputTokens: count,
      thoughtTokens: count.nullish(),
      cachedReadTokens: count.nullish(),
      cachedWriteTokens: count.nullish()
    })
    .nullish()
    .catch(null)
})
export const notificationSchema = z.object({
  sessionId: z.string(),
  update: z.object({ sessionUpdate: z.string() }).loose()
})
export const permissionSchema = z.object({
  sessionId: z.string(),
  toolCall: z.unknown(),
  options: z.array(permissionOptionSchema)
})

export type AcpInit = z.infer<typeof initializeSchema>

/**
 * Opens the ACP connection: `initialize`, then `authenticate` when the agent
 * offers the method the agent definition names. Owlto offers the agent no file
 * system or terminal, so it runs its own tools.
 */
export async function initializeAgent(
  connection: AcpConnection,
  agent: Pick<AcpAgent, 'authMethod'>
): Promise<AcpInit> {
  const init = initializeSchema.parse(
    await connection.request(
      'initialize',
      {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false
        },
        clientInfo: { name: 'owlto', title: 'Owlto', version: appPackage.version }
      },
      30_000
    )
  )
  const authMethod = agent.authMethod
  if (authMethod && init.authMethods.some((m) => m.id === authMethod))
    await connection.request('authenticate', { methodId: authMethod }, 60_000)
  return init
}

const setConfigResultSchema = z
  .object({ configOptions: configOptionsSchema })
  .loose()
  .catch({ configOptions: null })

/**
 * Applies a session's permission mode, and its model and thinking level when
 * the agent lets a client choose them in the session (ACP config options, or
 * the draft model picker) rather than on its command line.
 */
export async function configureSession(
  connection: AcpConnection,
  sessionId: string | null,
  agent: Pick<AcpAgent, 'mode' | 'thoughtLevel'>,
  opened: SessionResult,
  wanted: { permission: Permission; model: string | null; effort: string | null }
): Promise<void> {
  const mode = agent.mode(wanted.permission)
  const { modes, models } = opened
  let configOptions = opened.configOptions
  if (
    mode &&
    modes &&
    modes.currentModeId !== mode &&
    modes.availableModes.some((m) => m.id === mode)
  )
    await connection.request('session/set_mode', { sessionId, modeId: mode }, 30_000)
  const modelOption = configOption(configOptions, 'model')
  let switchedBySetModel = false
  if (wanted.model && modelOption && optionValues(modelOption).includes(wanted.model)) {
    if (modelOption.currentValue !== wanted.model) {
      const reply = setConfigResultSchema.parse(
        await connection.request(
          'session/set_config_option',
          { sessionId, configId: modelOption.id, value: wanted.model },
          30_000
        )
      )
      if (reply.configOptions) configOptions = reply.configOptions
    }
  } else if (wanted.model && models?.availableModels.some((m) => m.modelId === wanted.model)) {
    if (models.currentModelId !== wanted.model) {
      await connection.request('session/set_model', { sessionId, modelId: wanted.model }, 30_000)
      switchedBySetModel = true
    }
  }
  const level = wanted.effort ? (agent.thoughtLevel?.(wanted.effort) ?? null) : null
  const levelOption = configOption(configOptions, 'thought_level')
  if (!switchedBySetModel && shouldSet(levelOption, level))
    await connection.request(
      'session/set_config_option',
      { sessionId, configId: levelOption?.id, value: level },
      30_000
    )
}
