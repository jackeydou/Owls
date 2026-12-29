/**
 * The worker thread that runs one workflow script. Hosts build this file as its own entry
 * (`workflows/runner.js` in the Electron app, `workflow-runner.mjs` on the server) and pass
 * its path to the engine. Each run, and each inspection, gets a new thread, so a script's
 * globals never leak into another run and a stuck script can be terminated.
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import { pathToFileURL } from 'node:url'
import { format } from 'node:util'
import { parentPort } from 'node:worker_threads'
import {
  type AgentOptions,
  agent,
  agy,
  antigravity,
  backoffMs,
  claude,
  codex,
  cursor,
  DEFAULT_STEP_CONFIG,
  describeIssues,
  durationMs,
  grok,
  inputJsonSchema,
  isInputSchema,
  type JsonSchema,
  NonRetryableError,
  type ResolvedStepConfig,
  WORKFLOW_AGENT_HOOK,
  WORKFLOW_AGENT_NAMES,
  WORKFLOW_ENTRYPOINT_BRAND,
  type WorkflowAgentName,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
  type WorkflowStepContext,
  z
} from '@owlto/workflows-sdk'
import {
  AGENT_SCHEMA_BYTES,
  AGENT_TEXT_LIMIT,
  type AgentReply,
  type CallReply,
  type HostMessage,
  type RunnerCall,
  type RunnerStart,
  SDK_GLOBAL,
  VALUE_BYTES_LIMIT,
  type WireStepConfig,
  type WorkerMessage
} from '../protocol.js'
import type { LogLevel, WorkflowErrorInfo } from '../types.js'

const port = parentPort
if (!port) throw new Error('The workflow runner must run in a worker thread.')

const post = (message: WorkerMessage) => port.postMessage(message)

;(globalThis as Record<symbol, unknown>)[Symbol.for(SDK_GLOBAL)] = {
  WorkflowEntrypoint,
  NonRetryableError,
  agent,
  claude,
  codex,
  grok,
  cursor,
  antigravity,
  agy,
  z
}

// What a script prints becomes the instance's log.
for (const level of ['debug', 'info', 'warn', 'error', 'log'] as const) {
  const as: LogLevel = level === 'log' ? 'info' : level
  console[level] = (...args: unknown[]) =>
    post({ type: 'log', level: as, text: format(...args).slice(0, 4000) })
}

const errorInfo = (error: unknown): WorkflowErrorInfo =>
  error instanceof Error
    ? { name: error.name || 'Error', message: String(error.message).slice(0, 4000) }
    : { name: 'Error', message: String(error).slice(0, 4000) }

class RemoteError extends Error {
  constructor(info: WorkflowErrorInfo) {
    super(info.message)
    this.name = info.name
  }
}

/** One call to the engine; `next` waits for each further reply to the same call. */
type Pending = { queue: CallReply[]; wake: (() => void) | null }
const pending = new Map<number, Pending>()
let nextId = 1

function call(request: RunnerCall): { id: number; next(): Promise<CallReply> } {
  const id = nextId++
  const entry: Pending = { queue: [], wake: null }
  pending.set(id, entry)
  post({ type: 'call', id, ...request })
  return {
    id,
    next: () =>
      new Promise<CallReply>((resolve) => {
        const take = () => {
          const reply = entry.queue.shift() as CallReply
          resolve(reply)
        }
        if (entry.queue.length) take()
        else
          entry.wake = () => {
            entry.wake = null
            take()
          }
      })
  }
}

/** JSON text of a value a step or run returned; refuses what cannot be stored. */
function encode(value: unknown, what: string): string | null {
  if (value === undefined) return null
  let json: string | undefined
  try {
    json = JSON.stringify(value)
  } catch (error) {
    throw new NonRetryableError(
      `${what} returned a value that cannot be stored as JSON: ${errorInfo(error).message}`
    )
  }
  if (json === undefined) return null
  if (Buffer.byteLength(json) > VALUE_BYTES_LIMIT)
    throw new NonRetryableError(
      `${what} returned more than 1 MiB of JSON. Store large data in a file and return its path.`
    )
  return json
}

