import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const {
  AcpRouterEngine,
  RouterToolServer,
  cursorAgent,
  routerToolName,
  routerTools
} = require('../../out/main/app/runtime.js')
const fixture = fileURLToPath(new URL('../fixtures/cursor/mock-cursor-agent.cjs', import.meta.url))
chmodSync(fixture, 0o755)

function frames(project) {
  return readFileSync(join(project, '.mock-acp-log.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
}

function setup(t, { http = true } = {}) {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-acp-router-')))
  if (http) writeFileSync(join(project, '.mock-acp-http'), '')
  const listed = []
  const tools = routerTools({
    dispatchTask: async () => ({ workerId: 'w_1' }),
    messageWorker: async () => ({}),
    stopWorker: async () => ({}),
    listWorkers: (input) => {
      listed.push(input)
      return { workers: [] }
    },
    recall: () => ({})
  })
  const server = new RouterToolServer()
  const engine = new AcpRouterEngine({
    agent: cursorAgent,
    executable: fixture,
    cwd: project,
    model: null,
    instructions: 'ROUTER RULES',
    promptVersion: 7,
    customInstructions: null,
    toolsEndpoint: server.serve('router-1', tools),
    toolNames: tools.map((tool) => tool.name),
    state: () => 'No workers.'
  })
  t.after(() => {
    server.close()
    rmSync(project, { recursive: true, force: true })
  })
  return { project, engine, listed }
}

function recorder() {
  const items = new Map()
  const usage = []
  const titles = []
  return {
    items,
    usage,
    titles,
    sink: {
      item: (item) => items.set(item.id, item),
      usage: (u) => usage.push(u),
      title: (title) => titles.push(title)
    }
  }
}

test('routerToolName finds a Router tool in the titles agents give MCP calls', () => {
  const names = ['dispatch_task', 'list_workers', 'recall']
  assert.equal(routerToolName({ title: 'dispatch_task' }, names), 'dispatch_task')
  assert.equal(routerToolName({ title: 'owlto-list_workers' }, names), 'list_workers')
  assert.equal(routerToolName({ title: 'MCP: owlto / recall' }, names), 'recall')
  assert.equal(routerToolName({ title: 'Edit app.ts' }, names), null)
  assert.equal(routerToolName({ title: 'redispatch_tasks' }, names), null, 'whole names only')
})

test('Cursor runs a Router batch through the loopback Router tools', async (t) => {
  const { project, engine, listed } = setup(t)
  const first = recorder()
  const outcome = await engine.run(
    { batchId: 'b1', text: 'route the batch', attachments: [], native: null },
    first.sink
  )
  assert.equal(outcome.status, 'completed')
  assert.equal(outcome.error, null)
  assert.deepEqual(outcome.native, {
    engine: 'cursor',
    sessionId: 'cursor-session-1',
    promptVersion: 7
  })
  assert.deepEqual(listed, [{ status: 'running' }])

  const log = frames(project)
  const created = log.find((entry) => entry.frame?.method === 'session/new').frame.params
  assert.deepEqual(
    created.mcpServers.map((s) => [s.type, s.name]),
    [['http', 'owlto']]
  )
  assert.match(created.mcpServers[0].url, /^http:\/\/127\.0\.0\.1:\d+\/mcp\/[0-9a-f]{48}$/)
  const prompt = log.find((entry) => entry.frame?.method === 'session/prompt').frame.params
  assert.match(prompt.prompt[0].text, /^ROUTER RULES\n\n---\n\nroute the batch$/)
  const { router } = log.find((entry) => entry.router)
  assert.deepEqual(router.edit, { outcome: 'selected', optionId: 'reject-once' })
  assert.deepEqual(router.tool, { outcome: 'selected', optionId: 'allow-once' })
  assert.ok(router.tools.includes('dispatch_task'))

  const items = [...first.items.values()]
  assert.deepEqual(
    items.map((i) => [i.id, i.kind, i.status, i.text]),
    [
      ['b1:call_edit', 'tool', 'failed', 'Edit app.ts'],
      ['b1:call_tool', 'tool', 'completed', 'list_workers'],
      [items[2].id, 'assistant', 'completed', 'No workers are busy.']
    ],
    'thoughts stay out of the thread; Router tools show their own name'
  )
  assert.equal(items[1].detail, '{"status":"running"}')
  assert.deepEqual(first.titles, ['Route the batch'], 'the session title goes to the sink')
  assert.ok(items.every((i) => i.turnId === 'b1'))
  assert.deepEqual(first.usage, [
    {
      model: null,
      input: 100,
      output: 30,
      cacheRead: 20,
      cacheWrite: 0,
      reasoning: 0,
      costUsd: null
    }
  ])

  // The next batch loads the session, which already has the instructions.
  const second = recorder()
  const next = await engine.run(
    { batchId: 'b2', text: 'hello again', attachments: [], native: outcome.native },
    second.sink
  )
  assert.equal(next.status, 'completed')
  assert.equal(next.native.sessionId, 'cursor-session-1')
  const later = frames(project)
  assert.ok(later.some((entry) => entry.frame?.method === 'session/load'))
  const prompts = later.filter((entry) => entry.frame?.method === 'session/prompt')
  assert.equal(prompts[1].frame.params.prompt[0].text, 'hello again')
  assert.ok(
    ![...second.items.values()].some((i) => i.text === 'replayed'),
    'the replayed history is not shown again'
  )
})

test('a session the agent lost starts over with the instructions and the worker summary', async (t) => {
  const { project, engine } = setup(t)
  const run = recorder()
  const outcome = await engine.run(
    {
      batchId: 'b1',
      text: 'hello',
      attachments: [],
      native: { engine: 'cursor', sessionId: 'missing', promptVersion: 7 }
    },
    run.sink
  )
  assert.equal(outcome.status, 'completed')
  assert.equal(outcome.native.sessionId, 'cursor-session-1')
  const prompt = frames(project).find((entry) => entry.frame?.method === 'session/prompt')
  assert.match(
    prompt.frame.params.prompt[0].text,
    /^ROUTER RULES\n\n---\n\nEarlier Router history is not available\. Current workers:\nNo workers\.\n\nhello$/
  )
})

test('a Router engine that takes no HTTP MCP servers fails with a reason', async (t) => {
  const { engine } = setup(t, { http: false })
  const run = recorder()
  const outcome = await engine.run(
    { batchId: 'b1', text: 'hello', attachments: [], native: null },
    run.sink
  )
  assert.equal(outcome.status, 'failed')
  assert.match(outcome.error.message, /does not accept MCP servers over HTTP/)
  assert.equal(outcome.native.engine, 'cursor')
})
