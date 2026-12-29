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

/** A saved workflow as the Reusable flows tab lists it. */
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

/** `window.owlto.workflows`: the durable workflows agents saved. */
export interface WorkflowsAPI {
  /** Every saved workflow by name, with its recent runs. */
  list(): Promise<Reply<WorkflowItem[]>>
  /** Deletes a workflow with all its runs, stopping those still going. */
  remove(name: string): Promise<Reply<void>>
  onChanged(listener: () => void): () => void
}
