import { randomUUID } from 'node:crypto'
import { describeIssues, z } from '@owlto/workflows-sdk'
import { buildWorkflow, compileWorkflow, sourceHash } from './compile.js'
import { migrateWorkflowDatabase, transaction, type WorkflowDatabase } from './database.js'
import { InstanceExecutor, inspectWorkflow, type RunOutcome } from './executor.js'
import { WorkflowStore } from './store.js'
import {
  type InstanceDetail,
  type InstanceSummary,
  isFinished,
  type JsonSchema,
  type WorkflowAgentRunner,
  type WorkflowChange,
  type WorkflowDefinition,
  type WorkflowLanguage,
  type WorkflowSource
} from './types.js'

export type WorkflowEngineOptions = {
  database: WorkflowDatabase
  /** The built `runner/worker.ts`: the file each worker thread starts from. */
  runnerEntry: string
  /** Where compiled scripts are written; rebuilt from the database when missing. */
  buildDir: string
  /** Runs at most this many instances at once; others wait in `queued`. */
  maxConcurrent?: number
  /** Retries and sleeps up to this long wait in the running thread; longer ones suspend. */
  inlineWaitMs?: number
  now?: () => number
  changed?: (change: WorkflowChange) => void
  /** Told once when a run ends on its own, complete or errored; not for terminate. */
  settled?: (instance: InstanceSummary) => void
  /** Answers scripts' `claude()`, `codex()`, `grok()` and `antigravity()` calls. */
  agents?: WorkflowAgentRunner
}

/**
 * Refuses an input that does not match its stored JSON Schema, before anything is queued,
 * so the caller hears why. The runner parses again with the script's own zod schema.
 */
function checkInput(schema: JsonSchema, value: unknown, problem: string): void {
  let validator: z.ZodType
  try {
    validator = z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0])
  } catch {
    return
  }
  const parsed = validator.safeParse(value)
  if (!parsed.success)
    throw new WorkflowError('invalid', `${problem}: ${describeIssues(parsed.error)}`)
}

export const WORKFLOW_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/
export const INSTANCE_ID = /^[A-Za-z0-9_-]{1,100}$/
const EVENT_TYPE = /^.{1,100}$/s
export const SOURCE_LIMIT = 512 * 1024
const PARAMS_LIMIT = 1024 * 1024
/** setTimeout refuses longer delays; later wakes are re-armed when this one fires. */
const MAX_TIMER_MS = 2_147_483_647

export type WorkflowErrorCode = 'not_found' | 'invalid' | 'conflict' | 'closed'

export class WorkflowError extends Error {
  readonly code: WorkflowErrorCode
  constructor(code: WorkflowErrorCode, message: string) {
    super(message)
    this.name = 'WorkflowError'
    this.code = code
  }
}

/**
 * A durable workflow engine with Cloudflare Workflows' semantics, running in the host
 * process. Scripts (`saveWorkflow`) are versioned in SQLite; each instance pins the version
 * it started on and runs in its own worker thread. Steps are stored as they finish, so a
 * run that sleeps, waits for an event, retries later, or is cut off by a quit continues
 * from its stored steps.
 */
export class WorkflowEngine {
  private readonly store: WorkflowStore
  private readonly now: () => number
  private readonly maxConcurrent: number
  private readonly inlineWaitMs: number
  private readonly active = new Map<
    string,
    { executor: InstanceExecutor; stopping: 'pause' | 'stop' | null }
  >()
  private timer: NodeJS.Timeout | null = null
  private started = false
  private closed = false

  private readonly options: WorkflowEngineOptions

  constructor(options: WorkflowEngineOptions) {
    this.options = options
    this.now = options.now ?? Date.now
    this.maxConcurrent = options.maxConcurrent ?? 4
    this.inlineWaitMs = options.inlineWaitMs ?? 30_000
    migrateWorkflowDatabase(options.database)
    this.store = new WorkflowStore(options.database, this.now)
  }

  /** Picks up instances a quit cut off, then runs what is due. */
  start(): void {
    if (this.started || this.closed) return
    this.started = true
    for (const status of ['running', 'waitingForPause'] as const)
      for (const row of this.store.withStatus(status))
        this.store.setStatus(row.id, status === 'running' ? 'queued' : 'paused')
    this.wakeDue()
    this.pump()
  }

