import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { applyFleetEvent, fromSnapshot } from '../../src/renderer/src/remote/fleet-threads.ts'
import { harness, scriptedEngine, waitFor } from '../fixtures/router-harness.mjs'

const require = createRequire(import.meta.url)
const { InboxRouter, parseDecision, parseSummary } = require('../../out/main/app/runtime.js')

const singleThread = {
  features: { memoryPage: false, notes: true, miniapps: true, singleThread: true }
}

/** A message router whose decisions the test scripts, keeping what it was asked and logged. */
function fakeInboxRouter(decisions) {
  const asked = []
  const log = []
  let pending = null
  return {
    asked,
    log,
    pending: async () => pending,
    setPending: async (next) => {
      pending = next
    },
    record: async (line) => {
      log.push(line)
    },
    decide: async (request) => {
      asked.push(request)
      const next = decisions.shift()
      return typeof next === 'function' ? next(request) : (next ?? null)
    }
  }
}

function single(decisions) {
  const { engine, factory } = scriptedEngine()
  const setup = harness([], { factory, projectId: null, host: { settings: singleThread } })
  const inboxRouter = fakeInboxRouter(decisions)
  setup.service.attachInbox(inboxRouter)
  const inbox = setup.service.inbox()
  const write = async (text) => {
    const commandId = crypto.randomUUID()
    await setup.service.send({ routerId: inbox.id, commandId, text })
    await waitFor(
      () => setup.service.snapshot().routers.find((r) => r.id === inbox.id).status === 'idle',
      'routing'
    )
    return commandId
  }
  return { ...setup, engine, inbox, inboxRouter, write }
}

const userItems = (service, id) =>
  service
    .items(id)
    .map((entry) => entry.item)
    .filter((item) => item.kind === 'user')

test('the inbox is made once per device and holds no Router', () => {
  const { service, inbox } = single([])
  assert.equal(inbox.inbox, true)
  assert.equal(service.inbox().id, inbox.id)
  service.close()
})

test('a first message starts a new thread; the inbox copy is hidden', async () => {
  const { service, inbox, engine, write, inboxRouter } = single([])
  const id = await write('Fix the Safari export button')
  const threads = service.snapshot().routers.filter((r) => !r.inbox && r.itemCount)
  assert.equal(threads.length, 1, 'one new thread')
  const [thread] = threads
  assert.equal(thread.title, 'Fix the Safari export button')
  assert.deepEqual(
    userItems(service, thread.id).map((i) => [i.id, i.text, i.mirror]),
    [[id, 'Fix the Safari export button', undefined]]
  )
  const copy = userItems(service, inbox.id)[0]
  assert.equal(copy.mirror, true, 'the merged list shows the thread copy only')
  assert.ok(copy.at, 'items carry the time they appeared')
  assert.equal(inboxRouter.asked.length, 0, 'no threads yet: no model call')
  await waitFor(() => engine.runs.length === 1, 'the thread runs its Router')
  assert.match(inboxRouter.log[0], /\(new\)$/)
  service.close()
})

test('a message the router forwards reaches that thread', async () => {
  let first
  const { service, write } = single([() => ({ action: 'forward', threadId: first })])
  await write('Fix the Safari export button')
  first = service.snapshot().routers.find((r) => !r.inbox && r.itemCount).id
  await write('also the PDF one')
  assert.deepEqual(
    userItems(service, first).map((i) => i.text),
    ['Fix the Safari export button', 'also the PDF one']
  )
  service.close()
})

test('a vague message asks first; the answer sends the first message on', async () => {
  let first
  const { service, inbox, write, inboxRouter } = single([
    { action: 'ask', question: 'Which one?', options: ['Safari bug', 'New topic'] },
    () => ({ action: 'forward', threadId: first })
  ])
  await write('Fix the Safari export button')
  first = service.snapshot().routers.find((r) => !r.inbox && r.itemCount).id
  await write('fix it')
  const question = service
    .items(inbox.id)
    .map((entry) => entry.item)
    .find((item) => item.kind === 'assistant')
  assert.equal(question.text, 'Which one?')
  assert.deepEqual(question.choices, ['Safari bug', 'New topic'])
  assert.equal(userItems(service, inbox.id).at(-1).mirror, undefined, 'the question shows')
  assert.equal(userItems(service, first).length, 1, 'nothing delivered yet')
  await write('Safari bug')
  assert.equal(inboxRouter.asked[1].pending.text, 'fix it')
  const delivered = userItems(service, first).at(-1)
  assert.equal(delivered.text, 'fix it', 'a picked answer adds no words')
  assert.equal(delivered.mirror, true, 'the inbox already shows these words')
  assert.equal(await inboxRouter.pending(), null)
  service.close()
})

