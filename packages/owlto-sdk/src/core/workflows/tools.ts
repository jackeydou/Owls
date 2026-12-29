import { readFile, stat } from 'node:fs/promises'
import { extname, isAbsolute } from 'node:path'
import {
  type InstanceDetail,
  type InstanceSummary,
  SOURCE_LIMIT,
  WORKFLOW_NAME,
  type WorkflowDefinition,
  type WorkflowEngine,
  WorkflowError,
  type WorkflowLanguage
} from '@owlto/workflows'
import { z } from 'zod'
import { defineTool, type RouterTool, RouterToolError } from '../router/tools.js'
import { asyncWorkerTool, type WorkerTool, workerTool } from '../router/worker-tools.js'
import { ownerKey, threadOwnerPrefix, type WorkflowOwner } from './service.js'

/** How much of a stored value a tool result shows. */
const VALUE_CHARS = 4000
const STEP_VALUE_CHARS = 300
const RUN_LIST_LIMIT = 20
const STEP_LIST_LIMIT = 60
const LOG_LINES = 30

const workflowName = z
  .string()
  .trim()
  .regex(WORKFLOW_NAME, 'Use 1 to 64 lowercase letters, digits, "-" or "_".')
  .describe('The workflow name, such as "weekly-report".')
const runId = z.string().trim().min(1).max(100).describe('The run ID run_workflow returned.')

const saveInput = z
  .object({
    name: workflowName,
    description: z
      .string()
      .trim()
      .min(1)
      .max(1000)
      .describe('What the workflow does and what params it takes, for whoever reuses it later.'),
    file: z
      .string()
      .trim()
      .min(1)
      .max(4096)
      .optional()
      .describe(
        'Absolute path of the script you wrote: .ts, .mts, .js or .mjs. Give file or source, not both.'
      ),
    source: z.string().min(1).optional().describe('Instead of file: the whole script as text.'),
    language: z
      .enum(['ts', 'js'])
      .optional()
      .describe(
        'With source: ts (the default) or js. A file takes its language from its extension.'
      )
  })
  .strict()

const runInput = z
  .object({
    name: workflowName,
    params: z
      .unknown()
      .optional()
      .describe(
        "The script's event.payload. When read_workflow shows a paramsSchema, it must match it."
      ),
    id: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{1,100}$/)
      .optional()
      .describe(
        'A run ID of your own, to make sure the same run is never started twice. Leave out for a new one.'
      )
  })
  .strict()

const runsInput = z
  .object({
    runId: runId
      .optional()
      .describe(
        'One run: its steps, params, output, error, and newest log lines. Leave out to list runs.'
      ),
    name: workflowName.optional().describe("Without runId: only this workflow's runs.")
  })
  .strict()

const controlInput = z
  .object({
    runId,
    action: z
      .enum(['send_event', 'pause', 'resume', 'terminate', 'restart'])
      .describe(
        'send_event delivers an event to step.waitForEvent; pause and resume hold the run between steps; terminate ends it; restart runs it again from the start.'
      ),
    eventType: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe('For send_event: the type the script waits for.'),
    payload: z
      .unknown()
      .optional()
      .describe(
        "For send_event: the event payload; it must match the waiting step's payloadSchema when it has one."
      )
  })
  .strict()

const nameInput = z.object({ name: workflowName }).strict()
const emptyInput = z.object({}).strict()

