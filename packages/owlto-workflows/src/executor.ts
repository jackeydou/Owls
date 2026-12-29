import { Worker } from 'node:worker_threads'
import type {
  AgentReply,
  CallReply,
  RunnerAgentCall,
  RunnerCall,
  RunnerStart,
  WorkerMessage
} from './protocol.js'
import type { WorkflowStore } from './store.js'
import type { JsonSchema, StepType, WorkflowAgentRunner, WorkflowErrorInfo } from './types.js'

/** How one start of `run` ended. */
export type RunOutcome =
  | { kind: 'complete'; json: string | null }
  | { kind: 'errored'; error: WorkflowErrorInfo }
  /** Every in-flight step settled; the instance waits until `wakeAt` or one of `waitingFor`. */
  | { kind: 'suspended'; wakeAt: number | null; waitingFor: string[] }
  /** Stopped from outside: a pause, a terminate, a restart, or the engine closing. */
  | { kind: 'stopped' }

export type ExecutorOptions = {
  store: WorkflowStore
  runnerEntry: string
  now: () => number
  /** Retries and sleeps at most this long wait in the running thread instead of suspending. */
  inlineWaitMs: number
  /** Called after each change to the instance's steps or logs. */
  changed: () => void
  /** Answers the script's agent calls; without it they fail. */
  agents: WorkflowAgentRunner | null
  workflowName: string
}

const STEP_TYPE: Record<RunnerCall['op'], StepType> = {
  do: 'do',
  sleep: 'sleep',
  waitForEvent: 'waitForEvent'
}

const nonRetryable = (message: string) =>
  Object.assign(new Error(message), { name: 'NonRetryableError' })
const timedOut = (request: RunnerAgentCall): WorkflowErrorInfo & Error =>
  Object.assign(new Error(`${request.agent}() took longer than ${request.timeoutMs} ms.`), {
    name: 'WorkflowTimeoutError'
  })

const timeoutError = (name: string): WorkflowErrorInfo => ({
  name: 'WorkflowTimeoutError',
  message: `waitForEvent "${name}" timed out before an event came.`
})

/**
 * Runs `run` once for one instance in a fresh worker thread, answering each step from the
 * store. When a step must wait longer than `inlineWaitMs` the run drains: steps already
 * running finish and are stored, no new step starts, and the thread is terminated. The
 * engine then starts `run` again later and the stored steps replay.
 */
export class InstanceExecutor {
  private worker: Worker | null = null
  private readonly counts = new Map<string, number>()
  /** `step.do` callbacks running in the thread right now. */
  private readonly running = new Set<number>()
  /** Short waits sleeping in the thread, with the time each ends. */
  private readonly timers = new Map<NodeJS.Timeout, number>()
  private draining: { wakeAt: number | null; waitingFor: Set<string> } | null = null
  /** Agent calls in flight; each aborts when the run ends. */
  private readonly asking = new Set<AbortController>()
  private settled = false
  private resolve!: (outcome: RunOutcome) => void
  /** Resolves once, when the run ends in any way. */
  readonly outcome: Promise<RunOutcome>

  private readonly options: ExecutorOptions
  private readonly instanceId: string
  private readonly run: number

  constructor(options: ExecutorOptions, instanceId: string, run: number) {
    this.options = options
    this.instanceId = instanceId
    this.run = run
    this.outcome = new Promise((resolve) => {
      this.resolve = resolve
    })
  }

  start(file: string, event: RunnerStart['event']): void {
    const worker = new Worker(this.options.runnerEntry, {
      stdout: false,
      stderr: false,
      resourceLimits: { maxOldGenerationSizeMb: 512 }
    })
    this.worker = worker
    worker.on('message', (message: WorkerMessage) => {
      try {
        this.receive(message)
      } catch (error) {
        this.finish({
          kind: 'errored',
          error: { name: 'Error', message: (error as Error).message }
        })
      }
    })
    worker.on('error', (error) => {
      this.finish({
        kind: 'errored',
        error: { name: error.name || 'Error', message: error.message }
      })
    })
    worker.on('exit', (code) => {
      this.finish({
        kind: 'errored',
        error: {
          name: 'Error',
          message: `The workflow runner stopped (exit code ${code}) before the run ended.`
        }
      })
    })
    worker.postMessage({ type: 'start', mode: 'run', file, event } satisfies RunnerStart)
  }

  /** Ends the run now; steps that were running are run again next time. */
  stop(): void {
    this.finish({ kind: 'stopped' })
  }

  /** Lets running steps finish, then ends the run as suspended (a pause). */
  drain(): void {
    this.suspend(null, null)
  }

  private finish(outcome: RunOutcome): void {
    if (this.settled) return
    this.settled = true
    for (const timer of this.timers.keys()) clearTimeout(timer)
    this.timers.clear()
    for (const controller of this.asking) controller.abort()
    this.asking.clear()
    const worker = this.worker
    this.worker = null
    if (worker) {
      worker.removeAllListeners()
      worker.on('error', () => {})
      void worker.terminate()
    }
    this.resolve(outcome)
  }

