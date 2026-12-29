/**
 * The authoring API of an Owlto workflow script. It follows Cloudflare Workflows
 * (`cloudflare:workers`): a class that extends `WorkflowEntrypoint` and implements
 * `run(event, step)`, where every `step.do`, `step.sleep`, `step.sleepUntil` and
 * `step.waitForEvent` is durable. A script imports it as `owlto:workflows`;
 * `cloudflare:workers` is accepted too, so scripts written for Cloudflare run unchanged
 * as long as they use only this API.
 *
 * Durable means: Owlto stores each finished step in SQLite and, after a sleep, a wait, a
 * retry with a long delay, or an app restart, runs `run` again from the top. Finished steps
 * return their stored result without running again, so code outside steps must be
 * deterministic and side effects belong inside `step.do`.
 *
 * Inputs are zod schemas (Owlto-only): `static params` on the class for a run's params, and
 * `schema` on `waitForEvent` for an event's payload. Owlto stores them as JSON Schema, checks
 * what comes in against them, and builds the form a person fills in to start a run or send
 * the event.
 */

import { z } from 'zod'

export { z }

/** A zod schema for an input: params or an event payload. Keep it to JSON values. */
export type WorkflowInputSchema = z.ZodType

/** A value a step or run may return: it is stored as JSON. */
export type Serializable =
  | string
  | number
  | boolean
  | null
  | undefined
  | Serializable[]
  | { [key: string]: Serializable }

export type WorkflowDurationLabel = 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year'

/** Milliseconds, or text such as `'30 seconds'`, `'10 minutes'`, `'1 day'`. */
export type WorkflowSleepDuration = `${number} ${WorkflowDurationLabel}${'s' | ''}` | number
export type WorkflowDelayDuration = WorkflowSleepDuration
export type WorkflowTimeoutDuration = WorkflowSleepDuration
export type WorkflowBackoff = 'constant' | 'linear' | 'exponential'

export type WorkflowStepConfig = {
  retries?: {
    /** Retries after the first attempt; 0 runs the step once. */
    limit: number
    /** Before the first retry; later retries grow with `backoff`. A function decides per failure. */
    delay:
      | WorkflowDelayDuration
      | ((context: WorkflowStepContext, error: Error) => WorkflowDelayDuration)
    backoff?: WorkflowBackoff
  }
  /** How long one attempt may run before it fails with `WorkflowTimeoutError`. */
  timeout?: WorkflowTimeoutDuration
}

type StepRetries = NonNullable<WorkflowStepConfig['retries']>

/** The step config after defaults, as a step callback sees it. */
export type ResolvedStepConfig = {
  retries: Required<StepRetries>
  timeout: WorkflowTimeoutDuration
}

export type WorkflowStepContext = {
  step: {
    name: string
    /** 1 for the first `step.do` with this name in the run, 2 for the second, … */
    count: number
  }
  /** 1 on the first try. */
  attempt: number
  config: ResolvedStepConfig
}

export type WorkflowEvent<T = unknown> = {
  readonly payload: T
  readonly timestamp: Date
  readonly instanceId: string
  readonly workflowName: string
}

/** What `waitForEvent` returns: an event sent to this instance with `sendEvent`. */
export type WorkflowStepEvent<T = unknown> = {
  payload: T
  timestamp: Date
  type: string
}

export interface WorkflowStep {
  do<T extends Serializable>(
    name: string,
    callback: (context: WorkflowStepContext) => Promise<T> | T
  ): Promise<T>
  do<T extends Serializable>(
    name: string,
    config: WorkflowStepConfig,
    callback: (context: WorkflowStepContext) => Promise<T> | T
  ): Promise<T>
  sleep(name: string, duration: WorkflowSleepDuration): Promise<void>
  sleepUntil(name: string, timestamp: Date | number): Promise<void>
  waitForEvent<T = unknown>(
    name: string,
    options: {
      type: string
      timeout?: WorkflowTimeoutDuration
      /** Owlto-only: the payload's zod schema; the event is checked and parsed against it. */
      schema?: WorkflowInputSchema
    }
  ): Promise<WorkflowStepEvent<T>>
}

