import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  openNodeSqlite,
  routerWorkflowTools,
  WorkflowService,
  workerWorkflowTools
} from '../dist/testing.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const runnerEntry = resolve(here, '../dist/workflow-runner.mjs')

const SCRIPT = `import { WorkflowEntrypoint } from 'owlto:workflows'
type Params = { a: number; b: number }
export class Add extends WorkflowEntrypoint<{}, Params> {
  async run(event, step) {
    const sum: number = await step.do('add', () => event.payload.a + event.payload.b)
    const reply = await step.waitForEvent<{ times: number }>('scale', { type: 'scale', timeout: '1 minute' })
    console.log('scaling by %d', reply.payload.times)
    return { sum, scaled: sum * reply.payload.times }
  }
}
`

const parse = async (tool, input) => {
  const result = await tool.call(input)
  assert.equal(result.ok, true, result.text)
  return JSON.parse(result.text)
}

test('agents save, run and steer a workflow kept in its own database', async (t) => {
  const dataRoot = mkdtempSync(join(tmpdir(), 'owlto-workflows-'))
  const finished = []
  const service = new WorkflowService({
    dataRoot,
    runnerEntry,
    openDatabase: openNodeSqlite,
    finished: (owner, run) => finished.push({ owner, run })
  })
  service.start()
  t.after(() => {
    service.close()
    rmSync(dataRoot, { recursive: true, force: true })
  })
  assert.equal(existsSync(join(dataRoot, 'workflows', 'workflows.db')), true)
  assert.equal(existsSync(join(dataRoot, 'owlto.db')), false)

  const worker = Object.fromEntries(
    workerWorkflowTools(service, { threadId: 'thread-1', workerId: 'w1' }).map((tool) => [
      tool.name,
      tool
    ])
  )
  const file = join(dataRoot, 'add.ts')
  writeFileSync(file, SCRIPT)
  const saved = await parse(worker.save_workflow, {
    name: 'add',
    description: 'Adds a and b, then waits for a scale event.',
    file
  })
  assert.deepEqual(
    [saved.saved.name, saved.saved.version, saved.saved.className],
    ['add', 1, 'Add']
  )
  const broken = await worker.save_workflow.call({
    name: 'broken',
    description: 'x',
    source: 'export const x = 1'
  })
  assert.equal(broken.ok, false)
  assert.match(broken.text, /exports no workflow/)

  const started = await parse(worker.run_workflow, { name: 'add', params: { a: 2, b: 3 } })
  const runId = started.run.runId
  const router = Object.fromEntries(
    routerWorkflowTools(service, 'thread-1').map((tool) => [tool.name, tool])
  )
  assert.deepEqual(
    routerWorkflowTools(service, 'thread-1').map((tool) => tool.name),
    ['control_workflow_run', 'list_workflows', 'read_workflow', 'run_workflow', 'workflow_runs']
  )
  for (;;) {
    const listed = JSON.parse(await router.workflow_runs.execute({}))
    assert.equal(listed.runs.length, 1)
    if (listed.runs[0].status === 'waiting') break
    await new Promise((done) => setTimeout(done, 20))
  }
  await router.control_workflow_run.execute({
    runId,
    action: 'send_event',
    eventType: 'scale',
    payload: { times: 10 }
  })
  for (let i = 0; !finished.length; i++) {
    assert.ok(i < 500, 'the run did not finish')
    await new Promise((done) => setTimeout(done, 20))
  }
  assert.deepEqual(finished[0].owner, { threadId: 'thread-1', workerId: 'w1' })
  assert.deepEqual(finished[0].run.output, { sum: 5, scaled: 50 })
  const detail = await parse(worker.workflow_runs, { runId })
  assert.equal(detail.run.status, 'complete')
  assert.deepEqual(detail.run.log, ['scaling by 10'])
  assert.deepEqual(
    detail.run.steps.map((s) => [s.type, s.name, s.status]),
    [
      ['do', 'add', 'complete'],
      ['waitForEvent', 'scale', 'complete']
    ]
  )
  assert.deepEqual(JSON.parse(await router.workflow_runs.execute({})).runs.length, 1)
  const other = JSON.parse(await routerWorkflowTools(service, 'thread-2')[4].execute({}))
  assert.deepEqual(other.runs, [])
})