const SDK_GUIDE = `Write it like a Cloudflare Workflow:
import { WorkflowEntrypoint, NonRetryableError, z } from 'owlto:workflows'
export class Report extends WorkflowEntrypoint {
  static params = z.object({ url: z.string().url().describe('Where the data is'), limit: z.number().int().default(10) })
  async run(event, step) {
    const data = await step.do('fetch data', { retries: { limit: 3, delay: '10 seconds', backoff: 'exponential' }, timeout: '2 minutes' }, async (ctx) => {
      const res = await fetch(event.payload.url)
      if (res.status === 404) throw new NonRetryableError('not found')
      return await res.json()
    })
    await step.sleep('wait a day', '1 day')
    const answer = await step.waitForEvent('approval', { type: 'approved', timeout: '7 days', schema: z.object({ ok: z.boolean(), note: z.string().optional() }) })
    return { count: data.length, approved: answer.payload }
  }
}
Inputs: declare every input with zod (z from 'owlto:workflows' or 'zod'): the run's params in static params (a z.object), and an event's payload in waitForEvent's schema option. Owlto turns them into the form the user fills in to run the workflow or answer a wait, refuses params and events that do not match, and fills in defaults. Give each field a .describe() label. Keep to JSON values: strings, numbers, booleans, enums, arrays, objects.
Rules: export exactly one class that extends WorkflowEntrypoint (or make it the default export). After a sleep, a wait, a long retry, or an app restart, run() starts again from the top and finished steps return their stored result without running again, so code outside steps must be deterministic and every side effect (network, files, time, randomness) goes inside step.do. Step names must be the same on every run; the same name twice is fine. Step results and the run's return value are JSON, at most 1 MiB. Durations are milliseconds or text such as "30 seconds", "10 minutes", "2 hours", "1 day". Defaults per step: 5 retries starting 10 seconds apart and doubling, 10 minutes per attempt. One file: import Node built-ins as node:fs, node:path and so on, and use fetch; npm packages and other files cannot be imported. console.log lines show in the run's log. The script runs as plain Node with the user's full access.
Agents: import { claude, codex, grok, antigravity } from 'owlto:workflows' and call one inside step.do to have the user's agent process data: await step.do('classify', () => claude({ prompt: 'Classify this ticket: ' + text, outputSchema: { type: 'object', properties: { label: { type: 'string', enum: ['bug', 'question'] } }, required: ['label'] } })). It returns the agent's text, or with outputSchema (a JSON Schema) a value Owlto checked against it. Options: prompt (put the data in it), outputSchema, instructions, model, timeout (default: the rest of the step's). The agent only answers; it uses no tools and cannot see files, so pass it everything it needs. Outside step.do the call fails.`

const LIST_DESCRIPTION =
  "List the user's saved workflows: durable scripts any agent can run again with run_workflow. Check here before writing a script for a task that may already have one."
const READ_DESCRIPTION =
  "Read a saved workflow's script, to see what params it takes or to change it and save it again under the same name."
const SAVE_DESCRIPTION = `Save a durable workflow script under a name so you, the Router, or later agents can run it again with run_workflow. Write it when the user wants a repeatable multi-step job, such as a weekly report, a long-running check, or work that waits for an approval. Saving the same name again makes a new version; runs already going keep theirs. Owlto checks that the script compiles and loads before saving it.\n\n${SDK_GUIDE}`
const DELETE_DESCRIPTION =
  'Delete a saved workflow with all its runs, stopping any that are running. Only when the user asks.'
const RUN_DESCRIPTION =
  'Start a run of a saved workflow. It runs in the background inside Owlto, survives restarts, and you get a message with its output or error when it ends; do not poll for it. Use workflow_runs to look at its progress, and control_workflow_run to send it an event or stop it.'
const RUNS_DESCRIPTION =
  "Without runId: this thread's workflow runs, newest first. With runId: that run's status, params, output or error, steps, and newest log lines."
const CONTROL_DESCRIPTION =
  'Act on a workflow run: send_event to deliver what a step.waitForEvent waits for (an approval, a reply), pause, resume, terminate, or restart it from the start.'

/** What the workflow tools need from the app. */
export type WorkflowToolHost = { engine: WorkflowEngine }

function clipValue(value: unknown, chars: number): unknown {
  if (value === undefined) return undefined
  const text = JSON.stringify(value)
  if (text.length <= chars) return value
  return { truncated: true, preview: text.slice(0, chars) }
}

const describeWorkflow = (workflow: WorkflowDefinition) => ({
  name: workflow.name,
  description: workflow.description,
  version: workflow.version,
  language: workflow.language,
  updatedAt: workflow.updatedAt
})

/** How a run reads in a tool result. The engine's owner string stays out of it. */
export function describeRun(run: InstanceSummary) {
  return {
    runId: run.id,
    workflow: run.workflow,
    version: run.version,
    status: run.status,
    ...(run.output !== undefined ? { output: clipValue(run.output, VALUE_CHARS) } : {}),
    ...(run.error ? { error: run.error } : {}),
    ...(run.waitingFor.length ? { waitingFor: run.waitingFor } : {}),
    ...(run.wakeAt ? { wakesAt: run.wakeAt } : {}),
    createdAt: run.createdAt,
    ...(run.finishedAt ? { finishedAt: run.finishedAt } : {})
  }
}