test('a message to a worker goes to its thread without asking', async () => {
  const { service, write, inboxRouter, inbox, engine } = single([])
  let workerId
  engine.onRun = async (_input, tools) => {
    if (engine.runs.length > 1) return
    const dispatch = tools.find((t) => t.name === 'dispatch_task')
    workerId = JSON.parse(await dispatch.execute({ goal: 'Fix the bug' })).workerId
  }
  await write('start')
  const thread = service.snapshot().routers.find((r) => !r.inbox && r.itemCount)
  const idle = () => service.snapshot().routers.find((r) => r.id === thread.id).status === 'idle'
  await waitFor(() => workerId && idle(), 'dispatched')
  await service.send({
    routerId: inbox.id,
    commandId: crypto.randomUUID(),
    text: 'hi there',
    mentions: [workerId]
  })
  await waitFor(() => userItems(service, thread.id).length === 2, 'delivered')
  assert.equal(inboxRouter.asked.length, 0, 'named workers need no model call')
  service.close()
})

test('without a decision the message stays in a recent thread, else starts one', async () => {
  const { service, write } = single([null])
  await write('first')
  await write('second')
  const threads = service.snapshot().routers.filter((r) => !r.inbox && r.itemCount)
  assert.equal(threads.length, 1, 'a quiet agent keeps the thread in use')
  service.close()
})

test('single-thread mode writes no AI titles', async () => {
  const { service, write } = single([])
  let asked = 0
  service.attachTitles({
    summarize: async () => {
      asked++
      return 'x'
    }
  })
  await write('hello there')
  assert.equal(asked, 0)
  service.close()
})

test('parseDecision accepts only listed threads and trims options', () => {
  const ids = new Set(['a'])
  assert.deepEqual(parseDecision('{"action":"forward","thread":"a"}', ids), {
    action: 'forward',
    threadId: 'a'
  })
  assert.equal(parseDecision('{"action":"forward","thread":"b"}', ids), null)
  assert.equal(parseDecision('sure, thread a', ids), null)
  assert.deepEqual(parseDecision('```json\n{"action":"new"}\n```', ids), { action: 'new' })
  const ask = parseDecision(
    '{"action":"ask","question":" Which? ","options":["x","x"," y ","z","w","v"]}',
    ids
  )
  assert.deepEqual(ask, { action: 'ask', question: 'Which?', options: ['x', 'y', 'z', 'w'] })
  assert.deepEqual(parseSummary('{"summary":" s ","memory":" m "}'), { summary: 's', memory: 'm' })
})

test('the router keeps its log, pending question, and daily notes in its folder', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'owlto-inbox-'))
  const replies = []
  const prompts = []
  const engine = () => ({
    async run(input, sink) {
      prompts.push(input.text)
      sink.item({ id: crypto.randomUUID(), kind: 'assistant', text: replies.shift() })
      return { status: 'completed', error: null, native: null }
    },
    async steer() {
      return 'not_running'
    },
    abort() {}
  })
  let now = new Date(2026, 11, 15, 9, 30)
  const router = new InboxRouter({
    engine,
    summaryEngine: engine,
    settings: () => ({ summarize: true, provider: null, claudeModel: null, codexModel: null }),
    threadEngine: () => 'claude-code',
    folder,
    now: () => now
  })
  try {
    await router.record('"fix it" → t1 (new)')
    assert.equal(
      readFileSync(join(folder, 'log', '2026-12-15.md'), 'utf8'),
      '- 09:30 "fix it" → t1 (new)\n'
    )
    replies.push('{"action":"new"}')
    const decision = await router.decide({ message: 'hi', threads: [], pending: null })
    assert.deepEqual(decision, { action: 'new' })
    assert.match(prompts[0], /Today's routing log\n- 09:30/)
    await router.setPending({ commandId: 'c', text: 't', question: 'q', at: 'x', input: {} })
    assert.equal((await router.pending()).question, 'q')
    await router.setPending(null)
    assert.equal(await router.pending(), null)
    now = new Date(2026, 11, 16, 10, 0)
    replies.push('{"summary":"Worked on t1.","memory":"t1 is the Safari bug."}')
    await router.maintain()
    assert.equal(
      readFileSync(join(folder, 'summaries', '2026-12-15.md'), 'utf8'),
      'Worked on t1.\n'
    )
    assert.equal(readFileSync(join(folder, 'MEMORY.md'), 'utf8'), 't1 is the Safari bug.\n')
    replies.push('{"action":"new"}')
    await router.decide({ message: 'next', threads: [], pending: null })
    assert.match(prompts.at(-1), /### 2026-12-15\nWorked on t1\./)
    assert.match(prompts.at(-1), /t1 is the Safari bug\./)
  } finally {
    router.close()
    rmSync(folder, { recursive: true, force: true })
  }
})

test('a paired device shows its conversation the way it runs it', () => {
  const empty = { routers: [], workers: [], projects: [] }
  // A host from before single-thread mode only has threads.
  assert.equal(fromSnapshot(empty).singleThread, false)
  const single = fromSnapshot({ ...empty, singleThread: true })
  assert.equal(single.singleThread, true)
  // The device turns the mode off: its threads show as threads again.
  const off = applyFleetEvent(single, { type: 'conversation-mode', singleThread: false })
  assert.equal(off.singleThread, false)
  // The same mode again changes nothing.
  assert.equal(applyFleetEvent(off, { type: 'conversation-mode', singleThread: false }), off)
})
