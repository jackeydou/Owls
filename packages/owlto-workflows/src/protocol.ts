import type { JsonSchema } from '@owlto/workflows-sdk'
import type { LogLevel, WorkflowAgentRequest, WorkflowErrorInfo } from './types.js'

/**
 * Messages between the engine and the worker thread that runs one script
 * (`runner/worker.ts`). The worker holds no state of its own: every step asks the engine,
 * which answers from SQLite or tells the worker to run the step's callback.
 */

export type RunnerStart = {
  type: 'start'
  /** `inspect` loads the script and checks it exports a workflow, without running it. */
  mode: 'run' | 'inspect'
  /** The compiled script, an absolute path to an `.mjs` file. */
  file: string
  event: { payload: unknown; timestamp: number; instanceId: string; workflowName: string }
}

/** The answer to one call; a call may get several (`run` again after a retry). */
export type CallReply =
  /** The step's stored JSON value (null text = undefined). */
  | { kind: 'value'; json: string | null }
  /** The step failed for good; `run` sees this error. */
  | { kind: 'throw'; error: WorkflowErrorInfo }
  /** Run the step's callback as attempt `attempt`. */
  | { kind: 'run'; attempt: number; count: number }

/** The answer to an agent call: its value as JSON text (null text = undefined), or why not. */
export type AgentReply =
  | { type: 'agentReply'; id: number; ok: true; json: string | null }
  | { type: 'agentReply'; id: number; ok: false; error: WorkflowErrorInfo }

export type HostMessage = RunnerStart | { type: 'reply'; id: number; reply: CallReply } | AgentReply

/** An agent call as the worker sends it; the host adds which instance it is from. */
export type RunnerAgentCall = Omit<WorkflowAgentRequest, 'instanceId' | 'workflowName'>

/** A step config as the engine needs it; a delay function stays in the worker. */
export type WireStepConfig = {
  retries: { limit: number; delayMs: number | null; backoff: 'constant' | 'linear' | 'exponential' }
  timeoutMs: number
}

export type RunnerCall =
  | { op: 'do'; name: string; config: WireStepConfig }
  | { op: 'sleep'; name: string; until: number | null; ms: number | null }
  | {
      op: 'waitForEvent'
      name: string
      eventType: string
      timeoutMs: number
      /** The payload's JSON Schema, from the script's zod `schema` option. */
      schema: JsonSchema | null
    }

export type WorkerMessage =
  | { type: 'inspected'; ok: true; className: string; paramsSchema: JsonSchema | null }
  | { type: 'inspected'; ok: false; error: WorkflowErrorInfo }
  | ({ type: 'call'; id: number } & RunnerCall)
  | { type: 'stepResult'; id: number; ok: true; json: string | null }
  | {
      type: 'stepResult'
      id: number
      ok: false
      error: WorkflowErrorInfo
      retryInMs: number | null
    }
  | { type: 'log'; level: LogLevel; text: string }
  | { type: 'agent'; id: number; request: RunnerAgentCall }
  | { type: 'done'; ok: true; json: string | null }
  | { type: 'done'; ok: false; error: WorkflowErrorInfo }

/** A step's or run's stored value may be at most this many bytes of JSON, like Cloudflare's 1 MiB. */
export const VALUE_BYTES_LIMIT = 1024 * 1024
/** Longest prompt or instructions a script may send an agent, and largest output schema as JSON. */
export const AGENT_TEXT_LIMIT = 200_000
export const AGENT_SCHEMA_BYTES = 20_000
/** Where `globalThis` holds the SDK classes the compiled script's import shim reads. */
export const SDK_GLOBAL = 'owlto.workflows.sdk'