function describeDetail(detail: InstanceDetail) {
  const steps = detail.steps.slice(-STEP_LIST_LIMIT)
  return {
    ...describeRun(detail),
    params: clipValue(detail.params, VALUE_CHARS),
    replays: Math.max(detail.runs - 1, 0),
    ...(detail.steps.length > steps.length
      ? { earlierSteps: detail.steps.length - steps.length }
      : {}),
    steps: steps.map((step) => ({
      type: step.type,
      name: step.name,
      ...(step.count > 1 ? { count: step.count } : {}),
      status: step.status,
      ...(step.attempts > 1 ? { attempts: step.attempts } : {}),
      ...(step.output !== undefined ? { output: clipValue(step.output, STEP_VALUE_CHARS) } : {}),
      ...(step.error ? { error: step.error } : {}),
      ...(step.wakeAt && step.status !== 'complete' ? { wakesAt: step.wakeAt } : {}),
      ...(step.status === 'waiting' && step.eventType ? { waitsFor: step.eventType } : {}),
      ...(step.status === 'waiting' && step.inputSchema ? { payloadSchema: step.inputSchema } : {})
    })),
    log: detail.logs.map((line) => `${line.level === 'info' ? '' : `${line.level}: `}${line.text}`)
  }
}

/** The tool calls for one agent: `owner` is who runs belong to. */
class WorkflowCalls {
  private readonly engine: WorkflowEngine
  private readonly owner: WorkflowOwner

  constructor(host: WorkflowToolHost, owner: WorkflowOwner) {
    this.engine = host.engine
    this.owner = owner
  }

  list = () => ({ workflows: this.engine.listWorkflows().map(describeWorkflow) })

  read = (name: string) => {
    const workflow = this.engine.getWorkflow(name)
    if (!workflow)
      throw new Error(`No workflow named "${name}". list_workflows shows the saved ones.`)
    return {
      ...describeWorkflow(workflow),
      ...(workflow.paramsSchema ? { paramsSchema: workflow.paramsSchema } : {}),
      source: workflow.source
    }
  }

  save = async (input: z.infer<typeof saveInput>) => {
    if (Boolean(input.file) === Boolean(input.source))
      throw new Error('Give file or source, not both.')
    let source = input.source ?? ''
    let language: WorkflowLanguage = input.language ?? 'ts'
    if (input.file) {
      if (!isAbsolute(input.file)) throw new Error('file must be an absolute path.')
      const extension = extname(input.file).toLowerCase()
      if (!['.ts', '.mts', '.js', '.mjs'].includes(extension))
        throw new Error('file must be a .ts, .mts, .js or .mjs script.')
      language = extension === '.ts' || extension === '.mts' ? 'ts' : 'js'
      const info = await stat(input.file).catch(() => null)
      if (!info?.isFile()) throw new Error('file does not exist.')
      if (info.size > SOURCE_LIMIT) throw new Error('The script is larger than 512 KiB.')
      source = await readFile(input.file, 'utf8')
    }
    const saved = await this.engine.saveWorkflow({
      name: input.name,
      description: input.description,
      language,
      source
    })
    return { saved: { ...describeWorkflow(saved), className: saved.className } }
  }

  remove = (name: string) => {
    this.engine.deleteWorkflow(name)
    return { deleted: name }
  }

  run = (input: z.infer<typeof runInput>) => {
    const run = this.engine.create(input.name, {
      params: input.params ?? null,
      owner: ownerKey(this.owner),
      ...(input.id ? { id: input.id } : {})
    })
    return { run: describeRun(run) }
  }

  runs = (input: z.infer<typeof runsInput>) => {
    if (input.runId) {
      const detail = this.engine.detail(input.runId, LOG_LINES)
      if (!detail) throw new Error(`No workflow run "${input.runId}".`)
      return { run: describeDetail(detail) }
    }
    return {
      runs: this.engine
        .instances({
          ownerPrefix: threadOwnerPrefix(this.owner.threadId),
          ...(input.name ? { workflow: input.name } : {}),
          limit: RUN_LIST_LIMIT
        })
        .map(describeRun)
    }
  }