const decode = (json: string | null): unknown => (json === null ? undefined : JSON.parse(json))

function resolveConfig(config: WorkflowStepConfig | undefined): ResolvedStepConfig {
  const retries = { ...DEFAULT_STEP_CONFIG.retries, ...config?.retries }
  if (!Number.isInteger(retries.limit) || retries.limit < 0)
    throw new TypeError('retries.limit must be a whole number of 0 or more.')
  return {
    retries: {
      limit: retries.limit,
      delay: retries.delay,
      backoff: retries.backoff ?? 'exponential'
    },
    timeout: config?.timeout ?? DEFAULT_STEP_CONFIG.timeout
  }
}

function wireConfig(config: ResolvedStepConfig): WireStepConfig {
  const delay = config.retries.delay
  return {
    retries: {
      limit: config.retries.limit,
      delayMs: typeof delay === 'function' ? null : durationMs(delay),
      backoff: config.retries.backoff
    },
    timeoutMs: durationMs(config.timeout)
  }
}

function withTimeout<T>(work: Promise<T>, ms: number, name: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`Step "${name}" took longer than ${ms} ms.`)
      error.name = 'WorkflowTimeoutError'
      reject(error)
    }, ms)
  })
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}

function retryDelay(
  config: ResolvedStepConfig,
  context: WorkflowStepContext,
  error: unknown
): number | null {
  if (
    error instanceof NonRetryableError ||
    (error instanceof Error && error.name === 'NonRetryableError')
  )
    return null
  if (context.attempt > config.retries.limit) return null
  const delay = config.retries.delay
  const base =
    typeof delay === 'function'
      ? durationMs(delay(context, error instanceof Error ? error : new Error(String(error))))
      : durationMs(delay)
  return typeof delay === 'function'
    ? base
    : backoffMs(base, config.retries.backoff, context.attempt)
}

const step: WorkflowStep = {
  async do(name: string, ...rest: unknown[]) {
    const callback = (rest.length === 1 ? rest[0] : rest[1]) as (
      context: WorkflowStepContext
    ) => unknown
    const config = resolveConfig(rest.length === 1 ? undefined : (rest[0] as WorkflowStepConfig))
    if (typeof callback !== 'function') throw new TypeError(`step.do("${name}") needs a callback.`)
    const request = call({ op: 'do', name: checkedName(name), config: wireConfig(config) })
    for (;;) {
      const reply = await request.next()
      if (reply.kind === 'value') {
        pending.delete(request.id)
        return decode(reply.json)
      }
      if (reply.kind === 'throw') {
        pending.delete(request.id)
        throw new RemoteError(reply.error)
      }
      const context: WorkflowStepContext = {
        step: { name, count: reply.count },
        attempt: reply.attempt,
        config
      }
      try {
        const deadline = Date.now() + durationMs(config.timeout)
        const value = await withTimeout(
          Promise.resolve().then(() => insideStep.run({ name, deadline }, () => callback(context))),
          durationMs(config.timeout),
          name
        )
        post({
          type: 'stepResult',
          id: request.id,
          ok: true,
          json: encode(value, `Step "${name}"`)
        })
      } catch (error) {
        let retryInMs: number | null = null
        try {
          retryInMs = retryDelay(config, context, error)
        } catch (delayError) {
          console.warn(`step "${name}": the retry delay failed: ${errorInfo(delayError).message}`)
        }
        post({ type: 'stepResult', id: request.id, ok: false, error: errorInfo(error), retryInMs })
      }
    }
  },
  async sleep(name, duration) {
    await settle(
      call({ op: 'sleep', name: checkedName(name), until: null, ms: durationMs(duration) })
    )
  },
  async sleepUntil(name, timestamp) {
    const until = timestamp instanceof Date ? timestamp.getTime() : timestamp
    if (!Number.isFinite(until))
      throw new TypeError(`step.sleepUntil("${name}") needs a Date or epoch milliseconds.`)
    await settle(call({ op: 'sleep', name: checkedName(name), until, ms: null }))
  },
  async waitForEvent(name, options) {
    const type = String(options?.type ?? '')
    if (!type || type.length > 100)
      throw new TypeError('waitForEvent needs a type of 1 to 100 characters.')
    const schema = options.schema ?? null
    if (schema !== null && !isInputSchema(schema))
      throw new NonRetryableError(
        `waitForEvent("${name}") schema must be a zod schema, e.g. z.object({ ok: z.boolean() }).`
      )
    const value = (await settle(
      call({
        op: 'waitForEvent',
        name: checkedName(name),
        eventType: type,
        timeoutMs: durationMs(options.timeout ?? '24 hours'),
        schema: schema ? inputJsonSchema(schema, `waitForEvent("${name}") schema`) : null
      })
    )) as { payload: unknown; timestamp: string; type: string }
    let payload = value.payload
    if (schema) {
      // The engine checks events against the stored JSON Schema; this applies zod's own
      // defaults and transforms, and catches an event sent before the wait began.
      const parsed = schema.safeParse(payload)
      if (!parsed.success)
        throw new NonRetryableError(
          `The "${type}" event for "${name}" does not match its schema: ${describeIssues(parsed.error)}`
        )
      payload = parsed.data
    }
    return { payload, timestamp: new Date(value.timestamp), type: value.type }
  }
} as WorkflowStep

