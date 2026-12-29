import { z } from 'zod'
import type { Reply } from './app.js'

/** A run's state, the names the workflow engine uses. */
export type WorkflowRunStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'errored'
  | 'terminated'
  | 'complete'
  | 'waiting'
  | 'waitingForPause'

export type WorkflowRunItem = {
  runId: string
  status: WorkflowRunStatus
  createdAt: string
  finishedAt: string | null
  /** The error's message when the run failed. */
  error: string | null
}

/** A saved workflow as the Owlto Workflow tab lists it. */
export type WorkflowItem = {
  name: string
  description: string
  version: number
  language: 'ts' | 'js'
  updatedAt: string
  /** Newest first, at most `WORKFLOW_RECENT_RUNS`. */
  runs: WorkflowRunItem[]
  /** Runs not yet ended: queued, running, waiting, or paused. */
  active: number
}

export const WORKFLOW_RECENT_RUNS = 5

export const workflowNameSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/)

export type WorkflowAgentName = 'claude' | 'codex' | 'grok' | 'antigravity'

/** One `step.*` call as the script's source shows it. */
export type WorkflowOutlineStep = {
  kind: 'step'
  type: 'do' | 'sleep' | 'sleepUntil' | 'waitForEvent'
  name: string
  /** The duration, time, or event type as written; null for `do`. */
  detail: string | null
  agents: WorkflowAgentName[]
  /** The source line; null when it is not known exactly. */
  line: number | null
}

/** The script's steps and the structure around them, read from its syntax without running it. */
export type WorkflowOutlineNode =
  | WorkflowOutlineStep
  | {
      kind: 'branch'
      label: string
      line: number | null
      ifTrue: WorkflowOutlineNode[]
      ifFalse: WorkflowOutlineNode[]
    }
  | {
      kind: 'loop'
      label: string
      parallel: boolean
      line: number | null
      body: WorkflowOutlineNode[]
    }
  | { kind: 'parallel'; line: number | null; branches: WorkflowOutlineNode[][] }
  | {
      kind: 'try'
      line: number | null
      body: WorkflowOutlineNode[]
      handler: WorkflowOutlineNode[]
    }

export type WorkflowOutline =
  | { ok: true; className: string | null; steps: WorkflowOutlineNode[] }
  | { ok: false; error: string }

/** A step of the newest run, to mark the chart with how far it got. */
export type WorkflowRunStep = {
  type: 'do' | 'sleep' | 'waitForEvent'
  name: string
  status: 'running' | 'retrying' | 'waiting' | 'complete' | 'errored'
}

/** A JSON Schema object, from a script's zod schema. */
export type WorkflowJsonSchema = Record<string, unknown>

/** A step of a run waiting for an event the script described with a zod schema. */
export type WorkflowRunWait = {
  step: string
  eventType: string
  schema: WorkflowJsonSchema
}

/** One workflow opened in the tab: its script, its outline, and its newest run's steps. */
export type WorkflowDetail = {
  name: string
  description: string
  version: number
  language: 'ts' | 'js'
  updatedAt: string
  source: string
  outline: WorkflowOutline
  /** What a run takes, from the script's `static params`; null when it takes none. */
  paramsSchema: WorkflowJsonSchema | null
  /** The newest run with its steps and the waits it can be answered on; null before any run. */
  lastRun: {
    runId: string
    status: WorkflowRunStatus
    steps: WorkflowRunStep[]
    waits: WorkflowRunWait[]
  } | null
}

/** Most bytes of JSON params a run started from the tab may take. */
export const WORKFLOW_PARAMS_LIMIT = 100_000

export const workflowRunInputSchema = z
  .object({ name: workflowNameSchema, params: z.unknown() })
  .strict()
export type WorkflowRunInput = z.infer<typeof workflowRunInputSchema>

export const workflowEventInputSchema = z
  .object({
    runId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
    type: z.string().min(1).max(100),
    payload: z.unknown()
  })
  .strict()
export type WorkflowEventInput = z.infer<typeof workflowEventInputSchema>

/** `window.owlto.workflows`: the durable workflows agents saved, behind the Owlto Workflow tab. */
export interface WorkflowsAPI {
  /** Every saved workflow by name, with its recent runs. */
  list(): Promise<Reply<WorkflowItem[]>>
  /** One workflow's script, outline, and newest run; null once it is gone. */
  detail(name: string): Promise<Reply<WorkflowDetail | null>>
  /** Starts a run by the user, with `params` as the script's `event.payload`. */
  run(input: WorkflowRunInput): Promise<Reply<{ runId: string }>>
  /** Answers a run's waiting step with the event it waits for. */
  sendEvent(input: WorkflowEventInput): Promise<Reply<void>>
  /** Deletes a workflow with all its runs, stopping those still going. */
  remove(name: string): Promise<Reply<void>>
  onChanged(listener: () => void): () => void
}