/** What a run may reach besides its steps. Owlto gives no bindings yet, so `env` is empty. */
export type WorkflowContext = {
  readonly instanceId: string
  readonly workflowName: string
}

/**
 * Extend this class and export it (as the default export, or as the module's only
 * `WorkflowEntrypoint` subclass). Owlto creates one per run and calls `run`; its return
 * value becomes the instance's output.
 *
 * Declare the params as a zod object in `static params`: Owlto checks every run's params
 * against it (defaults filled in) and shows a form for it, e.g.
 * `static params = z.object({ repo: z.string().describe('owner/name') })`.
 */
export abstract class WorkflowEntrypoint<Env = Record<string, never>, Params = unknown> {
  static params?: WorkflowInputSchema
  protected readonly ctx: WorkflowContext
  protected readonly env: Env
  constructor(ctx: WorkflowContext, env: Env) {
    this.ctx = ctx
    this.env = env
  }
  abstract run(event: Readonly<WorkflowEvent<Params>>, step: WorkflowStep): Promise<unknown>
}

/** Thrown in a step, it fails the step at once with no retries; `run` sees the error. */
export class NonRetryableError extends Error {
  constructor(message: string, name = 'NonRetryableError') {
    super(message)
    this.name = name
  }
}

/** Marks the classes above, so a runner can find them across module copies. */
export const WORKFLOW_ENTRYPOINT_BRAND = Symbol.for('owlto.workflows.entrypoint')
Object.defineProperty(WorkflowEntrypoint, WORKFLOW_ENTRYPOINT_BRAND, { value: true })

const UNIT_MS: Record<WorkflowDurationLabel, number> = {
  second: 1000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  week: 604_800_000,
  month: 2_592_000_000,
  year: 31_536_000_000
}

/** A duration in milliseconds; throws on text it cannot read. */
export function durationMs(duration: WorkflowSleepDuration | string): number {
  if (typeof duration === 'number') {
    if (!Number.isFinite(duration) || duration < 0)
      throw new TypeError(`Invalid duration ${duration}: use milliseconds of 0 or more.`)
    return Math.floor(duration)
  }
  const match = /^\s*(\d+(?:\.\d+)?)\s*(second|minute|hour|day|week|month|year)s?\s*$/i.exec(
    duration
  )
  if (!match)
    throw new TypeError(
      `Invalid duration "${duration}": use milliseconds or text such as "10 minutes".`
    )
  return Math.floor(Number(match[1]) * UNIT_MS[match[2].toLowerCase() as WorkflowDurationLabel])
}

/** Cloudflare's defaults: 5 retries, 10 seconds apart and doubling, 10 minutes per attempt. */
export const DEFAULT_STEP_CONFIG = {
  retries: { limit: 5, delay: 10_000, backoff: 'exponential' },
  timeout: '10 minutes'
} as const satisfies WorkflowStepConfig

/** How long to wait before retry number `attempt` (1 = the first retry). */
export function backoffMs(delayMs: number, backoff: WorkflowBackoff, attempt: number): number {
  if (backoff === 'constant') return delayMs
  if (backoff === 'linear') return delayMs * attempt
  return delayMs * 2 ** (attempt - 1)
}

/**
 * The coding agents a script can ask: Claude Code, Codex, Grok Build (formerly Cursor) and
 * Antigravity. Owlto-only: Cloudflare Workflows has no such API.
 */
export type WorkflowAgentName = 'claude' | 'codex' | 'grok' | 'antigravity'
export const WORKFLOW_AGENT_NAMES: readonly WorkflowAgentName[] = [
  'claude',
  'codex',
  'grok',
  'antigravity'
]

/** A JSON Schema object, such as `{ type: 'object', properties: { … }, required: [ … ] }`. */
export type JsonSchema = Record<string, unknown>