  private reply(id: number, reply: CallReply): void {
    this.worker?.postMessage({ type: 'reply', id, reply })
  }

  private suspend(wakeAt: number | null, waitingFor: string | null): void {
    if (!this.draining) this.draining = { wakeAt: null, waitingFor: new Set() }
    const drain = this.draining
    if (wakeAt !== null)
      drain.wakeAt = drain.wakeAt === null ? wakeAt : Math.min(drain.wakeAt, wakeAt)
    if (waitingFor) drain.waitingFor.add(waitingFor)
    // Short waits that were sleeping in the thread become part of the suspension.
    for (const [timer, at] of this.timers) {
      clearTimeout(timer)
      drain.wakeAt = drain.wakeAt === null ? at : Math.min(drain.wakeAt, at)
    }
    this.timers.clear()
    this.maybeSuspended()
  }

  private maybeSuspended(): void {
    if (!this.draining || this.running.size) return
    this.finish({
      kind: 'suspended',
      wakeAt: this.draining.wakeAt,
      waitingFor: [...this.draining.waitingFor].sort()
    })
  }

  /** Waits in the thread for a short delay, or suspends the run for a long one. */
  private later(at: number, then: () => void): void {
    const delay = at - this.options.now()
    if (delay <= 0) {
      then()
      return
    }
    if (delay > this.options.inlineWaitMs || this.draining) {
      this.suspend(at, null)
      return
    }
    const timer = setTimeout(() => {
      this.timers.delete(timer)
      if (!this.settled && !this.draining) then()
    }, delay)
    this.timers.set(timer, at)
  }

  private receive(message: WorkerMessage): void {
    if (this.settled) return
    switch (message.type) {
      case 'log':
        this.options.store.addLog(this.instanceId, this.run, message.level, message.text)
        this.options.changed()
        return
      case 'done':
        this.finish(
          message.ok
            ? { kind: 'complete', json: message.json }
            : { kind: 'errored', error: message.error }
        )
        return
      case 'call':
        if (this.draining) return // Never answered: the thread is about to end.
        this.call(message)
        return
      case 'agent':
        void this.ask(message.id, message.request)
        return
      case 'stepResult':
        this.stepResult(message)
        return
      case 'inspected':
        return
    }
  }

  /** Runs one agent call on the host and answers the thread, unless the run ended first. */
  private async ask(id: number, request: RunnerAgentCall): Promise<void> {
    const controller = new AbortController()
    this.asking.add(controller)
    const timer = setTimeout(() => controller.abort(), request.timeoutMs)
    let answer: AgentReply
    try {
      const runner = this.options.agents
      if (!runner) throw nonRetryable('Agents are not available to workflows here.')
      const value = await runner(
        { ...request, instanceId: this.instanceId, workflowName: this.options.workflowName },
        controller.signal
      )
      if (controller.signal.aborted && !this.settled) throw timedOut(request)
      answer = {
        type: 'agentReply',
        id,
        ok: true,
        json: value === undefined ? null : JSON.stringify(value)
      }
    } catch (error) {
      const info: WorkflowErrorInfo =
        controller.signal.aborted && !this.settled
          ? timedOut(request)
          : error instanceof Error
            ? { name: error.name || 'Error', message: error.message.slice(0, 4000) }
            : { name: 'Error', message: String(error).slice(0, 4000) }
      answer = { type: 'agentReply', id, ok: false, error: info }
    } finally {
      clearTimeout(timer)
      this.asking.delete(controller)
    }
    if (!this.settled) this.worker?.postMessage(answer)
  }

  private keys = new Map<number, { key: string; type: StepType; name: string; count: number }>()

  private call(message: { id: number } & RunnerCall): void {
    const type = STEP_TYPE[message.op]
    const countKey = `${type}:${message.name}`
    const count = (this.counts.get(countKey) ?? 0) + 1
    this.counts.set(countKey, count)
    const step = { key: `${countKey}:${count}`, type, name: message.name, count }
    this.keys.set(message.id, step)
    if (message.op === 'do') {
      this.doStep(message.id, step)
      return
    }
    if (message.op === 'sleep') {
      this.sleepStep(message.id, step, message)
      return
    }
    this.waitStep(message.id, step, message)
    return
  }

  private doStep(
    id: number,
    step: { key: string; type: StepType; name: string; count: number }
  ): void {
    const { store } = this.options
    const row = store.step(this.instanceId, step.key)
    if (row?.status === 'complete') {
      this.reply(id, { kind: 'value', json: row.output })
      return
    }
    if (row?.status === 'errored' && row.error) {
      this.reply(id, { kind: 'throw', error: JSON.parse(row.error) })
      return
    }
    const attempt = () => {
      const current = store.step(this.instanceId, step.key)
      const attempts = (current?.attempts ?? 0) + 1
      store.putStep(this.instanceId, step, { status: 'running', attempts, wakeAt: null })
      this.options.changed()
      this.running.add(id)
      this.reply(id, { kind: 'run', attempt: attempts, count: step.count })
    }
    if (row?.status === 'retrying' && row.wake_at !== null) {
      this.later(row.wake_at, attempt)
      return
    }
    attempt()
  }