  /** Stops every running thread. Their instances run again from their stored steps next start. */
  close(): void {
    if (this.closed) return
    this.closed = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    for (const [id, entry] of this.active) {
      entry.stopping = 'stop'
      entry.executor.stop()
      this.active.delete(id)
    }
  }

  // Workflows

  /**
   * Saves a script as the newest version of `name`, after checking that it compiles and
   * exports one workflow class. Running instances keep the version they started on.
   */
  async saveWorkflow(input: {
    name: string
    description?: string
    language: WorkflowLanguage
    source: string
  }): Promise<WorkflowDefinition & { className: string }> {
    this.open()
    if (!WORKFLOW_NAME.test(input.name))
      throw new WorkflowError(
        'invalid',
        'A workflow name is 1 to 64 lowercase letters, digits, "-" or "_", starting with a letter or digit.'
      )
    if (!input.source.trim()) throw new WorkflowError('invalid', 'The script is empty.')
    if (Buffer.byteLength(input.source) > SOURCE_LIMIT)
      throw new WorkflowError('invalid', 'The script is larger than 512 KiB.')
    const hash = sourceHash(input.language, input.source)
    try {
      compileWorkflow(input.language, input.source)
    } catch (error) {
      throw new WorkflowError('invalid', (error as Error).message)
    }
    const file = buildWorkflow(this.options.buildDir, { ...input, hash })
    const inspected = await inspectWorkflow(this.options.runnerEntry, file)
    if (!inspected.ok)
      throw new WorkflowError(
        'invalid',
        `The script does not load: ${inspected.error.name}: ${inspected.error.message}`
      )
    const saved = this.store.saveWorkflow({
      name: input.name,
      description: (input.description ?? '').trim().slice(0, 1000),
      language: input.language,
      source: input.source,
      hash,
      paramsSchema: inspected.paramsSchema
    })
    this.options.changed?.({ kind: 'workflow', name: saved.name })
    return { ...saved, className: inspected.className }
  }

  listWorkflows(): WorkflowDefinition[] {
    return this.store.workflows()
  }

  getWorkflow(name: string): WorkflowSource | null {
    return this.store.workflow(name)
  }

  /** Deletes a workflow and all its instances; running ones are stopped first. */
  deleteWorkflow(name: string): void {
    this.open()
    if (!this.store.workflow(name))
      throw new WorkflowError('not_found', `No workflow named "${name}".`)
    for (const instance of this.store.instances({ workflow: name, limit: 10_000 }))
      this.halt(instance.id)
    transaction(this.options.database, () => this.store.deleteWorkflow(name))
    this.options.changed?.({ kind: 'workflow', name })
  }

  // Instances

  /** Starts a new instance of the workflow's newest version. Throws if `id` is taken. */
  create(
    name: string,
    options: { id?: string; params?: unknown; owner?: string | null } = {}
  ): InstanceSummary {
    this.open()
    const workflow = this.store.workflow(name)
    if (!workflow) throw new WorkflowError('not_found', `No workflow named "${name}".`)
    const id = options.id ?? randomUUID()
    if (!INSTANCE_ID.test(id))
      throw new WorkflowError('invalid', 'An instance id is 1 to 100 letters, digits, "-" or "_".')
    if (this.store.instanceRow(id))
      throw new WorkflowError('conflict', `An instance with id "${id}" already exists.`)
    const params = options.params ?? null
    let json: string
    try {
      json = JSON.stringify(params)
    } catch {
      throw new WorkflowError('invalid', 'params must be JSON.')
    }
    if (Buffer.byteLength(json) > PARAMS_LIMIT)
      throw new WorkflowError('invalid', 'params are larger than 1 MiB.')
    if (workflow.paramsSchema)
      checkInput(
        workflow.paramsSchema,
        JSON.parse(json),
        `The params do not match ${name}'s params schema`
      )
    this.store.createInstance({
      id,
      workflow: name,
      version: workflow.version,
      params: JSON.parse(json),
      owner: options.owner ?? null
    })
    this.notify(id)
    this.pump()
    return this.store.instance(id) as InstanceSummary
  }

  instance(id: string): InstanceSummary | null {
    return this.store.instance(id)
  }

  /** The instance with its params, steps in order, and its newest log lines. */
  detail(id: string, logLines = 50): InstanceDetail | null {
    const row = this.store.instanceRow(id)
    if (!row) return null
    return {
      ...(this.store.instance(id) as InstanceSummary),
      params: JSON.parse(row.params),
      steps: this.store.steps(id),
      logs: this.store.logs(id, logLines)
    }
  }

