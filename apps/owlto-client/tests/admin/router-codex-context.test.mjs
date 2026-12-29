// What a Router on Codex is told again: its thread keeps what it read, so worker state,
// channel instructions, and memory go only to a Codex thread that has not read them.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CodexRouterServer,
  claudeInit,
  claudeResult,
  defaultEngineFactory,
  fakeClaudeSdk,
  fakeCodex,
  fakeHost,
  fakeMemory,
  harness,
  RouterCredentials,
  waitFor
} from '../fixtures/router-harness.mjs'
import { cipher, memoryRouterStore } from '../fixtures/router-store.mjs'

const STATE = /Current workers:/
const MEMORY = /Memory \(saved by Owlto/
const CHANNEL = /<channel name="Docs">/
const count = (text, pattern) => text.split(pattern).length - 1

/** A Codex app-server that completes every turn; `flags` make it lose threads or refuse turns. */
function codexServer(flags = {}) {
  let threads = 0
  const codex = fakeCodex((method, params, emit) => {
    if (method === 'thread/start')
      return { thread: { id: `${flags.name ?? 'thread'}-${++threads}` } }
    if (method === 'thread/resume') {
      if (flags.lost) throw new Error('no rollout found')
      return {}
    }
    if (method === 'turn/start') {
      if (flags.refuseTurn) {
        flags.refuseTurn = false
        throw new Error('overloaded')
      }
      const { threadId } = params
      const turn = { id: `turn-${crypto.randomUUID()}`, status: 'completed' }
      setTimeout(() => emit({ method: 'turn/completed', params: { threadId, turn } }), 1)
      return { turn: { id: turn.id } }
    }
    return {}
  })
  const turns = () =>
    codex.requests
      .filter((r) => r.method === 'turn/start')
      .map((r) => ({ threadId: r.params.threadId, text: r.params.input[0].text }))
  return { codex, flags, turns, server: new CodexRouterServer(codex.launch) }
}

/** The real service, engine factory, and Codex engine over a scripted app-server. */
function start({ codex, claude = null, store = memoryRouterStore(), host, projectId, manual }) {
  const fake = fakeHost({
    settings: {
      router: { engine: claude ? 'claude-code' : 'codex', model: null, owlto: null },
      features: { memoryPage: false, notes: true, miniapps: true, hideThreads: false },
      ...host
    }
  })
  const factory = defaultEngineFactory({
    credentials: new RouterCredentials(store, cipher),
    claude: {
      sdk: claude,
      connection: () => ({ status: 'ready', executablePath: '/bin/claude' })
    },
    codex: {
      server: codex.server,
      connection: () => ({
        status: 'ready',
        executablePath: '/bin/codex',
        account: { kind: 'chatgpt' }
      })
    }
  })
  const setup = harness([], {
    factory,
    fake,
    store,
    memory: fakeMemory(),
    manual,
    ...(projectId === undefined ? {} : { projectId })
  })
  const { service } = setup
  const router = (id) => service.snapshot().routers.find((r) => r.id === id)
  /** Sends one message and waits for its batch to end. */
  const say = async (id, text) => {
    const done = () => store.batches('delivered').filter((b) => b.routerId === id).length
    const before = done()
    await service.send({ routerId: id, commandId: crypto.randomUUID(), text })
    await waitFor(() => done() > before && router(id).status !== 'running', `batch for ${text}`)
    return router(id)
  }
  return { ...setup, say }
}

/** A thread in the channel "Docs" that already had its first batch. */
async function channelThread(codex) {
  const app = start({ codex, projectId: null })
  const { service } = app
  const place = {
    pending: async () => null,
    setPending: async () => {},
    record: async () => {},
    decide: async () => ({ action: 'new' })
  }
  service.attachInbox({ ...place, channel: () => place })
  const channel = service.createChannel({ name: 'Docs', greeting: 'Hi' })
  service.updateChannel({ routerId: channel.id, instructions: 'Docs only, in English.' })
  await service.send({ routerId: channel.id, commandId: crypto.randomUUID(), text: 'First' })
  const threadIn = () =>
    service.snapshot().routers.find((r) => r.channelId === channel.id && r.itemCount)
  await waitFor(() => codex.turns().length === 1 && threadIn()?.status === 'idle', 'first batch')
  return { ...app, channel, id: threadIn().id }
}

test('a Codex Router thread reads state, channel instructions, and memory once', async () => {
  const codex = codexServer()
  const app = await channelThread(codex)
  const { id, channel, service, say, store } = app
  const [first] = codex.turns()
  assert.match(first.text, CHANNEL)
  assert.match(first.text, MEMORY)
  await say(id, 'Second')
  await say(id, 'Third')
  assert.deepEqual(
    codex.turns().slice(1),
    [
      { threadId: 'thread-1', text: 'Second' },
      { threadId: 'thread-1', text: 'Third' }
    ],
    'unchanged context is not repeated'
  )

  // Only what changed goes again, once.
  service.updateChannel({ routerId: channel.id, instructions: 'Docs only, in French.' })
  await say(id, 'Fourth')
  const changed = codex.turns()[3].text
  assert.match(changed, /Docs only, in French\./)
  assert.doesNotMatch(changed, STATE)
  assert.doesNotMatch(changed, MEMORY)
  await say(id, 'Fifth')
  assert.equal(codex.turns()[4].text, 'Fifth')
  service.close()
  codex.server.close()

  // After an app restart the same thread is resumed, so it still knows them.
  const restarted = codexServer()
  const again = start({ codex: restarted, store, projectId: null })
  await again.say(id, 'Sixth')
  assert.equal(restarted.codex.requests.filter((r) => r.method === 'thread/resume').length, 1)
  assert.deepEqual(restarted.turns(), [{ threadId: 'thread-1', text: 'Sixth' }])
  again.service.close()
  restarted.server.close()
})

test('a Codex thread that was lost starts over with everything it had read', async () => {
  const codex = codexServer()
  const { id, service, store } = await channelThread(codex)
  service.close()
  codex.server.close()
  const restarted = codexServer({ lost: true, name: 'new' })
  const again = start({ codex: restarted, store, projectId: null })
  await again.say(id, 'Second')
  const [turn] = restarted.turns()
  assert.equal(turn.threadId, 'new-1')
  assert.match(turn.text, /^Earlier Router history is not available\. Current workers:/)
  assert.match(turn.text, /Docs only, in English\./)
  assert.match(turn.text, /Projects:\n- demo · p1/)
  for (const part of [STATE, CHANNEL, MEMORY]) assert.equal(count(turn.text, part), 1)
  assert.match(turn.text, /\n\nSecond$/)
  await again.say(id, 'Third')
  assert.deepEqual(restarted.turns()[1], { threadId: 'new-1', text: 'Third' })
  again.service.close()
  restarted.server.close()
})

test('new Router instructions start a Codex thread that gets the context once', async () => {
  const codex = codexServer()
  const { id, service, settings, say } = await channelThread(codex)
  for (const instructions of ['Route my way.', null]) {
    settings.router = { ...settings.router, instructions }
    service.settingsChanged()
    const from = codex.turns().length
    await say(id, 'Changed')
    await say(id, 'Same')
    const [changed, same] = codex.turns().slice(from)
    for (const part of [STATE, CHANNEL, MEMORY]) assert.equal(count(changed.text, part), 1)
    assert.deepEqual(same, { threadId: changed.threadId, text: 'Same' })
  }
  assert.equal(new Set(codex.turns().map((t) => t.threadId)).size, 3)
  service.close()
  codex.server.close()
})

test('a new Codex thread whose first turn never started does not count as having read it', async () => {
  const codex = codexServer({ refuseTurn: true })
  // In Threads, a failed batch does not move to another agent.
  const { service, router, say } = start({ codex, manual: true })
  const failed = await say(router.id, 'First')
  assert.equal(failed.status, 'failed')
  await say(failed.id, 'Second')
  const turn = codex.turns().at(-1)
  assert.match(turn.text, STATE)
  assert.match(turn.text, MEMORY)
  await say(failed.id, 'Third')
  assert.deepEqual(codex.turns().at(-1), { threadId: turn.threadId, text: 'Third' })
  service.close()
  codex.server.close()
})

test('a thread that moves from Claude Code to Codex takes its state along', async () => {
  const codex = codexServer()
  const claude = fakeClaudeSdk([
    async function* ({ next }) {
      await next()
      yield claudeInit('session-1')
      yield claudeResult()
    },
    async function* ({ next }) {
      await next()
      yield claudeInit('session-1')
      yield claudeResult()
    },
    async function* ({ next }) {
      await next()
      yield claudeInit('session-1')
      yield claudeResult({ is_error: true, result: 'usage limit' })
    }
  ])
  const { service, current, say } = start({
    codex,
    claude,
    host: {
      agentTiers: [
        { provider: 'claude-code', model: null, effort: null },
        { provider: 'codex', model: null, effort: null }
      ]
    }
  })
  const { id } = current()
  await say(id, 'First')
  await say(id, 'Second')
  assert.equal(claude.calls[1].inputs[0], 'Second', 'a resumed Claude Code session gets no state')
  await say(id, 'Third')
  assert.equal(current().engine, 'codex')
  const [moved] = codex.turns()
  assert.match(moved.text, STATE)
  assert.match(moved.text, MEMORY)
  await say(id, 'Fourth')
  assert.deepEqual(codex.turns()[1], { threadId: moved.threadId, text: 'Fourth' })
  service.close()
  codex.server.close()
})