/** The `step.do` callback running now, so agent calls can refuse to run outside one. */
const insideStep = new AsyncLocalStorage<{ name: string; deadline: number }>()

/** Agent calls waiting for the host, by id. */
const agentCalls = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()

function askAgent(name: WorkflowAgentName, options: AgentOptions): Promise<unknown> {
  const current = insideStep.getStore()
  if (!current)
    return Promise.reject(
      new NonRetryableError(
        `Call ${name}() inside step.do, so its answer is stored and a replay does not ask again.`
      )
    )
  if (!WORKFLOW_AGENT_NAMES.includes(name))
    return Promise.reject(
      new NonRetryableError(`Unknown agent "${name}". Use ${WORKFLOW_AGENT_NAMES.join(', ')}.`)
    )
  const prompt = options?.prompt
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > AGENT_TEXT_LIMIT)
    return Promise.reject(
      new NonRetryableError(`${name}() needs a prompt of 1 to ${AGENT_TEXT_LIMIT} characters.`)
    )
  const instructions = options.instructions ?? null
  if (
    instructions !== null &&
    (typeof instructions !== 'string' || instructions.length > AGENT_TEXT_LIMIT)
  )
    return Promise.reject(new NonRetryableError(`${name}() instructions must be text.`))
  const schema = options.outputSchema ?? null
  if (
    schema !== null &&
    (typeof schema !== 'object' ||
      Array.isArray(schema) ||
      Buffer.byteLength(JSON.stringify(schema)) > AGENT_SCHEMA_BYTES)
  )
    return Promise.reject(
      new NonRetryableError(
        `${name}() outputSchema must be a JSON Schema object of at most ${AGENT_SCHEMA_BYTES / 1000} KB.`
      )
    )
  const model = options.model ?? null
  if (model !== null && (typeof model !== 'string' || !model || model.length > 200))
    return Promise.reject(new NonRetryableError(`${name}() model must be a model id.`))
  let timeoutMs: number
  try {
    timeoutMs =
      options.timeout === undefined
        ? Math.max(1000, current.deadline - Date.now())
        : durationMs(options.timeout)
  } catch (error) {
    return Promise.reject(new NonRetryableError(errorInfo(error).message))
  }
  const id = nextId++
  return new Promise((resolve, reject) => {
    agentCalls.set(id, { resolve, reject })
    post({
      type: 'agent',
      id,
      request: { agent: name, prompt, instructions, outputSchema: schema, model, timeoutMs }
    })
  })
}
;(globalThis as Record<symbol, unknown>)[WORKFLOW_AGENT_HOOK] = askAgent

function answerAgent(message: AgentReply): void {
  const call = agentCalls.get(message.id)
  if (!call) return
  agentCalls.delete(message.id)
  if (message.ok) call.resolve(decode(message.json))
  else call.reject(new RemoteError(message.error))
}

