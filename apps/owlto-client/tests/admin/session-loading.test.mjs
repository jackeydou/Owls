import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { openSqlite } from '../fixtures/sqlite.mjs'

const require = createRequire(import.meta.url)
const {
  AcpAgentService,
  antigravityAgent,
  ClaudeService,
  CodexService,
  cursorAgent,
  OwltoHost,
  OwltoStore,
  remoteHostApi,
  RouterService,
  RouterStore,
  SessionShelf,
  WorkerAttention
} = require('../../out/main/app/runtime.js')
const MIGRATIONS = fileURLToPath(
  new URL('../../../../packages/owlto-sdk/migrations', import.meta.url)
)
const BIG = 'a long tool output\n'.repeat(5000)
const item = (id, extra = {}) => ({
  id,
  kind: 'assistant',
  status: 'completed',
  text: 'hello',
  detail: BIG,
  turnId: 't1',
  ...extra
})
const request = (status) => ({
  id: crypto.randomUUID(),
  kind: 'command',
  title: 'rm',
  detail: '',
  questions: [],
  status,
  turnId: 't1'
})
const makeSession = (provider, extra = {}) => ({
  id: crypto.randomUUID(),
  provider,
  threadId: `native-${crypto.randomUUID()}`,
  title: 'Task',
  cwd: '/tmp/project',
  projectPath: '/tmp/project',
  model: null,
  effort: null,
  permission: 'workspace-write',
  status: 'idle',
  turnId: null,
  error: null,
  items: [item('i1'), item('i2')],
  requests: [request('resolved')],
  diff: BIG,
  tokens: 10,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...extra
})

