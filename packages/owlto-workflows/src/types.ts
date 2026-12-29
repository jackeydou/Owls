import type { JsonSchema, WorkflowAgentName } from '@owlto/workflows-sdk'

export type { JsonSchema, WorkflowAgentName }
/** Instance states, the same names Cloudflare Workflows uses. */
export type InstanceStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'errored'
  | 'terminated'
  | 'complete'
  | 'waiting'
  | 'waitingForPause'

/** States an instance never leaves on its own. */
export const FINISHED_STATUSES: readonly InstanceStatus[] = ['complete', 'errored', 'terminated']
export const isFinished = (status: InstanceStatus) => FINISHED_STATUSES.includes(status)

export type WorkflowLanguage = 'ts' | 'js'

export type WorkflowErrorInfo = { name: string; message: string }

export type WorkflowDefinition = {
  name: string
  description: string
  /** Grows by one each time the source changes; instances keep the version they started on. */
  version: number
  language: WorkflowLanguage
  createdAt: string
  updatedAt: string
}

export type WorkflowSource = WorkflowDefinition & {
  source: string
  /** The JSON Schema of `static params`; null when the script declares none. */
  paramsSchema: JsonSchema | null
}

export type StepType = 'do' | 'sleep' | 'waitForEvent'
export type StepStatus = 'running' | 'retrying' | 'waiting' | 'complete' | 'errored'

export type StepRecord = {
  type: StepType
  name: string
  count: number
  status: StepStatus
  attempts: number
  /** The stored result, parsed; undefined while the step has none. */
  output: unknown
  error: WorkflowErrorInfo | null
  /** When a sleep ends, a retry starts, or a wait times out. */
  wakeAt: string | null
  startedAt: string
  finishedAt: string | null
  /** A `waitForEvent` step's event type and its payload's JSON Schema, if the script gave one. */
  eventType: string | null
  inputSchema: JsonSchema | null
}

export type InstanceSummary = {
  id: string
  workflow: string
  version: number
  status: InstanceStatus
  /** Opaque to the engine: the host's record of who started the instance. */
  owner: string | null
  output: unknown
  error: WorkflowErrorInfo | null
  /** When a waiting instance runs again on its own. */
  wakeAt: string | null
  /** Event types a waiting instance waits for. */
  waitingFor: string[]
  /** How many times `run` was started for this instance, replays included. */
  runs: number
  createdAt: string
  updatedAt: string
  finishedAt: string | null
}

export type LogLine = { run: number; level: LogLevel; text: string; at: string }
export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export type InstanceDetail = InstanceSummary & {
  params: unknown
  steps: StepRecord[]
  /** The newest lines, oldest first. */
  logs: LogLine[]
}

/** Told after every change an observer may show: a status, a step, a log line. */
export type WorkflowChange =
  | { kind: 'workflow'; name: string }
  | { kind: 'instance'; instance: InstanceSummary }

/** A script's call to one of the user's agents (`claude()`, `codex()`, …), as the host gets it. */
export type WorkflowAgentRequest = {
  agent: WorkflowAgentName
  prompt: string
  instructions: string | null
  /** A JSON Schema object; null means the answer is the agent's text. */
  outputSchema: Record<string, unknown> | null
  model: string | null
  timeoutMs: number
  instanceId: string
  workflowName: string
}

/**
 * Answers a script's agent call: the agent's text, or a value of the output schema. A
 * thrown error reaches the script; one named `NonRetryableError` is not retried. The signal
 * aborts when the run stops, and when `timeoutMs` passes.
 */
export type WorkflowAgentRunner = (
  request: WorkflowAgentRequest,
  signal: AbortSignal
) => Promise<unknown>
