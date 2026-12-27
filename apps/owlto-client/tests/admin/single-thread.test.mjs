import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { applyFleetEvent, fromSnapshot } from '../../src/renderer/src/remote/fleet-threads.ts'
import { harness, scriptedEngine, waitFor } from '../fixtures/router-harness.mjs'

const require = createRequire(import.meta.url)
const {
  InboxRouter,
  parseDecision,
  parseSummary,
  renderCurrent
} = require('../../out/main/app/runtime.js')

const singleThread = {
  features: { memoryPage: false, notes: true, miniapps: true, hideThreads: false }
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

test('General writes no AI titles', async () => {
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
  const setupReply = '{"action":"instructions","instructions":" Rules ","reply":" Saved "}'
  assert.equal(parseDecision(setupReply, ids), null, 'only a channel being set up may save')
  assert.deepEqual(parseDecision(setupReply, ids, true), {
    action: 'instructions',
    instructions: 'Rules',
    reply: 'Saved'
  })
})

test('the router is told which thread the user last wrote in', () => {
  const thread = (id, lastUserAt) => ({
    id,
    title: `Thread ${id}`,
    updatedAt: '2026-12-18T10:00:00.000Z',
    status: 'idle',
    origin: 'user',
    projects: [],
    workers: [],
    lastUser: lastUserAt ? 'hi' : null,
    lastUserAt,
    lastReply: null
  })
  const now = new Date('2026-12-18T10:30:00.000Z')
  // A background reply can make another thread newer; the user's own last message decides.
  const threads = [
    thread('a', '2026-12-18T09:00:00.000Z'),
    thread('b', '2026-12-18T10:25:00.000Z'),
    thread('c', null)
  ]
  assert.equal(
    renderCurrent(threads, now),
    'thread b: Thread b; the user last wrote there 5 min ago'
  )
  assert.equal(renderCurrent([thread('c', null)], now), '(none)')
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
    assert.match(prompts[0], /## Current thread\n\(none\)/)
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

/** The main inbox's fake router, with one more fake router per channel. */
function withChannels(setup, channelDecisions = []) {
  const channels = new Map()
  setup.inboxRouter.channel = (id) => {
    if (!channels.has(id)) channels.set(id, fakeInboxRouter(channelDecisions))
    return channels.get(id)
  }
  return channels
}

async function writeTo(service, inboxId, text) {
  await service.send({ routerId: inboxId, commandId: crypto.randomUUID(), text })
  await waitFor(
    () => service.snapshot().routers.find((r) => r.id === inboxId).status === 'idle',
    'routing'
  )
}

test('a new channel is set up by its message router, without a work thread', async () => {
  const setup = single([])
  const { service, engine } = setup
  const channels = withChannels(setup, [
    { action: 'instructions', instructions: 'Weekly PR summary.', reply: 'Saved.' },
    { action: 'new' }
  ])
  const channel = service.createChannel({ name: 'Weekly report', greeting: 'What for?' })
  assert.equal(channel.inbox, true)
  assert.deepEqual(channel.channel, { name: 'Weekly report', instructions: null })
  assert.notEqual(service.inbox().id, channel.id, 'the main inbox is not the channel')
  assert.deepEqual(
    service.items(channel.id).map((entry) => [entry.item.kind, entry.item.text]),
    [['assistant', 'What for?']],
    'the greeting shows at once, without a model call'
  )

  await writeTo(service, channel.id, 'Summarize my PRs every Friday')
  const router = channels.get(channel.id)
  assert.equal(router.asked[0].channel.instructions, null, 'the router knows it is setting up')
  const saved = service.snapshot().routers.find((r) => r.id === channel.id)
  assert.equal(saved.channel.instructions, 'Weekly PR summary.')
  assert.equal(service.items(channel.id).at(-1).item.text, 'Saved.')
  assert.equal(
    service.snapshot().routers.some((r) => r.channelId === channel.id),
    false,
    'setting up starts no thread'
  )
  assert.equal(engine.runs.length, 0)

  // Work then goes to the channel's threads, whose Routers read the instructions.
  engine.onRun = async (_input, tools) => {
    const update = tools.find((t) => t.name === 'update_channel_instructions')
    await update.execute({ instructions: 'Weekly PR summary, grouped by area.' })
    engine.onRun = null
  }
  await writeTo(service, channel.id, 'Fix the Safari export button')
  const thread = service.snapshot().routers.find((r) => r.channelId === channel.id)
  assert.ok(thread)
  await waitFor(() => engine.runs.length === 1, 'the thread runs')
  assert.match(engine.runs[0].text, /Weekly PR summary\./)
  await waitFor(
    () =>
      service.snapshot().routers.find((r) => r.id === channel.id).channel.instructions ===
      'Weekly PR summary, grouped by area.',
    'the Router updates them'
  )
  await waitFor(
    () => service.snapshot().routers.find((r) => r.id === thread.id).status === 'idle',
    'idle'
  )
  await service.send({ routerId: thread.id, commandId: crypto.randomUUID(), text: 'thanks' })
  await waitFor(() => engine.runs.length === 2, 'second batch')
  assert.doesNotMatch(engine.runs[1].text, /<channel/, 'its own update is not repeated')
  service.close()
})

test('a task in a new channel goes to work and leaves the instructions empty', async () => {
  const setup = single([])
  const { service, engine } = setup
  withChannels(setup, [{ action: 'new' }])
  const channel = service.createChannel({ name: 'Scratch', greeting: 'What for?' })
  await writeTo(service, channel.id, 'Fix the Safari export button')
  await waitFor(() => engine.runs.length === 1, 'the thread runs')
  assert.equal(
    service.snapshot().routers.find((r) => r.id === channel.id).channel.instructions,
    null
  )
  assert.match(engine.runs[0].text, /no instructions yet/)
  service.close()
})

test('channel messages go to its own threads, with its instructions', async () => {
  const setup = single([])
  const { service, engine, write } = setup
  withChannels(setup, [{ action: 'new' }])
  await write('main conversation work')
  const mainThread = service.snapshot().routers.find((r) => !r.inbox && r.itemCount)
  const channel = service.createChannel({ name: 'Docs', greeting: 'Hi' })
  await waitFor(() => engine.runs.length === 1, 'main batch')
  service.updateChannel({ routerId: channel.id, instructions: 'Docs only, in English.' })
  await writeTo(service, channel.id, 'Rewrite the README intro')
  const threads = service
    .snapshot()
    .routers.filter((r) => r.channelId === channel.id && r.itemCount)
  const fresh = threads.find((r) =>
    userItems(service, r.id).some((i) => i.text.startsWith('Rewrite'))
  )
  assert.ok(fresh, 'the router started a new thread in the channel')
  assert.notEqual(fresh.id, mainThread.id)
  await waitFor(() => engine.runs.length === 2, 'the channel thread runs')
  assert.match(engine.runs[1].text, /Docs only, in English\./)
  assert.equal(mainThread.channelId, null)
  service.close()
})

test('the main thread sees the channels and sends work to one', async () => {
  const setup = single([])
  const { service, engine, write } = setup
  withChannels(setup)
  const channel = service.createChannel({ name: 'Docs', greeting: 'Hi' })
  service.updateChannel({ routerId: channel.id, instructions: 'Docs only, in English.' })
  engine.onRun = async (_input, tools) => {
    engine.onRun = null
    assert.equal(
      tools.some((t) => t.name === 'update_channel_instructions'),
      false
    )
    const read = await tools.find((t) => t.name === 'read_channel').execute({ channel: 'Docs' })
    assert.match(JSON.stringify(read), /Docs only, in English\./)
    await tools
      .find((t) => t.name === 'send_to_channel')
      .execute({ channel: '#docs', text: 'Rewrite the README intro' })
  }
  await write('Ask the docs channel to rewrite the README intro')
  await waitFor(() => engine.runs.length === 2, 'the channel thread runs')
  assert.match(engine.runs[0].text, new RegExp(`- #Docs · ${channel.id}\n`))
  assert.doesNotMatch(engine.runs[0].text, /Docs only/, 'instructions come from read_channel')
  const main = service.snapshot().routers.find((r) => !r.inbox && !r.channelId && r.itemCount)
  const thread = service.snapshot().routers.find((r) => r.channelId === channel.id)
  assert.ok(thread, 'a thread in the channel took it')
  assert.match(engine.runs[1].text, /main thread's Router/)
  assert.match(engine.runs[1].text, /Rewrite the README intro/)
  assert.match(engine.runs[1].text, /Docs only, in English\./)
  assert.doesNotMatch(engine.runs[1].text, /Channels \(/, 'a channel thread gets no channel list')
  const shown = service.items(thread.id).find((entry) => entry.item.kind === 'forward').item
  assert.deepEqual(shown.forward.routerId, main.id, 'it shows as sent from the main thread')
  assert.equal(
    service.items(channel.id).find((entry) => entry.item.kind === 'forward').item.mirror,
    true
  )

  // A channel made while the main thread is open reaches its next batch.
  const ops = service.createChannel({ name: 'Ops', greeting: 'Hi' })
  await waitFor(
    () => service.snapshot().routers.find((r) => r.id === main.id).status === 'idle',
    'idle'
  )
  await write('and the deploy script?')
  await waitFor(() => engine.runs.length === 3, 'the main thread runs again')
  assert.match(engine.runs[2].text, new RegExp(`- #Ops · ${ops.id}`))
  service.close()
})

test('the merged list keeps channels and the main conversation apart', () => {
  const { mergedThreads, channelsOf } = require('../../out/main/app/runtime.js')
  const base = {
    deviceId: 'd',
    itemCount: 1,
    archivedAt: null,
    createdAt: '2026-12-17T00:00:00Z',
    updatedAt: '2026-12-17T00:00:00Z'
  }
  const main = { ...base, id: 'main', inbox: true, channel: null, channelId: null }
  const docs = {
    ...base,
    id: 'docs',
    inbox: true,
    channel: { name: 'Docs', instructions: null },
    channelId: null
  }
  const a = { ...base, id: 'a', inbox: false, channel: null, channelId: null }
  const b = { ...base, id: 'b', inbox: false, channel: null, channelId: 'docs' }
  const routers = [main, docs, a, b]
  assert.deepEqual(
    mergedThreads(routers, main, 10).threads.map((r) => r.id),
    ['main', 'a']
  )
  assert.deepEqual(
    mergedThreads(routers, docs, 10).threads.map((r) => r.id),
    ['docs', 'b']
  )
  assert.deepEqual(
    channelsOf(routers).map((r) => r.id),
    ['docs']
  )
})

test('deleting a channel removes its threads too, and waits while one works', async () => {
  const setup = single([])
  const { service, engine } = setup
  withChannels(setup)
  engine.hold = true
  const channel = service.createChannel({ name: 'Scratch', greeting: 'Hi' })
  void writeTo(service, channel.id, 'try things here')
  await waitFor(() => engine.runs.length === 1, 'setup batch')
  assert.throws(() => service.deleteThread(channel.id), /still working/)
  engine.release()
  const first = service.snapshot().routers.find((r) => r.channelId === channel.id)
  await waitFor(
    () => service.snapshot().routers.find((r) => r.id === first.id).status === 'idle',
    'idle'
  )
  service.deleteThread(channel.id)
  const left = service.snapshot().routers
  assert.equal(
    left.some((r) => r.id === channel.id || r.channelId === channel.id),
    false
  )
  assert.ok(service.inbox(), 'the main inbox stays')
  service.close()
})

test('deleteChannel, which paired devices use, refuses any thread that is not a channel', () => {
  const setup = single([])
  const { service } = setup
  withChannels(setup)
  const inbox = service.inbox()
  assert.throws(() => service.deleteChannel(inbox.id), /not a channel/)
  const channel = service.createChannel({ name: 'Scratch', greeting: 'Hi' })
  service.deleteChannel(channel.id)
  assert.equal(
    service.snapshot().routers.some((r) => r.id === channel.id),
    false
  )
  assert.ok(
    service.snapshot().routers.some((r) => r.id === inbox.id),
    'the main inbox stays'
  )
  service.close()
})

test('archiving a channel archives its threads, and unarchiving brings them back', async () => {
  const setup = single([])
  const { service, engine } = setup
  withChannels(setup, [{ action: 'new' }, { action: 'new' }])
  const channel = service.createChannel({ name: 'Docs', greeting: 'Hi' })
  await writeTo(service, channel.id, 'Rewrite the README intro')
  await writeTo(service, channel.id, 'Fix the docs links')
  await waitFor(() => engine.runs.length === 2, 'both threads ran')
  const [kept, own] = service.snapshot().routers.filter((r) => r.channelId === channel.id)
  service.archive({ routerId: own.id, archived: true })
  const ownAt = service.snapshot().routers.find((r) => r.id === own.id).archivedAt
  // A thread is told apart from its channel by archive time, so let the clock move.
  await new Promise((done) => setTimeout(done, 5))
  service.archive({ routerId: channel.id, archived: true })
  const at = (id) => service.snapshot().routers.find((r) => r.id === id).archivedAt
  assert.ok(at(channel.id))
  assert.equal(at(kept.id), at(channel.id), 'its threads go with it')
  assert.equal(at(own.id), ownAt, 'one archived before keeps its own time')
  service.archive({ routerId: channel.id, archived: false })
  assert.equal(at(channel.id), null)
  assert.equal(at(kept.id), null, 'the threads it took come back')
  assert.equal(at(own.id), ownAt, 'the one archived on its own stays archived')
  service.close()
})

test('a paired device lists its threads the way it does', () => {
  const empty = { routers: [], workers: [], projects: [] }
  // A host from before General only has threads.
  assert.equal(fromSnapshot(empty).singleThread, false)
  assert.equal(fromSnapshot(empty).hideThreads, false)
  const merged = fromSnapshot({ ...empty, singleThread: true, hideThreads: false })
  assert.equal(merged.singleThread, true)
  // The device hides its Threads: other Macs stop listing them.
  const hidden = applyFleetEvent(merged, {
    type: 'conversation-mode',
    singleThread: true,
    hideThreads: true
  })
  assert.equal(hidden.hideThreads, true)
  // The same state again changes nothing.
  assert.equal(
    applyFleetEvent(hidden, { type: 'conversation-mode', singleThread: true, hideThreads: true }),
    hidden
  )
  // An older host sends only its mode.
  const old = applyFleetEvent(merged, { type: 'conversation-mode', singleThread: false })
  assert.equal(old.singleThread, false)
  assert.equal(old.hideThreads, false)
})

test("the user's own threads stay out of General and its message router", async () => {
  const { service, inbox, inboxRouter, write } = single([])
  const own = service.createThread({ projectId: null, manual: true })
  await service.send({ routerId: own.id, commandId: crypto.randomUUID(), text: 'my own task' })
  await waitFor(() => service.snapshot().routers.find((r) => r.id === own.id).itemCount > 0, 'own')
  // Its first message reaches its own Router, not the message router.
  assert.equal(inboxRouter.asked.length, 0)
  await write('something for General')
  const routers = service.snapshot().routers
  const placed = routers.find((r) => !r.inbox && !r.manual && r.itemCount)
  assert.ok(placed, 'General starts a thread of its own')
  assert.notEqual(placed.id, own.id)
  await write('more for General')
  for (const request of inboxRouter.asked)
    assert.ok(!request.threads.some((t) => t.id === own.id), 'the router never sees it')
  const { mergedThreads, isOwnThread } = require('../../out/main/app/runtime.js')
  const listed = mergedThreads(service.snapshot().routers, inbox, 10).threads.map((r) => r.id)
  assert.ok(!listed.includes(own.id), 'the merged list leaves it out')
  const ownNow = service.snapshot().routers.find((r) => r.id === own.id)
  assert.equal(isOwnThread(ownNow), true)
  assert.equal(isOwnThread(placed), false)
  // A host from before General lists only threads: every thread outside channels is the user's.
  assert.equal(isOwnThread(placed, false), true)
  service.close()
})

test('a Mac that listed threads keeps them in Threads when the modes merge', () => {
  const {
    legacyThreadMode,
    migrateThreadMode,
    settingsSchema
  } = require('../../out/main/app/runtime.js')
  const plain = {
    features: { memoryPage: false, notes: true, miniapps: true, singleThread: false }
  }
  const single = { features: { ...plain.features, singleThread: true } }
  assert.equal(legacyThreadMode(plain), false)
  assert.equal(legacyThreadMode(single), true)
  // A row from before features existed listed threads.
  assert.equal(legacyThreadMode({ theme: 'dark' }), false)
  assert.equal(legacyThreadMode({ features: { hideThreads: false } }), null)
  assert.equal(legacyThreadMode(null), null)
  // Single-thread Macs keep their look: Threads hidden.
  assert.equal(migrateThreadMode(single).features.hideThreads, true)
  assert.equal(migrateThreadMode(plain).features.hideThreads, false)
  const features = settingsSchema.shape.features.parse(migrateThreadMode(single).features)
  assert.equal('singleThread' in features, false, 'saving drops the old mode')

  const { service } = harness([], { projectId: null, host: { settings: singleThread } })
  const listed = service.createThread({ projectId: null })
  service.attachInbox(fakeInboxRouter([]))
  const inbox = service.inbox()
  service.markThreadsManual()
  const after = (id) => service.snapshot().routers.find((r) => r.id === id)
  assert.equal(after(listed.id).manual, true, 'its threads go to Threads')
  assert.equal(after(inbox.id).manual, false, 'General stays General')
  service.close()
})

test('a guide left on the thread mode step goes on to projects', () => {
  const { guideSchema } = require('../../out/main/app/runtime.js')
  assert.equal(guideSchema.parse({ step: 'mode', hidden: false, reviewed: false }).step, 'projects')
})
