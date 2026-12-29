import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { type InstanceStatus, WorkflowEngine, type WorkflowEngineOptions } from '../src/index.js'

const runnerEntry = fileURLToPath(new URL('../src/runner/worker.ts', import.meta.url))
const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
})

function setup(
  options: Partial<WorkflowEngineOptions> = {},
  dir = mkdtempSync(join(tmpdir(), 'owlto-wf-'))
) {
  // node:sqlite needs no native build, so CI can run this after an install without scripts.
  const database = new DatabaseSync(join(dir, 'workflows.db'))
  const engine = new WorkflowEngine({
    database,
    runnerEntry,
    buildDir: join(dir, 'build'),
    ...options
  })
  engine.start()
  cleanups.push(() => {
    engine.close()
    database.close()
  })
  return { engine, dir, database }
}

const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'owlto-wf-'))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

async function until(
  engine: WorkflowEngine,
  id: string,
  statuses: InstanceStatus[],
  timeoutMs = 10_000
) {
  const started = Date.now()
  for (;;) {
    const instance = engine.instance(id)
    if (instance && statuses.includes(instance.status)) return instance
    if (Date.now() - started > timeoutMs)
      throw new Error(
        `Instance ${id} stayed ${instance?.status}: ${JSON.stringify(engine.detail(id))}`
      )
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

/** A script whose first step appends to `file`, so a test can count how often it really ran. */
const countingScript = (file: string, middle: string) => `
import { WorkflowEntrypoint } from 'owlto:workflows'
import { appendFileSync } from 'node:fs'

type Params = { name: string }

export class Greeter extends WorkflowEntrypoint<{}, Params> {
  async run(event, step) {
    const greeting: string = await step.do('greet', async () => {
      appendFileSync(${JSON.stringify(file)}, 'x')
      return 'hello ' + event.payload.name
    })
    ${middle}
    return { greeting, instance: event.instanceId }
  }
}
`

test('stored steps replay after a long sleep instead of running again', async () => {
  const dir = tempDir()
  const counter = join(dir, 'count')
  const { engine } = setup({ inlineWaitMs: 0 }, dir)
  const saved = await engine.saveWorkflow({
    name: 'greet',
    language: 'ts',
    source: countingScript(counter, "await step.sleep('nap', 300)")
  })
  assert.equal(saved.className, 'Greeter')
  const created = engine.create('greet', { id: 'run-1', params: { name: 'owl' } })
  await until(engine, created.id, ['waiting'])
  const done = await until(engine, created.id, ['complete'])
  assert.deepEqual(done.output, { greeting: 'hello owl', instance: 'run-1' })
  assert.equal(done.runs, 2)
  assert.equal(readFileSync(counter, 'utf8'), 'x')
  const detail = engine.detail('run-1')
  assert.deepEqual(
    detail?.steps.map((s) => [s.type, s.name, s.status]),
    [
      ['do', 'greet', 'complete'],
      ['sleep', 'nap', 'complete']
    ]
  )
})

test('a run cut off by closing continues from its stored steps in a new engine', async () => {
  const dir = tempDir()
  const counter = join(dir, 'count')
  const first = setup({ inlineWaitMs: 60_000 }, dir)
  await first.engine.saveWorkflow({
    name: 'greet',
    language: 'ts',
    source: countingScript(counter, "await step.sleep('nap', '1 second')")
  })
  first.engine.create('greet', { id: 'quit', params: { name: 'mac' } })
  // The sleep waits in the thread; close while it does.
  for (;;) {
    if (first.engine.detail('quit')?.steps.some((s) => s.type === 'sleep')) break
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  first.engine.close()
  first.database.close()
  cleanups.pop()
  const second = setup({ inlineWaitMs: 60_000 }, dir)
  const done = await until(second.engine, 'quit', ['complete'])
  assert.deepEqual(done.output, { greeting: 'hello mac', instance: 'quit' })
  assert.equal(readFileSync(counter, 'utf8'), 'x')
})

test('failing steps retry with their config, and NonRetryableError stops at once', async () => {
  const { engine } = setup()
  await engine.saveWorkflow({
    name: 'flaky',
    language: 'js',
    source: `
import { WorkflowEntrypoint, NonRetryableError } from 'cloudflare:workers'
export default class Flaky extends WorkflowEntrypoint {
  async run(event, step) {
    const attempts = await step.do('flaky', { retries: { limit: 3, delay: 5, backoff: 'constant' } }, async (ctx) => {
      if (ctx.attempt < 3) throw new Error('not yet ' + ctx.attempt)
      return ctx.attempt
    })
    let caught = null
    try {
      await step.do('refuse', async () => { throw new NonRetryableError('no way') })
    } catch (error) {
      caught = error.name + ': ' + error.message
    }
    return { attempts, caught }
  }
}`
  })
  const created = engine.create('flaky')
  const done = await until(engine, created.id, ['complete'])
  assert.deepEqual(done.output, { attempts: 3, caught: 'NonRetryableError: no way' })
  const steps = engine.detail(created.id)?.steps ?? []
  assert.equal(steps[0].attempts, 3)
  assert.equal(steps[1].attempts, 1)
  assert.equal(steps[1].status, 'errored')
})

test('a step that runs out of retries fails the run', async () => {
  const { engine } = setup()
  await engine.saveWorkflow({
    name: 'broken',
    language: 'js',
    source: `
import { WorkflowEntrypoint } from 'owlto:workflows'
export class Broken extends WorkflowEntrypoint {
  async run(event, step) {
    await step.do('boom', { retries: { limit: 1, delay: 1 } }, () => { throw new TypeError('bad input') })
  }
}`
  })
  const created = engine.create('broken')
  const done = await until(engine, created.id, ['errored'])
  assert.deepEqual(done.error, { name: 'TypeError', message: 'bad input' })
})

test('waitForEvent suspends until sendEvent, and times out without one', async () => {
  const { engine } = setup()
  await engine.saveWorkflow({
    name: 'approval',
    language: 'ts',
    source: `
import { WorkflowEntrypoint, type WorkflowStep } from 'owlto:workflows'
export class Approval extends WorkflowEntrypoint {
  async run(event: { payload: { timeout: number } }, step: WorkflowStep) {
    const answer = await step.waitForEvent<{ ok: boolean }>('approve', { type: 'approval', timeout: event.payload.timeout })
    return { ok: answer.payload.ok, at: answer.timestamp instanceof Date }
  }
}`
  })
  const waiting = engine.create('approval', { params: { timeout: 60_000 } })
  const paused = await until(engine, waiting.id, ['waiting'])
  assert.deepEqual(paused.waitingFor, ['approval'])
  engine.sendEvent(waiting.id, { type: 'approval', payload: { ok: true } })
  const done = await until(engine, waiting.id, ['complete'])
  assert.deepEqual(done.output, { ok: true, at: true })

  const late = engine.create('approval', { params: { timeout: 200 } })
  const failed = await until(engine, late.id, ['errored'])
  assert.equal(failed.error?.name, 'WorkflowTimeoutError')
})

test('an event sent before the wait is kept for it', async () => {
  const { engine } = setup()
  await engine.saveWorkflow({
    name: 'early',
    language: 'js',
    source: `
import { WorkflowEntrypoint } from 'owlto:workflows'
export class Early extends WorkflowEntrypoint {
  async run(event, step) {
    await step.sleep('first', 200)
    const got = await step.waitForEvent('go', { type: 'go' })
    return got.payload
  }
}`
  })
  const created = engine.create('early')
  engine.sendEvent(created.id, { type: 'go', payload: 42 })
  const done = await until(engine, created.id, ['complete'])
  assert.equal(done.output, 42)
})

test('pause, resume, terminate, and restart', async () => {
  const { engine } = setup({ inlineWaitMs: 0 })
  await engine.saveWorkflow({
    name: 'slow',
    language: 'js',
    source: `
import { WorkflowEntrypoint } from 'owlto:workflows'
export class Slow extends WorkflowEntrypoint {
  async run(event, step) {
    const n = await step.do('one', () => 1)
    await step.sleep('wait', 300)
    return n + 1
  }
}`
  })
  const created = engine.create('slow')
  await until(engine, created.id, ['waiting'])
  assert.equal(engine.pause(created.id).status, 'paused')
  await new Promise((resolve) => setTimeout(resolve, 400))
  assert.equal(engine.instance(created.id)?.status, 'paused')
  engine.resume(created.id)
  assert.equal((await until(engine, created.id, ['complete'])).output, 2)

  const restarted = engine.restart(created.id)
  assert.equal(restarted.status === 'queued' || restarted.status === 'running', true)
  await until(engine, created.id, ['waiting'])
  assert.equal(engine.terminate(created.id).status, 'terminated')
  assert.throws(() => engine.sendEvent(created.id, { type: 'x' }), /already ended/)
})

test('saving checks the script and keeps versions', async () => {
  const { engine } = setup()
  await assert.rejects(
    engine.saveWorkflow({ name: 'empty', language: 'js', source: 'export const x = 1' }),
    /exports no workflow/
  )
  await assert.rejects(
    engine.saveWorkflow({ name: 'bad-ts', language: 'ts', source: 'export class {' }),
    /does not compile/
  )
  await assert.rejects(
    engine.saveWorkflow({ name: 'Bad Name', language: 'js', source: 'x' }),
    /lowercase/
  )
  const v1 = await engine.saveWorkflow({
    name: 'answer',
    description: 'first',
    language: 'js',
    source: `import { WorkflowEntrypoint } from 'owlto:workflows'
export class A extends WorkflowEntrypoint { async run() { return 1 } }`
  })
  assert.equal(v1.version, 1)
  const first = engine.create('answer')
  const v2 = await engine.saveWorkflow({
    name: 'answer',
    description: 'second',
    language: 'js',
    source: `import { WorkflowEntrypoint } from 'owlto:workflows'
export class A extends WorkflowEntrypoint { async run() { return 2 } }`
  })
  assert.equal(v2.version, 2)
  const second = engine.create('answer')
  assert.equal(first.version, 1)
  assert.equal((await until(engine, first.id, ['complete'])).output, 1)
  assert.equal((await until(engine, second.id, ['complete'])).output, 2)
  assert.deepEqual(
    engine.listWorkflows().map((w) => [w.name, w.version, w.description]),
    [['answer', 2, 'second']]
  )
  assert.throws(() => engine.create('answer', { id: first.id }), /already exists/)
  engine.deleteWorkflow('answer')
  assert.equal(engine.instance(first.id), null)
})

test('console output becomes the instance log', async () => {
  const { engine } = setup()
  await engine.saveWorkflow({
    name: 'loud',
    language: 'js',
    source: `import { WorkflowEntrypoint } from 'owlto:workflows'
export class Loud extends WorkflowEntrypoint {
  async run(event, step) {
    await step.do('say', () => { console.log('hello %s', 'log'); console.error('oops') })
    return 'ok'
  }
}`
  })
  const created = engine.create('loud')
  await until(engine, created.id, ['complete'])
  assert.deepEqual(
    engine.detail(created.id)?.logs.map((l) => [l.level, l.text]),
    [
      ['info', 'hello log'],
      ['error', 'oops']
    ]
  )
})

test('a script asks agents inside steps, and their answers replay instead of asking again', async () => {
  const asked: { agent: string; prompt: string; schema: unknown; model: string | null }[] = []
  const { engine } = setup({
    inlineWaitMs: 0,
    agents: async (request) => {
      asked.push({
        agent: request.agent,
        prompt: request.prompt,
        schema: request.outputSchema,
        model: request.model
      })
      if (request.agent === 'codex') throw new Error('Codex is not connected in Owlto.')
      return request.outputSchema ? { label: 'bug', score: 0.9 } : `summary of ${request.prompt}`
    }
  })
  await engine.saveWorkflow({
    name: 'triage',
    language: 'ts',
    source: `
import { WorkflowEntrypoint, claude, grok, codex } from 'owlto:workflows'
export class Triage extends WorkflowEntrypoint {
  async run(event, step) {
    const summary = await step.do('summarize', () => claude({ prompt: event.payload.text }))
    const label = await step.do('label', () =>
      grok<{ label: string; score: number }>({
        prompt: summary,
        model: 'grok-4',
        outputSchema: { type: 'object', properties: { label: { type: 'string' }, score: { type: 'number' } } }
      })
    )
    await step.sleep('nap', 200)
    let failed = ''
    try {
      await step.do('codex', { retries: { limit: 0, delay: 0 } }, () => codex({ prompt: 'hi' }))
    } catch (error) {
      failed = error.message
    }
    let outside = ''
    try {
      await claude({ prompt: 'not in a step' })
    } catch (error) {
      outside = error.name
    }
    return { summary, label, failed, outside }
  }
}`
  })
  const created = engine.create('triage', { params: { text: 'crash log' } })
  const done = await until(engine, created.id, ['complete'])
  assert.deepEqual(done.output, {
    summary: 'summary of crash log',
    label: { label: 'bug', score: 0.9 },
    failed: 'Codex is not connected in Owlto.',
    outside: 'NonRetryableError'
  })
  // The sleep replayed run() from the top; the stored answers were not asked again.
  assert.equal(done.runs, 2)
  assert.deepEqual(
    asked.map((a) => [a.agent, a.model, a.schema === null]),
    [
      ['claude', null, true],
      ['grok', 'grok-4', false],
      ['codex', null, true]
    ]
  )
})

test('an agent call is aborted when its run is terminated', async () => {
  let aborted = false
  let asked = false
  const { engine } = setup({
    agents: (_request, signal) =>
      new Promise((_, reject) => {
        asked = true
        signal.addEventListener('abort', () => {
          aborted = true
          reject(new Error('aborted'))
        })
      })
  })
  await engine.saveWorkflow({
    name: 'slow',
    language: 'js',
    source: `import { WorkflowEntrypoint, claude } from 'owlto:workflows'
export class Slow extends WorkflowEntrypoint {
  async run(event, step) {
    return await step.do('ask', () => claude({ prompt: 'take your time' }))
  }
}`
  })
  const created = engine.create('slow', {})
  const started = Date.now()
  // The step's row comes first; the agent call reaches the host a moment later.
  while (!asked) {
    if (Date.now() - started > 10_000) throw new Error('the agent was never asked')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  engine.terminate(created.id)
  await until(engine, created.id, ['terminated'])
  assert.equal(aborted, true)
})

test('zod params are stored as JSON Schema, checked on create, and parsed with defaults', async () => {
  const { engine } = setup()
  await engine.saveWorkflow({
    name: 'typed',
    language: 'ts',
    source: `
import { WorkflowEntrypoint, z } from 'owlto:workflows'

export class Typed extends WorkflowEntrypoint {
  static params = z.object({
    repo: z.string().min(3).describe('owner/name'),
    limit: z.number().int().default(5),
    mode: z.enum(['fast', 'full']).optional()
  })
  async run(event, step) {
    return await step.do('echo', async () => event.payload)
  }
}
`
  })
  const schema = engine.getWorkflow('typed')?.paramsSchema as {
    type: string
    properties: Record<string, { type?: string; default?: unknown; description?: string }>
    required?: string[]
  }
  assert.equal(schema.type, 'object')
  assert.deepEqual(schema.required, ['repo'])
  assert.equal(schema.properties.repo.description, 'owner/name')
  assert.equal(schema.properties.limit.default, 5)
  assert.throws(() => engine.create('typed', { params: { repo: 'x' } }), /repo/)
  assert.throws(() => engine.create('typed', { params: { repo: 'a/b', limit: 'many' } }), /limit/)
  const run = engine.create('typed', { params: { repo: 'a/b' } })
  const done = await until(engine, run.id, ['complete'])
  assert.deepEqual(done.output, { repo: 'a/b', limit: 5 })
})

test('a waitForEvent schema is kept on the waiting step and checks sent events', async () => {
  const { engine } = setup({ inlineWaitMs: 0 })
  await engine.saveWorkflow({
    name: 'approve',
    language: 'js',
    source: `
import { WorkflowEntrypoint } from 'owlto:workflows'
import { z } from 'zod'

export default class Approve extends WorkflowEntrypoint {
  async run(event, step) {
    const answer = await step.waitForEvent('ask', {
      type: 'decision',
      schema: z.object({ ok: z.boolean(), note: z.string().default('') })
    })
    return answer.payload
  }
}
`
  })
  assert.equal(engine.getWorkflow('approve')?.paramsSchema, null)
  const run = engine.create('approve')
  await until(engine, run.id, ['waiting'])
  const [wait] = engine.detail(run.id)?.steps ?? []
  assert.equal(wait.eventType, 'decision')
  assert.deepEqual((wait.inputSchema as { required: string[] }).required, ['ok'])
  assert.throws(() => engine.sendEvent(run.id, { type: 'decision', payload: { ok: 'yes' } }), /ok/)
  engine.sendEvent(run.id, { type: 'decision', payload: { ok: true } })
  const done = await until(engine, run.id, ['complete'])
  assert.deepEqual(done.output, { ok: true, note: '' })
})

test('static params that are not a zod schema are refused on save', async () => {
  const { engine } = setup()
  await assert.rejects(
    engine.saveWorkflow({
      name: 'bad',
      language: 'js',
      source: `import { WorkflowEntrypoint } from 'owlto:workflows'
export default class Bad extends WorkflowEntrypoint {
  static params = { repo: 'string' }
  async run() { return 1 }
}`
    }),
    /zod schema/
  )
})
