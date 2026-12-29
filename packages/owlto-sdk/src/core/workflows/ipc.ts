import {
  type InstanceSummary,
  outlineWorkflow,
  type WorkflowEngine,
  WorkflowError
} from '@owlto/workflows'
import {
  WORKFLOW_PARAMS_LIMIT,
  WORKFLOW_RECENT_RUNS,
  type WorkflowDetail,
  type WorkflowItem,
  type WorkflowRunItem,
  workflowEventInputSchema,
  workflowNameSchema,
  workflowRunInputSchema
} from '../../shared/workflows.js'
import { OwltoError } from '../app/errors.js'
import type { IpcHandle } from '../app/rpc.js'

/** Enough runs to count the ones still going; older ones have ended long ago. */
const ACTIVE_SCAN = 100

const runItem = (run: InstanceSummary): WorkflowRunItem => ({
  runId: run.id,
  status: run.status,
  createdAt: run.createdAt,
  finishedAt: run.finishedAt,
  error: run.error?.message.slice(0, 300) ?? null
})

/** The saved workflows with their newest runs, sorted by name. */
export function workflowItems(engine: WorkflowEngine): WorkflowItem[] {
  return engine.listWorkflows().map((workflow) => {
    const runs = engine.instances({ workflow: workflow.name, limit: ACTIVE_SCAN })
    return {
      name: workflow.name,
      description: workflow.description,
      version: workflow.version,
      language: workflow.language,
      updatedAt: workflow.updatedAt,
      runs: runs.slice(0, WORKFLOW_RECENT_RUNS).map(runItem),
      active: runs.filter((run) => !['complete', 'errored', 'terminated'].includes(run.status))
        .length
    }
  })
}

/** One workflow for the tab: its script, the outline read from it, and the newest run's steps. */
export function workflowDetail(engine: WorkflowEngine, name: string): WorkflowDetail | null {
  const workflow = engine.getWorkflow(name)
  if (!workflow) return null
  const [newest] = engine.instances({ workflow: name, limit: 1 })
  const run = newest ? engine.detail(newest.id) : null
  return {
    name: workflow.name,
    description: workflow.description,
    version: workflow.version,
    language: workflow.language,
    updatedAt: workflow.updatedAt,
    source: workflow.source,
    outline: outlineWorkflow(workflow.language, workflow.source),
    paramsSchema: workflow.paramsSchema,
    lastRun: run
      ? {
          runId: run.id,
          status: run.status,
          steps: run.steps.map((step) => ({
            type: step.type,
            name: step.name,
            status: step.status
          })),
          waits: run.steps.flatMap((step) =>
            step.status === 'waiting' && step.eventType && step.inputSchema
              ? [{ step: step.name, eventType: step.eventType, schema: step.inputSchema }]
              : []
          )
        }
      : null
  }
}

/** The engine's refusals (no such run, input not matching its schema) as request errors. */
function asRequestError<T>(work: () => T): T {
  try {
    return work()
  } catch (error) {
    if (error instanceof WorkflowError) throw new OwltoError('invalid_request', error.message)
    throw error
  }
}

/** The `workflows-*` channels behind `window.owlto.workflows`; empty where a host has none. */
export function registerWorkflowIpc(handle: IpcHandle, engine: WorkflowEngine | null): void {
  handle('workflows-list', () => (engine ? workflowItems(engine) : []))
  handle('workflows-detail', (input) => {
    const name = workflowNameSchema.parse(input)
    return engine ? workflowDetail(engine, name) : null
  })
  // A run the user starts has no owner: no thread hears when it ends; the tab shows it.
  handle('workflows-run', (input) => {
    const { name, params } = workflowRunInputSchema.parse(input)
    if (!engine) throw new OwltoError('request_unavailable', 'Workflows are not available here.')
    const json = JSON.stringify(params ?? {})
    if (Buffer.byteLength(json) > WORKFLOW_PARAMS_LIMIT)
      throw new OwltoError('invalid_request', 'The params are too large.')
    return { runId: asRequestError(() => engine.create(name, { params: params ?? {} })).id }
  })
  handle('workflows-send-event', (input) => {
    const { runId, type, payload } = workflowEventInputSchema.parse(input)
    if (!engine) throw new OwltoError('request_unavailable', 'Workflows are not available here.')
    const json = JSON.stringify(payload ?? null)
    if (Buffer.byteLength(json) > WORKFLOW_PARAMS_LIMIT)
      throw new OwltoError('invalid_request', 'The event is too large.')
    asRequestError(() => engine.sendEvent(runId, { type, payload: payload ?? null }))
  })
  handle('workflows-remove', (input) => {
    const name = workflowNameSchema.parse(input)
    engine?.deleteWorkflow(name)
  })
}
