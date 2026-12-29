import type { InstanceSummary, WorkflowEngine } from '@owlto/workflows'
import {
  WORKFLOW_RECENT_RUNS,
  type WorkflowItem,
  type WorkflowRunItem,
  workflowNameSchema
} from '../../shared/workflows.js'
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

/** The `workflows-*` channels behind `window.owlto.workflows`; empty where a host has none. */
export function registerWorkflowIpc(handle: IpcHandle, engine: WorkflowEngine | null): void {
  handle('workflows-list', () => (engine ? workflowItems(engine) : []))
  handle('workflows-remove', (input) => {
    const name = workflowNameSchema.parse(input)
    engine?.deleteWorkflow(name)
  })
}