  /** Newest first. `ownerPrefix` keeps instances whose owner starts with it. */
  instances(
    filter: { workflow?: string; ownerPrefix?: string; limit?: number } = {}
  ): InstanceSummary[] {
    return this.store.instances({
      ...filter,
      limit: Math.min(Math.max(filter.limit ?? 50, 1), 500)
    })
  }

  pause(id: string): InstanceSummary {
    const row = this.require(id)
    if (isFinished(row.status) || row.status === 'paused' || row.status === 'waitingForPause')
      return this.summary(id)
    const active = this.active.get(id)
    if (active) {
      active.stopping = 'pause'
      this.store.setStatus(id, 'waitingForPause')
      this.notify(id)
      active.executor.drain()
      return this.summary(id)
    }
    this.store.setStatus(id, 'paused')
    this.notify(id)
    return this.summary(id)
  }

  resume(id: string): InstanceSummary {
    const row = this.require(id)
    if (row.status !== 'paused') return this.summary(id)
    // Its sleeps and waits check their own times again when the run replays.
    this.store.setStatus(id, 'queued', { wakeAt: null, waitingFor: null })
    this.notify(id)
    this.pump()
    return this.summary(id)
  }

  terminate(id: string): InstanceSummary {
    const row = this.require(id)
    if (isFinished(row.status)) return this.summary(id)
    this.halt(id)
    this.store.setStatus(id, 'terminated', { wakeAt: null, waitingFor: null })
    this.notify(id)
    this.pump()
    return this.summary(id)
  }

  /** Runs the instance again from the beginning, on the version it started on. */
  restart(id: string): InstanceSummary {
    this.require(id)
    this.halt(id)
    transaction(this.options.database, () => this.store.resetInstance(id))
    this.notify(id)
    this.pump()
    return this.summary(id)
  }

  /** Delivers an event; a matching `waitForEvent`, now or later, receives it. */
  sendEvent(id: string, event: { type: string; payload?: unknown }): InstanceSummary {
    this.open()
    const row = this.require(id)
    if (!EVENT_TYPE.test(event.type))
      throw new WorkflowError('invalid', 'An event type is 1 to 100 characters.')
    if (isFinished(row.status))
      throw new WorkflowError('conflict', `Instance "${id}" already ended (${row.status}).`)
    for (const schema of this.store.waitingSchemas(id, event.type))
      checkInput(
        schema,
        event.payload ?? null,
        `The "${event.type}" event does not match its schema`
      )
    this.store.addEvent(id, event.type, event.payload ?? null)
    const waiting = row.waiting_for ? (JSON.parse(row.waiting_for) as string[]) : []
    if (row.status === 'waiting' && waiting.includes(event.type)) {
      this.store.setStatus(id, 'queued', { wakeAt: null, waitingFor: null })
      this.notify(id)
      this.pump()
    }
    return this.summary(id)
  }

  /** Cloudflare's binding shape for one workflow: `create`, `get`, and instance handles. */
  binding(name: string) {
    return {
      create: (options?: { id?: string; params?: unknown }) =>
        this.handle(this.create(name, options).id),
      get: (id: string) => {
        const found = this.store.instance(id)
        if (!found || found.workflow !== name)
          throw new WorkflowError('not_found', `No instance "${id}" of ${name}.`)
        return this.handle(id)
      }
    }
  }

  private handle(id: string) {
    return {
      id,
      status: () => {
        const found = this.instance(id)
        if (!found) throw new WorkflowError('not_found', `No instance "${id}".`)
        return { status: found.status, output: found.output, error: found.error }
      },
      pause: () => void this.pause(id),
      resume: () => void this.resume(id),
      terminate: () => void this.terminate(id),
      restart: () => void this.restart(id),
      sendEvent: (event: { type: string; payload?: unknown }) => void this.sendEvent(id, event)
    }
  }

  // Scheduling

  private open(): void {
    if (this.closed) throw new WorkflowError('closed', 'Workflows are shut down.')
  }

  private require(id: string) {
    this.open()
    const row = this.store.instanceRow(id)
    if (!row) throw new WorkflowError('not_found', `No instance "${id}".`)
    return row
  }