function checkedName(name: unknown): string {
  if (typeof name !== 'string' || !name || name.length > 256)
    throw new TypeError('A step name must be text of 1 to 256 characters.')
  return name
}

/** Waits for a call that never runs code here: a sleep or an event. */
async function settle(request: { id: number; next(): Promise<CallReply> }): Promise<unknown> {
  const reply = await request.next()
  pending.delete(request.id)
  if (reply.kind === 'value') return decode(reply.json)
  if (reply.kind === 'throw') throw new RemoteError(reply.error)
  throw new Error('The engine asked to run a step that has no callback.')
}

type EntrypointClass = new (ctx: unknown, env: unknown) => WorkflowEntrypoint<unknown, unknown>

const isEntrypoint = (value: unknown): value is EntrypointClass =>
  typeof value === 'function' &&
  value !== WorkflowEntrypoint &&
  (value as unknown as Record<symbol, unknown>)[WORKFLOW_ENTRYPOINT_BRAND] === true

/** The default export, or the module's only WorkflowEntrypoint subclass. */
function entrypointOf(module: Record<string, unknown>): { name: string; value: EntrypointClass } {
  if (isEntrypoint(module.default))
    return { name: module.default.name || 'default', value: module.default }
  const found = Object.entries(module).filter(([, value]) => isEntrypoint(value))
  if (found.length === 1) return { name: found[0][0], value: found[0][1] as EntrypointClass }
  if (!found.length)
    throw new Error(
      'The script exports no workflow. Export a class that extends WorkflowEntrypoint from "owlto:workflows".'
    )
  throw new Error(
    `The script exports ${found.length} workflows (${found.map(([n]) => n).join(', ')}). Export one, or make one the default export.`
  )
}

/** `static params`: a zod schema, stored as JSON Schema; anything else is a mistake. */
function paramsSchemaOf(params: unknown): JsonSchema | null {
  if (params === undefined || params === null) return null
  if (!isInputSchema(params))
    throw new NonRetryableError(
      'static params must be a zod schema, e.g. z.object({ repo: z.string() }), imported from "owlto:workflows".'
    )
  return inputJsonSchema(params, 'static params')
}

async function start(message: RunnerStart): Promise<void> {
  let entry: { name: string; value: EntrypointClass }
  try {
    entry = entrypointOf(await import(pathToFileURL(message.file).href))
  } catch (error) {
    const info = errorInfo(error)
    post(
      message.mode === 'inspect'
        ? { type: 'inspected', ok: false, error: info }
        : { type: 'done', ok: false, error: info }
    )
    return
  }
  const params = (entry.value as unknown as { params?: unknown }).params
  if (message.mode === 'inspect') {
    try {
      post({
        type: 'inspected',
        ok: true,
        className: entry.name,
        paramsSchema: paramsSchemaOf(params)
      })
    } catch (error) {
      post({ type: 'inspected', ok: false, error: errorInfo(error) })
    }
    return
  }
  const { event } = message
  try {
    let payload = event.payload
    if (isInputSchema(params)) {
      const parsed = params.safeParse(payload)
      if (!parsed.success)
        throw new NonRetryableError(
          `The params do not match ${entry.name}.params: ${describeIssues(parsed.error)}`
        )
      payload = parsed.data
    }
    const instance = new entry.value(
      { instanceId: event.instanceId, workflowName: event.workflowName },
      {}
    )
    const workflowEvent: WorkflowEvent<unknown> = {
      payload,
      timestamp: new Date(event.timestamp),
      instanceId: event.instanceId,
      workflowName: event.workflowName
    }
    const output = await instance.run(Object.freeze(workflowEvent), step)
    post({ type: 'done', ok: true, json: encode(output, 'The workflow') })
  } catch (error) {
    post({ type: 'done', ok: false, error: errorInfo(error) })
  }
}

port.on('message', (message: HostMessage) => {
  if (message.type === 'start') {
    void start(message)
    return
  }
  if (message.type === 'agentReply') {
    answerAgent(message)
    return
  }
  const entry = pending.get(message.id)
  if (!entry) return
  entry.queue.push(message.reply)
  entry.wake?.()
})