/** A real store that counts which sessions are read whole and which are written. */
function openStore(t) {
  const dir = mkdtempSync(join(tmpdir(), 'owlto-sessions-'))
  const client = openSqlite(join(dir, 'owlto.db'))
  const store = new OwltoStore(client, MIGRATIONS)
  const reads = []
  const writes = []
  const { session, saveSession } = store
  store.session = (id) => {
    reads.push(id)
    return session.call(store, id)
  }
  store.saveSession = (value) => {
    writes.push(value.id)
    saveSession.call(store, value)
  }
  t.after(() => {
    client.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const seed = (...sessions) => {
    for (const s of sessions) saveSession.call(store, s)
  }
  return { store, reads, writes, seed }
}
function openHost(store, events = []) {
  const emit = (event) => events.push(event)
  const codex = new CodexService(store, emit)
  const host = new OwltoHost(
    codex,
    new ClaudeService(store, emit, {}),
    new AcpAgentService(store, emit, cursorAgent),
    new AcpAgentService(store, emit, antigravityAgent),
    '/tmp/owlto-threads',
    '/tmp/owlto-projects',
    '/tmp/owlto-workspace'
  )
  return host
}

test('starting lists every session without reading or rewriting a settled conversation', (t) => {
  const { store, reads, writes, seed } = openStore(t)
  const providers = ['codex', 'claude-code', 'cursor', 'antigravity']
  const sessions = Array.from({ length: 12 }, (_, i) =>
    makeSession(providers[i % 4], { updatedAt: `2026-12-${10 + i}T00:00:00.000Z` })
  )
  seed(...sessions)
  const host = openHost(store)
  const snapshot = host.snapshot()
  assert.deepEqual(reads, [])
  assert.deepEqual(writes, [])
  assert.deepEqual(
    snapshot.sessions.map((s) => s.id),
    sessions.map((s) => s.id).reverse(),
    'newest first'
  )
  for (const entry of snapshot.sessions) {
    const { items: _items, diff: _diff, ...head } = sessions.find((s) => s.id === entry.id)
    assert.deepEqual(entry, { ...head, requests: [] })
  }
  // What a window loads no longer grows with the conversations.
  const before = JSON.stringify(sessions).length
  const after = JSON.stringify(snapshot.sessions).length
  assert.ok(after < before / 100, `${after} of ${before} characters`)
  // Opening one reads that one.
  assert.deepEqual(host.session(sessions[3].id), sessions[3])
  assert.deepEqual(reads, [sessions[3].id])
  assert.deepEqual(host.sessionItems(sessions[5].id), sessions[5].items)
  assert.equal(host.session(crypto.randomUUID()), null)
  assert.ok(!('items' in host.snapshot().sessions.find((s) => s.id === sessions[3].id)))
  host.close()
})

test('recovering worker completions leaves history unloaded until the panel asks', async (t) => {
  const { store, reads, seed } = openStore(t)
  const session = makeSession('codex')
  seed(session)
  const routers = new RouterStore(store)
  const report = { status: 'done', summary: 'Ready' }
  const at = '2026-11-30T00:00:00.000Z'
  routers.saveWorker({
    id: 'w',
    routerId: 'r',
    projectId: 'p',
    sessionId: session.id,
    provider: session.provider,
    goal: 'Review',
    title: null,
    parentId: null,
    context: null,
    pullRequest: null,
    permission: 'read-only',
    next: null,
    status: 'idle',
    workspace: { kind: 'checkout' },
    report,
    degraded: false,
    createdAt: at,
    updatedAt: session.updatedAt
  })
  routers.appendEvent('r', 'e', {
    kind: 'worker_report',
    workerId: 'w',
    goal: 'Review',
    report,
    at
  })
  const host = openHost(store)
  const router = new RouterService(
    routers,
    {},
    store,
    host.workerHost(),
    () => {},
    () => assert.fail('unexpected engine start')
  )
  host.attachRouter(router)
  try {
    await router.recovered
    const snapshot = host.snapshot()
    assert.equal(snapshot.workers[0].completedAt, at)
    assert.equal('items' in snapshot.sessions[0], false)
    assert.deepEqual(reads, [])
    assert.deepEqual(host.session(snapshot.workers[0].sessionId), session)
    assert.deepEqual(reads, [session.id])
  } finally {
    host.close()
  }
})

test('heads read for one runtime never hide another one’s later writes', (t) => {
  const { store, seed } = openStore(t)
  const first = makeSession('claude-code')
  seed(makeSession('codex'), first)
  assert.equal(store.sessionHeads('codex').length, 1)
  const second = makeSession('claude-code')
  seed(second)
  assert.deepEqual(
    store
      .sessionHeads('claude-code')
      .map((s) => s.id)
      .sort(),
    [first.id, second.id].sort()
  )
  assert.equal(store.sessionHeads('cursor').length, 0)
  store.removeSession(first.id)
  assert.deepEqual(
    store.sessionHeads('claude-code').map((s) => s.id),
    [second.id]
  )
})

test('a turn cut off by a restart is ended, and only that session is rewritten', (t) => {
  const { store, writes, seed } = openStore(t)
  const settled = makeSession('claude-code')
  const cut = makeSession('claude-code', {
    status: 'waiting',
    turnId: 't1',
    items: [item('i1'), item('i2', { status: 'running' })],
    requests: [request('pending')]
  })
  // An open request on a session that no longer runs is stale too.
  const asking = makeSession('codex', { requests: [request('answering')] })
  seed(settled, cut, asking)
  const host = openHost(store)
  assert.deepEqual([...writes].sort(), [asking.id, cut.id].sort())
  const listed = host.snapshot().sessions.find((s) => s.id === cut.id)
  assert.equal(listed.status, 'interrupted')
  assert.deepEqual(listed.requests, [])
  for (const session of [host.session(cut.id), store.session(cut.id)]) {
    assert.equal(session.error.code, 'interrupted')
    assert.equal(session.turnId, null)
    assert.equal(session.items[1].status, 'interrupted')
    assert.equal(session.requests[0].status, 'unavailable')
  }
  assert.equal(store.session(asking.id).requests[0].status, 'unavailable')
  assert.equal(host.hasActiveTasks(), false)
  host.close()
})

test('a session is whole while its turn runs and goes back to its head after', (t) => {
  const { store, reads, seed } = openStore(t)
  const old = makeSession('codex')
  seed(old)
  const events = []
  const shelf = new SessionShelf(store, 'codex', (event) => events.push(event))
  assert.ok(!('items' in shelf.entry(old.id)))
  // Continuing an old worker reads its conversation and adds to it.
  const session = shelf.get(old.id)
  session.status = 'running'
  session.items.push(item('i3', { status: 'running' }))
  shelf.changed(session, true)
  assert.equal(shelf.list()[0], session)
  assert.deepEqual(shelf.active(), [session])
  assert.equal(shelf.byThread(old.threadId), session)
  // Streaming changes are gathered; a list saves and sends them first.
  session.items[2].text = 'streamed'
  shelf.changed(session)
  assert.equal(events.length, 1)
  shelf.list()
  assert.equal(events.length, 2)
  session.status = 'idle'
  session.items[2].status = 'completed'
  shelf.changed(session, true)
  assert.ok(!('items' in shelf.list()[0]))
  assert.deepEqual(shelf.active(), [])
  // Every event carries the whole session, as paired devices expect.
  assert.ok(events.every((e) => e.type === 'session' && e.session.items.length === 3))
  // While something still holds the session there is never a second copy of it.
  assert.equal(shelf.get(old.id), session)
  assert.deepEqual(reads, [old.id])
  assert.equal(store.session(old.id).items[2].text, 'streamed')
  shelf.close()
})

test('a removed session stays gone, also for a turn that still holds it', (t) => {
  const { store, reads, seed } = openStore(t)
  const old = makeSession('codex')
  seed(old)
  const events = []
  const shelf = new SessionShelf(store, 'codex', (event) => events.push(event))
  const held = shelf.get(old.id)
  shelf.remove(old.id)
  shelf.changed(held, true)
  assert.equal(shelf.get(old.id), undefined)
  assert.deepEqual(shelf.list(), [])
  assert.equal(store.session(old.id), null)
  assert.deepEqual(events, [{ type: 'removed', sessionId: old.id }])
  reads.length = 0
  shelf.close()
})

test('a change that could not be saved is saved with the next one', (t) => {
  const { store, seed } = openStore(t)
  const old = makeSession('codex')
  seed(old)
  const shelf = new SessionShelf(store, 'codex', () => {})
  const session = shelf.get(old.id)
  const save = store.saveSession
  store.saveSession = () => {
    throw new Error('disk full')
  }
  session.title = 'Renamed'
  assert.throws(() => shelf.changed(session, true), /disk full/)
  store.saveSession = save
  assert.equal(shelf.list()[0].title, 'Renamed')
  assert.equal(store.session(old.id).title, 'Renamed')
  shelf.close()
})

test('older paired devices still get whole sessions; newer ones ask for heads', (t) => {
  const { store, seed } = openStore(t)
  const sessions = [makeSession('codex'), makeSession('claude-code')]
  seed(...sessions)
  const host = openHost(store)
  const api = remoteHostApi(host, { resolveAsk() {}, recentAsks: () => [] })
  const byId = (a, b) => a.id.localeCompare(b.id)
  assert.deepEqual([...api.snapshot().sessions].sort(byId), [...sessions].sort(byId))
  const light = api.lightSnapshot()
  assert.ok(light.sessions.every((s) => !('items' in s) && !('diff' in s)))
  assert.ok(!('settings' in light) && !('github' in light))
  assert.deepEqual(api.session(sessions[0].id), sessions[0])
  host.close()
})

test('notices read waiting requests from the listed sessions', () => {
  const badges = []
  new WorkerAttention(
    {
      settings: () => ({ requestNotifications: true, language: 'en' }),
      focused: () => true,
      badge: (count) => badges.push(count),
      show: () => null,
      worker: () => null
    },
    [{ id: 's1', provider: 'codex', status: 'waiting', requests: [request('pending')] }]
  )
  assert.deepEqual(badges, [1])
})