  private stepResult(message: Extract<WorkerMessage, { type: 'stepResult' }>): void {
    const step = this.keys.get(message.id)
    if (!step || !this.running.delete(message.id)) return
    const { store } = this.options
    if (message.ok) {
      store.putStep(this.instanceId, step, {
        status: 'complete',
        output: message.json,
        error: null
      })
      this.options.changed()
      if (!this.draining) this.reply(message.id, { kind: 'value', json: message.json })
      this.maybeSuspended()
      return
    }
    if (message.retryInMs === null) {
      store.putStep(this.instanceId, step, { status: 'errored', error: message.error })
      this.options.changed()
      if (!this.draining) this.reply(message.id, { kind: 'throw', error: message.error })
      this.maybeSuspended()
      return
    }
    const wakeAt = this.options.now() + message.retryInMs
    store.putStep(this.instanceId, step, { status: 'retrying', error: message.error, wakeAt })
    this.options.changed()
    if (this.draining) {
      this.suspend(wakeAt, null)
      return
    }
    this.later(wakeAt, () => this.doStep(message.id, step))
  }

  private sleepStep(
    id: number,
    step: { key: string; type: StepType; name: string; count: number },
    message: Extract<RunnerCall, { op: 'sleep' }>
  ): void {
    const { store, now } = this.options
    let row = store.step(this.instanceId, step.key)
    if (row?.status === 'complete') {
      this.reply(id, { kind: 'value', json: null })
      return
    }
    if (!row) {
      const wakeAt = message.until ?? now() + (message.ms ?? 0)
      store.putStep(this.instanceId, step, { status: 'waiting', wakeAt })
      this.options.changed()
      row = store.step(this.instanceId, step.key)
    }
    this.later(row?.wake_at ?? now(), () => {
      store.putStep(this.instanceId, step, { status: 'complete', output: null })
      this.options.changed()
      this.reply(id, { kind: 'value', json: null })
    })
  }

  private waitStep(
    id: number,
    step: { key: string; type: StepType; name: string; count: number },
    message: Extract<RunnerCall, { op: 'waitForEvent' }>
  ): void {
    const { store, now } = this.options
    let row = store.step(this.instanceId, step.key)
    if (row?.status === 'complete') {
      this.reply(id, { kind: 'value', json: row.output })
      return
    }
    if (row?.status === 'errored' && row.error) {
      this.reply(id, { kind: 'throw', error: JSON.parse(row.error) })
      return
    }
    if (!row) {
      store.putStep(this.instanceId, step, {
        status: 'waiting',
        wakeAt: now() + message.timeoutMs,
        input: { eventType: message.eventType, schema: message.schema }
      })
      row = store.step(this.instanceId, step.key)
    }
    const event = store.takeEvent(this.instanceId, message.eventType, step.key)
    if (event) {
      const json = JSON.stringify({
        payload: event.payload,
        timestamp: event.createdAt,
        type: message.eventType
      })
      store.putStep(this.instanceId, step, { status: 'complete', output: json, wakeAt: null })
      this.options.changed()
      this.reply(id, { kind: 'value', json })
      return
    }
    const deadline = row?.wake_at ?? now()
    if (deadline <= now()) {
      const error = timeoutError(step.name)
      store.putStep(this.instanceId, step, { status: 'errored', error })
      this.options.changed()
      this.reply(id, { kind: 'throw', error })
      return
    }
    this.options.changed()
    this.suspend(deadline, message.eventType)
  }
}

type InspectResult =
  | { ok: true; className: string; paramsSchema: JsonSchema | null }
  | { ok: false; error: WorkflowErrorInfo }

/** Loads a compiled script in a thread and reports its workflow class and params schema. */
export function inspectWorkflow(
  runnerEntry: string,
  file: string,
  timeoutMs = 15_000
): Promise<InspectResult> {
  return new Promise((resolve) => {
    const worker = new Worker(runnerEntry, { stdout: false, stderr: false })
    let done = false
    const finish = (result: InspectResult) => {
      if (done) return
      done = true
      clearTimeout(timer)
      worker.removeAllListeners()
      worker.on('error', () => {})
      void worker.terminate()
      resolve(result)
    }
    const timer = setTimeout(
      () =>
        finish({
          ok: false,
          error: { name: 'Error', message: 'Loading the script took too long.' }
        }),
      timeoutMs
    )
    worker.on('message', (message: WorkerMessage) => {
      if (message.type === 'inspected')
        finish(
          message.ok
            ? { ok: true, className: message.className, paramsSchema: message.paramsSchema }
            : { ok: false, error: message.error }
        )
    })
    worker.on('error', (error) =>
      finish({ ok: false, error: { name: error.name, message: error.message } })
    )
    worker.on('exit', () =>
      finish({
        ok: false,
        error: { name: 'Error', message: 'The script stopped the runner while it loaded.' }
      })
    )
    worker.postMessage({
      type: 'start',
      mode: 'inspect',
      file,
      event: { payload: null, timestamp: 0, instanceId: '', workflowName: '' }
    } satisfies RunnerStart)
  })
}
