// What a Router on Cursor or Antigravity is told: every session that starts reads the worker
// state, projects, channel instructions, and memory once, and a session that goes on does not
// read them again.
import assert from 'node:assert/strict'
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  defaultEngineFactory,
  fakeHost,
  fakeMemory,
  harness,
  PROJECT,
  RouterCredentials,
  waitFor
} from '../fixtures/router-harness.mjs'
import { cipher, memoryRouterStore } from '../fixtures/router-store.mjs'

const require = createRequire(import.meta.url)
const { RouterToolServer, antigravityAgent, cursorAgent } = require('../../out/main/app/runtime.js')
const fixture = fileURLToPath(new URL('../fixtures/acp/mock-session-agent.cjs', import.meta.url))
chmodSync(fixture, 0o755)

const PARTS = {
  state: /Current workers:/g,
  projects: /Projects:\n- demo · p1/g,
  channel: /<channel name="Docs">/g,
  memory: /Memory \(saved by Owlto/g
}
/** How often a prompt holds each part of the context. */
const parts = (text) =>
  Object.fromEntries(
    Object.entries(PARTS).map(([name, pattern]) => [name, [...text.matchAll(pattern)].length])
  )
const ONCE = { state: 1, projects: 1, channel: 1, memory: 1 }

/** A folder for the agent's sessions, which outlive the app and the agent process. */
function agentFolder(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-acp-context-')))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const file = join(cwd, '.mock-sessions.json')
  return {
    cwd,
    set: (flags) => writeFileSync(join(cwd, '.mock-flags.json'), JSON.stringify(flags)),
    prompts: () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).prompts : []),
    waitingForModel: () => existsSync(join(cwd, '.mock-model-wait'))
  }
}

/** The real service, engine factory, and ACP engine over the scripted agent. */
function start(t, engine, folder, { store = memoryRouterStore(), model = null } = {}) {
  const fake = fakeHost({
    ready: [engine],
    settings: {
      router: { engine, model, owlto: null },
      features: { memoryPage: false, notes: true, miniapps: true, hideThreads: false }
    }
  })
  fake.host.threadHome = () => folder.cwd
  fake.host.projects = () => [{ ...PROJECT, path: folder.cwd }]
  const connection = () => ({
    status: 'ready',
    executablePath: fixture,
    account: { kind: 'signed-in', email: null }
  })
  const tools = new RouterToolServer()
  const factory = defaultEngineFactory({
    credentials: new RouterCredentials(store, cipher),
    acp: {
      agents: {
        cursor: { agent: cursorAgent, connection },
        antigravity: { agent: antigravityAgent, connection }
      },
      tools
    }
  })
  const app = harness([], { factory, fake, store, memory: fakeMemory(), projectId: null })
  const { service } = app
  const close = () => {
    service.close()
    tools.close()
  }
  t.after(close)
  const router = (id) => service.snapshot().routers.find((r) => r.id === id)
  const delivered = (id) => store.batches('delivered').filter((b) => b.routerId === id).length
  /** Sends one message and waits for its batch to end. */
  const say = async (id, text) => {
    const before = delivered(id)
    await service.send({ routerId: id, commandId: crypto.randomUUID(), text })
    await waitFor(
      () => delivered(id) > before && router(id).status !== 'running',
      `batch for ${text}`
    )
    return router(id)
  }
  return { ...app, say, thread: router, close }
}

/** Starts a thread in the channel "Docs" with its first message; resolves once it settled. */
async function channelThread(app, text = 'First', settled = () => true) {
  const { service, store } = app
  const place = {
    pending: async () => null,
    setPending: async () => {},
    record: async () => {},
    decide: async () => ({ action: 'new' })
  }
  service.attachInbox({ ...place, channel: () => place })
  const channel = service.createChannel({ name: 'Docs', greeting: 'Hi' })
  service.updateChannel({ routerId: channel.id, instructions: 'Docs only, in English.' })
  await service.send({ routerId: channel.id, commandId: crypto.randomUUID(), text })
  const threadIn = () =>
    service.snapshot().routers.find((r) => r.channelId === channel.id && r.itemCount)
  await waitFor(
    () =>
      settled(threadIn()) &&
      (store.batches('delivered').length || threadIn()?.status === 'running'),
    'first batch'
  )
  return { channel, id: threadIn().id }
}
const idle = (thread) => thread?.status === 'idle'
const failed = (thread) => thread?.status === 'failed'