  control = (input: z.infer<typeof controlInput>) => {
    const { engine } = this
    switch (input.action) {
      case 'send_event':
        if (!input.eventType) throw new Error('send_event needs eventType.')
        return {
          run: describeRun(
            engine.sendEvent(input.runId, { type: input.eventType, payload: input.payload ?? null })
          )
        }
      case 'pause':
        return { run: describeRun(engine.pause(input.runId)) }
      case 'resume':
        return { run: describeRun(engine.resume(input.runId)) }
      case 'terminate':
        return { run: describeRun(engine.terminate(input.runId)) }
      case 'restart':
        return { run: describeRun(engine.restart(input.runId)) }
    }
  }
}

/** Engine errors carry messages written for the agent; anything else stays generic. */
function agentError(error: unknown, fallback: string): Error {
  if (error instanceof WorkflowError || error instanceof Error) return new Error(error.message)
  return new Error(fallback)
}

const guarded =
  <A extends unknown[], R>(run: (...args: A) => R, fallback: string) =>
  (...args: A): R => {
    try {
      return run(...args)
    } catch (error) {
      throw agentError(error, fallback)
    }
  }

/**
 * The Router's workflow tools: it runs and follows saved workflows, and dispatches a worker
 * to write new ones, as it does with other work.
 */
export function routerWorkflowTools(host: WorkflowToolHost, threadId: string): RouterTool[] {
  const calls = new WorkflowCalls(host, { threadId, workerId: null })
  const routerError = (run: () => unknown) => {
    try {
      return run()
    } catch (error) {
      throw new RouterToolError(
        'invalid_request',
        agentError(error, 'The workflow call failed.').message
      )
    }
  }
  return [
    defineTool(
      'control_workflow_run',
      'Control workflow run',
      CONTROL_DESCRIPTION,
      controlInput,
      (input) => routerError(() => calls.control(input))
    ),
    defineTool('list_workflows', 'List workflows', LIST_DESCRIPTION, emptyInput, () =>
      routerError(calls.list)
    ),
    defineTool('read_workflow', 'Read workflow', READ_DESCRIPTION, nameInput, (input) =>
      routerError(() => calls.read(input.name))
    ),
    defineTool(
      'run_workflow',
      'Run workflow',
      `${RUN_DESCRIPTION} To have a new workflow written, dispatch a worker and ask it to save one.`,
      runInput,
      (input) => routerError(() => calls.run(input))
    ),
    defineTool('workflow_runs', 'Workflow runs', RUNS_DESCRIPTION, runsInput, (input) =>
      routerError(() => calls.runs(input))
    )
  ]
}

/** A worker's workflow tools, sorted by name. */
export function workerWorkflowTools(host: WorkflowToolHost, owner: WorkflowOwner): WorkerTool[] {
  const calls = new WorkflowCalls(host, owner)
  return [
    workerTool(
      'control_workflow_run',
      CONTROL_DESCRIPTION,
      controlInput,
      guarded(calls.control, 'The run could not be changed.')
    ),
    workerTool('delete_workflow', DELETE_DESCRIPTION, nameInput, (input) =>
      guarded(calls.remove, 'The workflow could not be deleted.')(input.name)
    ),
    workerTool(
      'list_workflows',
      LIST_DESCRIPTION,
      emptyInput,
      guarded(calls.list, 'The workflows could not be listed.')
    ),
    workerTool('read_workflow', READ_DESCRIPTION, nameInput, (input) =>
      guarded(calls.read, 'The workflow could not be read.')(input.name)
    ),
    workerTool(
      'run_workflow',
      RUN_DESCRIPTION,
      runInput,
      guarded(calls.run, 'The workflow could not be started.')
    ),
    asyncWorkerTool('save_workflow', SAVE_DESCRIPTION, saveInput, async (input) => {
      try {
        return { ok: true, text: JSON.stringify(await calls.save(input)) }
      } catch (error) {
        return { ok: false, text: agentError(error, 'The workflow could not be saved.').message }
      }
    }),
    workerTool(
      'workflow_runs',
      RUNS_DESCRIPTION,
      runsInput,
      guarded(calls.runs, 'The runs could not be read.')
    )
  ]
}