  private summary(id: string): InstanceSummary {
    return this.store.instance(id) as InstanceSummary
  }

  private notify(id: string): void {
    const instance = this.store.instance(id)
    if (instance) this.options.changed?.({ kind: 'instance', instance })
  }

  /** Stops an instance's thread, if it has one, without recording an outcome. */
  private halt(id: string): void {
    const active = this.active.get(id)
    if (!active) return
    active.stopping = 'stop'
    this.active.delete(id)
    active.executor.stop()
  }

  /** Starts queued instances while there is room. */
  private pump(): void {
    if (!this.started || this.closed) return
    for (const row of this.store.withStatus('queued')) {
      if (this.active.size >= this.maxConcurrent) break
      if (this.active.has(row.id)) continue
      this.launch(row.id)
    }
    this.arm()
  }

  private launch(id: string): void {
    const row = this.store.instanceRow(id)
    if (!row) return
    const version = this.store.version(row.workflow, row.version)
    if (!version) {
      this.store.setStatus(id, 'errored', {
        error: { name: 'Error', message: `Version ${row.version} of ${row.workflow} is missing.` }
      })
      this.notify(id)
      return
    }
    let file: string
    try {
      file = buildWorkflow(this.options.buildDir, version)
    } catch (error) {
      this.store.setStatus(id, 'errored', {
        error: { name: 'Error', message: (error as Error).message }
      })
      this.notify(id)
      return
    }
    const run = this.store.beginRun(id)
    const executor = new InstanceExecutor(
      {
        store: this.store,
        runnerEntry: this.options.runnerEntry,
        now: this.now,
        inlineWaitMs: this.inlineWaitMs,
        changed: () => this.notify(id),
        agents: this.options.agents ?? null,
        workflowName: row.workflow
      },
      id,
      run
    )
    const entry = { executor, stopping: null as 'pause' | 'stop' | null }
    this.active.set(id, entry)
    this.notify(id)
    void executor.outcome.then((outcome) => this.settle(id, entry, outcome))
    executor.start(file, {
      payload: JSON.parse(row.params),
      timestamp: Date.parse(row.created_at),
      instanceId: id,
      workflowName: row.workflow
    })
  }

  private settle(
    id: string,
    entry: { executor: InstanceExecutor; stopping: 'pause' | 'stop' | null },
    outcome: RunOutcome
  ): void {
    if (this.active.get(id) === entry) this.active.delete(id)
    // A stop from outside already decided the instance's state.
    if (entry.stopping === 'stop' || this.closed || outcome.kind === 'stopped') return
    if (entry.stopping === 'pause') {
      this.store.setStatus(id, 'paused', { wakeAt: null, waitingFor: null })
    } else if (outcome.kind === 'complete') {
      this.store.setStatus(id, 'complete', {
        output: outcome.json,
        error: null,
        wakeAt: null,
        waitingFor: null
      })
    } else if (outcome.kind === 'errored') {
      this.store.setStatus(id, 'errored', { error: outcome.error, wakeAt: null, waitingFor: null })
    } else {
      // An event that came while the run was draining wakes it right away.
      const ready = outcome.waitingFor.some((type) => this.store.hasEvent(id, type))
      this.store.setStatus(id, ready ? 'queued' : 'waiting', {
        wakeAt: ready ? null : outcome.wakeAt,
        waitingFor: ready ? null : outcome.waitingFor
      })
    }
    this.notify(id)
    const instance = this.store.instance(id)
    if (instance && (instance.status === 'complete' || instance.status === 'errored')) {
      try {
        this.options.settled?.(instance)
      } catch (error) {
        console.warn('[workflows] a settled listener failed:', (error as Error).message)
      }
    }
    this.pump()
  }

  /** Moves waiting instances whose time came back to the queue. */
  private wakeDue(): void {
    for (const id of this.store.dueWaiting(this.now())) {
      this.store.setStatus(id, 'queued', { wakeAt: null, waitingFor: null })
      this.notify(id)
    }
  }

  /** Sets one timer for the earliest wake. */
  private arm(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.closed) return
    const next = this.store.nextWake()
    if (next === null) return
    const delay = Math.min(Math.max(next - this.now(), 0), MAX_TIMER_MS)
    this.timer = setTimeout(() => {
      this.timer = null
      this.wakeDue()
      this.pump()
    }, delay)
    this.timer.unref?.()
  }
}