for (const engine of ['cursor', 'antigravity']) {
  test(`${engine}: a session that goes on reads the context once`, async (t) => {
    const folder = agentFolder(t)
    const app = start(t, engine, folder)
    const { id, channel } = await channelThread(app, 'First', idle)
    const [first] = folder.prompts()
    // A new thread has no workers to report yet.
    assert.deepEqual(parts(first.text), { ...ONCE, state: 0 })
    await app.say(id, 'Second')
    assert.deepEqual(folder.prompts()[1], { sessionId: 'session-1', text: 'Second' })

    // Only what changed goes again, once.
    app.service.updateChannel({ routerId: channel.id, instructions: 'Docs only, in French.' })
    await app.say(id, 'Third')
    const third = folder.prompts()[2]
    assert.match(third.text, /Docs only, in French\./)
    assert.deepEqual(parts(third.text), { state: 0, projects: 0, channel: 1, memory: 0 })
    await app.say(id, 'Fourth')
    assert.equal(folder.prompts()[3].text, 'Fourth')
    app.close()

    // After an app restart the same session is loaded, so it still knows them.
    const again = start(t, engine, folder, { store: app.store })
    await again.say(id, 'Fifth')
    assert.deepEqual(folder.prompts()[4], { sessionId: 'session-1', text: 'Fifth' })
  })

  test(`${engine}: new instructions start a session that reads the whole context once`, async (t) => {
    const folder = agentFolder(t)
    const app = start(t, engine, folder)
    const { id } = await channelThread(app, 'First', idle)
    let session = 1
    for (const instructions of ['Route my way.', null]) {
      app.settings.router = { ...app.settings.router, instructions }
      app.service.settingsChanged()
      await app.say(id, 'Changed')
      await app.say(id, 'Same')
      const [changed, same] = folder.prompts().slice(-2)
      assert.equal(changed.sessionId, `session-${++session}`)
      assert.deepEqual(parts(changed.text), ONCE)
      assert.deepEqual(same, { sessionId: changed.sessionId, text: 'Same' })
    }
  })

  test(`${engine}: a new prompt version starts a session that reads the whole context once`, async (t) => {
    const folder = agentFolder(t)
    const app = start(t, engine, folder)
    const { id } = await channelThread(app, 'First', idle)
    app.close()
    // The thread as an app with older Router instructions left it.
    const saved = app.store.routers().find((r) => r.id === id)
    app.store.saveThread({
      ...saved,
      native: { ...saved.native, promptVersion: saved.native.promptVersion - 1 }
    })
    const updated = start(t, engine, folder, { store: app.store })
    await updated.say(id, 'Second')
    await updated.say(id, 'Third')
    const [second, third] = folder.prompts().slice(-2)
    assert.equal(second.sessionId, 'session-2')
    assert.deepEqual(parts(second.text), ONCE)
    assert.deepEqual(third, { sessionId: 'session-2', text: 'Third' })
  })

  test(`${engine}: a lost session starts over with everything it had read`, async (t) => {
    const folder = agentFolder(t)
    const app = start(t, engine, folder)
    const { id } = await channelThread(app, 'First', idle)
    folder.set({ lost: true })
    await app.say(id, 'Second')
    await app.say(id, 'Third')
    const [second, third] = folder.prompts().slice(-2)
    assert.equal(second.sessionId, 'session-2')
    assert.match(second.text, /Earlier Router history is not available\. Current workers:/)
    assert.match(second.text, /Docs only, in English\./)
    assert.deepEqual(parts(second.text), ONCE)
    assert.match(second.text, /\n\nSecond$/)
    assert.deepEqual(third, { sessionId: 'session-2', text: 'Third' })
  })

  test(`${engine}: an agent that cannot load sessions reads the context every time`, async (t) => {
    const folder = agentFolder(t)
    folder.set({ noLoad: true })
    const app = start(t, engine, folder)
    const { id } = await channelThread(app, 'First', idle)
    for (const [text, sessionId] of [
      ['Second', 'session-2'],
      ['Third', 'session-3']
    ]) {
      await app.say(id, text)
      const prompt = folder.prompts().at(-1)
      assert.equal(prompt.sessionId, sessionId)
      assert.deepEqual(parts(prompt.text), ONCE)
    }
  })

  for (const mode of ['error', 'exit', 'refusal'])
    test(`${engine}: a first prompt that ends in ${mode} does not count as read`, async (t) => {
      const folder = agentFolder(t)
      folder.set({ prompt: mode })
      const app = start(t, engine, folder)
      const { id } = await channelThread(app, 'First', failed)
      await app.say(id, 'Second')
      await app.say(id, 'Third')
      const [second, third] = folder.prompts().slice(-2)
      assert.deepEqual(parts(second.text), ONCE)
      assert.deepEqual(third, { sessionId: second.sessionId, text: 'Third' })
    })

  test(`${engine}: a session that took its first prompt goes on after the turn broke`, async (t) => {
    const folder = agentFolder(t)
    folder.set({ prompt: 'late-exit' })
    const app = start(t, engine, folder)
    const { id } = await channelThread(app, 'First', failed)
    await app.say(id, 'Second')
    assert.deepEqual(folder.prompts()[1], { sessionId: 'session-1', text: 'Second' })
  })

  test(`${engine}: a replacement whose first prompt failed is replaced with the context`, async (t) => {
    const folder = agentFolder(t)
    const app = start(t, engine, folder)
    const { id } = await channelThread(app, 'First', idle)
    folder.set({ lost: true, prompt: 'error' })
    assert.equal((await app.say(id, 'Second')).status, 'failed')
    await app.say(id, 'Third')
    await app.say(id, 'Fourth')
    const [third, fourth] = folder.prompts().slice(-2)
    assert.deepEqual(parts(third.text), ONCE)
    assert.deepEqual(fourth, { sessionId: third.sessionId, text: 'Fourth' })
  })

  test(`${engine}: stopping a first turn counts it only once the agent has the prompt`, async (t) => {
    const early = agentFolder(t)
    if (engine === 'antigravity') {
      // Stopped while the model is being chosen, after session/new and before the prompt.
      early.set({ model: 'wait' })
      const app = start(t, engine, early, { model: 'other' })
      const { id } = await channelThread(app, 'First', early.waitingForModel)
      app.service.interrupt(id)
      await waitFor(() => app.thread(id).status === 'interrupted', 'the stop')
      assert.equal(early.prompts().length, 0)
      await app.say(id, 'Second')
      assert.deepEqual(parts(early.prompts()[0].text), ONCE)
    }
    const late = agentFolder(t)
    late.set({ prompt: 'wait' })
    const app = start(t, engine, late)
    const { id } = await channelThread(app, 'First', (thread) =>
      Boolean(thread && app.service.items(thread.id).some((entry) => entry.item.text === 'ok'))
    )
    app.service.interrupt(id)
    await waitFor(() => app.thread(id).status === 'interrupted', 'the stop')
    await app.say(id, 'Second')
    assert.deepEqual(late.prompts()[1], { sessionId: 'session-1', text: 'Second' })
  })
}