export type AgentOptions = {
  /** What to do with the data; put the data itself in the prompt. */
  prompt: string
  /**
   * The answer's shape as a JSON Schema. With one, the call returns a value of that shape,
   * checked by Owlto (the agent fixes a wrong one); without one, the agent's text.
   */
  outputSchema?: JsonSchema
  /** Standing instructions for the agent, kept apart from the prompt, like a system prompt. */
  instructions?: string
  /** A model id of that agent, such as `claude-sonnet-5-6`; the agent's default when left out. */
  model?: string
  /** How long the agent may take; the rest of the step's timeout when left out. */
  timeout?: WorkflowTimeoutDuration
}

/** One agent's function: text without `outputSchema`, the checked value with it. */
export interface AgentFunction {
  <T = unknown>(options: AgentOptions & { outputSchema: JsonSchema }): Promise<T>
  (options: AgentOptions & { outputSchema?: undefined }): Promise<string>
}

/** Where the runner puts its implementation of the agent calls. */
export const WORKFLOW_AGENT_HOOK = Symbol.for('owlto.workflows.agent')
type AgentHook = (agent: WorkflowAgentName, options: AgentOptions) => Promise<unknown>

/**
 * Asks one of the user's coding agents and returns its answer to the script. Call it inside
 * `step.do`, so the answer is stored and replays do not ask again; the step's retries and
 * timeout apply to it. The agent only answers: it is told not to use tools or touch files.
 */
export function agent<T = unknown>(
  name: WorkflowAgentName,
  options: AgentOptions & { outputSchema: JsonSchema }
): Promise<T>
export function agent(
  name: WorkflowAgentName,
  options: AgentOptions & { outputSchema?: undefined }
): Promise<string>
export function agent(name: WorkflowAgentName, options: AgentOptions): Promise<unknown> {
  const hook = (globalThis as Record<symbol, unknown>)[WORKFLOW_AGENT_HOOK]
  if (typeof hook !== 'function')
    return Promise.reject(new Error('Agents can be asked only while Owlto runs the workflow.'))
  return (hook as AgentHook)(name, options)
}

const agentFunction = (name: WorkflowAgentName): AgentFunction =>
  ((options: AgentOptions) =>
    agent(name, options as AgentOptions & { outputSchema: JsonSchema })) as AgentFunction

/** Asks Claude Code. */
export const claude = agentFunction('claude')
/** Asks Codex. */
export const codex = agentFunction('codex')
/** Asks Grok Build, the agent formerly called Cursor. */
export const grok = agentFunction('grok')
/** The same as `grok`. */
export const cursor = grok
/** Asks Antigravity. */
export const antigravity = agentFunction('antigravity')
/** The same as `antigravity`. */
export const agy = antigravity

/** Largest input schema Owlto keeps, as JSON. */
export const INPUT_SCHEMA_BYTES = 50_000

export const isInputSchema = (value: unknown): value is WorkflowInputSchema =>
  value instanceof z.ZodType

/**
 * The JSON Schema of an input as a person fills it in: fields with a default are optional.
 * Throws a readable error for schemas JSON cannot carry (dates, functions, …).
 */
export function inputJsonSchema(schema: WorkflowInputSchema, what: string): JsonSchema {
  let json: JsonSchema
  try {
    json = z.toJSONSchema(schema, { io: 'input' }) as JsonSchema
  } catch (error) {
    throw new NonRetryableError(
      `${what} must describe JSON values (strings, numbers, booleans, arrays, objects): ${(error as Error).message}`
    )
  }
  if (Buffer.byteLength(JSON.stringify(json)) > INPUT_SCHEMA_BYTES)
    throw new NonRetryableError(`${what} is larger than ${INPUT_SCHEMA_BYTES / 1000} KB.`)
  return json
}

/** Zod's issues as one line a person or an agent can act on. */
export function describeIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 10)
    .map((issue) => `${issue.path.length ? issue.path.join('.') : '(root)'}: ${issue.message}`)
    .join('; ')
}
