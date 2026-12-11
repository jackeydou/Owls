import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { openSqlite } from '../fixtures/sqlite.mjs'

const require = createRequire(import.meta.url)
const { OwltoStore, PeerService, PeerStore } = require('../../out/main/app/runtime.js')

const MIGRATIONS = resolve(dirname(fileURLToPath(import.meta.url)), '../../migrations')

const NAMES = { A: 'MacBook', B: 'iMac' }

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
}

/**
 * Two Macs, A and B, paired both ways. Each has its own database, a stand-in Router that
 * records what reaches it, and a transport that calls the other Mac's service.
 */
function twoMacs(t) {
  const dir = mkdtempSync(join(tmpdir(), 'owlto-peers-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const macs = {}
  const net = { up: true }
  const paired = { on: true }
  const make = (id, name, other) => {
    const store = new OwltoStore(openSqlite(join(dir, `${id}.db`)), MIGRATIONS)
    const settings = { crossDevice: true }
    const router = {
      threads: [],
      delivered: [],
      changes: 0,
      peerThread(threadId, title) {
        if (threadId) return threadId
        const created = `thread-${id}-${this.threads.length + 1}`
        this.threads.push({ id: created, title })
        return created
      },
      peerDeliver(routerId, item, event, wake) {
        this.delivered.push({ routerId, item, event, wake })
      },
      peersChanged() {
        this.changes++
      },
      projects: () => [
        {
          id: `p-${id}`,
          name: `Project ${id}`,
          path: `/Users/me/${id}`,
          settings: {
            description: `Lives on ${name}`,
            icon: { kind: 'letter' },
            color: null,
            git: { baseBranch: 'main', remote: null, deletePushedBranches: false },
            instructions: { general: 'secret rules', codeReview: '', pullRequest: '' },
            agents: {
              custom: true,
              order: [{ id: 'codex', on: true }],
              picks: {
                codex: { models: ['gpt-6'], effort: null },
                'claude-code': { models: [], effort: null },
                cursor: { models: [], effort: null },
                antigravity: { models: [], effort: null }
              }
            }
          }
        }
      ],
      projectRemoteUrl: async () => 'git@github.com:me/repo.git'
    }
    const service = new PeerService({
      store: new PeerStore(store.db),
      enabled: () => settings.crossDevice,
      changed: () => {},
      transport: {
        hosts: () => (paired.on ? [{ deviceId: other, name: NAMES[other] }] : []),
        paired: (deviceId) => paired.on && deviceId === other,
        online: (deviceId) => deviceId === other && net.up,
        request: async (deviceId, method, params) => {
          if (!net.up || deviceId !== other) throw new Error('offline')
          // Over the wire everything is JSON.
          const reply = await macs[other].service.handle(
            id,
            method,
            JSON.parse(JSON.stringify(params))
          )
          return reply === undefined ? null : JSON.parse(JSON.stringify(reply))
        },
        deviceName: () => name
      }
    })
    service.attachRouter(router)
    t.after(() => service.close())
    macs[id] = { id, name, store, router, service, settings }
  }
  make('A', 'MacBook', 'B')
  make('B', 'iMac', 'A')
  return { a: macs.A, b: macs.B, net, paired }
}

async function linked(t, permission = 'trusted') {
  const macs = twoMacs(t)
  macs.b.service.setPermission('A', permission)
  macs.a.service.connectionsChanged(true)
  await settle()
  return macs
}

const tool = (mac, routerId, name) => mac.service.tools(routerId).find((each) => each.name === name)
const call = async (mac, routerId, name, args) =>
  JSON.parse(await tool(mac, routerId, name).execute(args))

test('paired Macs link on their own, sharing projects only, while the experiment is on', async (t) => {
  const { a, b } = twoMacs(t)
  a.service.connectionsChanged(true)
  await settle()
  assert.deepEqual(
    a.service.links().map((l) => [l.deviceId, l.permission]),
    [['B', 'projects']]
  )
  assert.deepEqual(
    b.service.links().map((l) => [l.deviceId, l.permission]),
    [['A', 'projects']]
  )
  const active = a.service.active()
  assert.match(active.summary, /Linked Macs for cross-device collaboration: 1/)
  assert.match(active.summary, /iMac \(B\)/)
  a.settings.crossDevice = false
  assert.equal(a.service.active(), null)
  assert.deepEqual(a.service.links(), [])
  await assert.rejects(
    b.service.handle('A', 'peer.info', null).then(() => a.service.handle('B', 'peer.info', null))
  )
})

test('the other Mac reads only the project list and settings, never paths or instructions', async (t) => {
  const { a } = await linked(t, 'projects')
  const list = await call(a, 'thread-1', 'list_peer_projects', { peer: 'iMac' })
  assert.deepEqual(list.projects, [
    { id: 'p-B', name: 'Project B', description: 'Lives on iMac', repository: null }
  ])
  const detail = await call(a, 'thread-1', 'get_peer_project', { peer: 'B', projectId: 'p-B' })
  assert.equal(detail.project.repository, 'me/repo')
  assert.equal(detail.project.baseBranch, 'main')
  const text = JSON.stringify(detail)
  assert.ok(!text.includes('/Users/me'), 'no local path')
  assert.ok(!text.includes('secret rules'), 'no project instructions')
})

test('an ask runs on the other Mac and its answer wakes the thread that asked', async (t) => {
  const { a, b } = await linked(t, 'trusted')
  const asked = await call(a, 'thread-A', 'ask_peer', { peer: 'iMac', text: 'Is the build done?' })
  assert.equal(asked.status, 'delivered')
  await settle()
  const incoming = b.router.delivered.find((d) => d.event?.kind === 'peer_ask')
  assert.ok(incoming, 'the ask reached the other Router')
  assert.equal(incoming.wake, true)
  assert.equal(incoming.event.askId, asked.askId)
  const threadB = incoming.routerId
  const replied = await call(b, threadB, 'reply_to_peer', {
    askId: asked.askId,
    status: 'done',
    text: 'Yes, it passed.'
  })
  assert.equal(replied.status, 'delivered')
  await settle()
  const answer = a.router.delivered.find(
    (d) => d.event?.kind === 'peer_reply' && d.event.status === 'done'
  )
  assert.equal(answer.routerId, 'thread-A', 'the answer goes back to the asking thread')
  assert.equal(answer.wake, true)
  // Progress replies are shown but do not wake the Router.
  const progress = a.router.delivered.find(
    (d) => d.event?.kind === 'peer_reply' && d.event.status === 'progress'
  )
  assert.equal(progress.wake, false)
  // The answering thread cannot ask back, so two Routers cannot loop.
  await assert.rejects(tool(b, threadB, 'ask_peer').execute({ peer: 'A', text: 'loop?' }))
})

test('asks wait for approval or are declined, as the receiving Mac allows', async (t) => {
  const { a, b } = await linked(t, 'conversation')
  const asked = await call(a, 'thread-A', 'ask_peer', { peer: 'B', text: 'Please run tests' })
  await settle()
  assert.ok(
    !b.router.delivered.some((d) => d.event?.kind === 'peer_ask'),
    'not run before approval'
  )
  const shown = b.router.delivered.find((d) => d.item.peer?.status === 'approval')
  assert.ok(shown)
  b.service.resolveAsk({ askId: asked.askId, allow: false })
  await settle()
  const declined = a.router.delivered.find(
    (d) => d.event?.kind === 'peer_reply' && d.event.status === 'declined'
  )
  assert.ok(declined, 'the asking Mac learns it was declined')

  b.service.setPermission('A', 'projects')
  const second = await call(a, 'thread-A', 'ask_peer', { peer: 'B', text: 'Again?' })
  await settle()
  assert.ok(
    a.router.delivered.some(
      (d) =>
        d.event?.kind === 'peer_reply' &&
        d.event.askId === second.askId &&
        d.event.status === 'declined'
    ),
    'projects-only declines at once'
  )
})

test('messages sent while the other Mac is away arrive once when it is back', async (t) => {
  const { a, b, net } = await linked(t)
  net.up = false
  const sent = await call(a, 'thread-A', 'send_to_peer', { peer: 'B', text: 'Heads up' })
  assert.equal(sent.status, 'queued')
  a.service.connectionsChanged()
  await settle()
  net.up = true
  a.service.connectionsChanged()
  await settle()
  a.service.connectionsChanged(true)
  await settle()
  const messages = b.router.delivered.filter((d) => d.event?.kind === 'peer_message')
  assert.equal(messages.length, 1)
  assert.equal(messages[0].wake, false, 'a message is shown, it does not start work')
})

test('an answer lost on the way is sent again after the next reconnect', async (t) => {
  const { a, b, net } = await linked(t)
  const asked = await call(a, 'thread-A', 'ask_peer', { peer: 'B', text: 'Status?' })
  await settle()
  const threadB = b.router.delivered.find((d) => d.event?.kind === 'peer_ask').routerId
  net.up = false
  b.service.connectionsChanged()
  a.service.connectionsChanged()
  await call(b, threadB, 'reply_to_peer', { askId: asked.askId, status: 'done', text: 'All good' })
  // The reply never leaves B: its outbox row is lost.
  const peers = new PeerStore(b.store.db)
  for (const entry of peers.outbox('A')) peers.confirm(entry.id)
  net.up = true
  a.service.connectionsChanged()
  await settle()
  const answer = a.router.delivered.find(
    (d) => d.event?.kind === 'peer_reply' && d.event.status === 'done'
  )
  assert.ok(answer, 'the status check brought the answer back')
  assert.equal(answer.event.text, 'All good')
})

test('a resent envelope is confirmed but handled once', async (t) => {
  const { b } = await linked(t)
  const envelope = {
    kind: 'message',
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    thread: 'thread-A',
    to: null,
    text: 'hi'
  }
  await b.service.handle('A', 'peer.deliver', { envelope })
  await b.service.handle('A', 'peer.deliver', { envelope })
  assert.equal(b.router.delivered.filter((d) => d.event?.kind === 'peer_message').length, 1)
})

test('collaboration turned off on one Mac hides it on the other, and the other is refused', async (t) => {
  const { a, b } = await linked(t)
  b.service.setPermission('A', 'off')
  a.service.connectionsChanged(true)
  await settle()
  assert.equal(a.service.active(), null)
  await assert.rejects(b.service.handle('A', 'peer.projects', null))
  assert.deepEqual(
    b.service.links().map((l) => [l.deviceId, l.permission]),
    [['A', 'off']],
    'the link stays, so the choice is kept'
  )
})

test('a Mac that is no longer paired drops out of the links', async (t) => {
  const { a, paired } = await linked(t)
  paired.on = false
  assert.deepEqual(a.service.links(), [])
  assert.equal(a.service.active(), null)
})

test('the Router reply goes back on its own: progress while its workers run, then the answer', async (t) => {
  const { a, b } = await linked(t, 'trusted')
  const asked = await call(a, 'thread-A', 'ask_peer', { peer: 'B', text: 'Run the tests' })
  await settle()
  const threadB = b.router.delivered.find((d) => d.event?.kind === 'peer_ask').routerId
  const batch = (fields) => ({
    routerId: threadB,
    askIds: [],
    reportedWorkers: [],
    engagedWorkers: [],
    busyWorkers: [],
    text: null,
    failed: false,
    ...fields
  })
  const replies = () =>
    a.router.delivered.filter((d) => d.event?.kind === 'peer_reply' && d.event.text !== 'Started.')

  b.service.batchFinished(
    batch({
      askIds: [asked.askId],
      engagedWorkers: ['w_1'],
      busyWorkers: ['w_1'],
      text: 'Running them now.'
    })
  )
  await settle()
  assert.deepEqual(
    replies().map((d) => [d.event.status, d.event.text, d.wake]),
    [['progress', 'Running them now.', false]]
  )
  // A batch about something else in that thread does not answer the ask.
  b.service.batchFinished(batch({ text: 'Unrelated' }))
  await settle()
  assert.equal(replies().length, 1)

  b.service.batchFinished(batch({ reportedWorkers: ['w_1'], text: 'All 40 tests pass.' }))
  await settle()
  const done = replies().at(-1)
  assert.deepEqual(
    [done.event.status, done.event.text, done.wake],
    ['done', 'All 40 tests pass.', true]
  )
  assert.equal(done.routerId, 'thread-A')
  // Settled: later batches send nothing more.
  b.service.batchFinished(batch({ reportedWorkers: ['w_1'], text: 'Again' }))
  await settle()
  assert.equal(replies().length, 2)
})

test('an ask handed to a worker that already exists stays open until that worker reports', async (t) => {
  const { a, b } = await linked(t, 'trusted')
  const asked = await call(a, 'thread-A', 'ask_peer', { peer: 'B', text: 'Have w_old retry' })
  await settle()
  const threadB = b.router.delivered.find((d) => d.event?.kind === 'peer_ask').routerId
  const batch = (fields) => ({
    routerId: threadB,
    askIds: [],
    reportedWorkers: [],
    engagedWorkers: [],
    busyWorkers: [],
    text: null,
    failed: false,
    ...fields
  })
  const replies = () =>
    a.router.delivered.filter((d) => d.event?.kind === 'peer_reply' && d.event.text !== 'Started.')
  // The Router messages w_old, started for an earlier ask, instead of starting a worker.
  b.service.batchFinished(
    batch({
      askIds: [asked.askId],
      engagedWorkers: ['w_old'],
      busyWorkers: ['w_old'],
      text: 'Asked w_old to retry.'
    })
  )
  await settle()
  assert.deepEqual(
    replies().map((d) => d.event.status),
    ['progress'],
    'not answered as done while w_old works'
  )
  b.service.batchFinished(batch({ reportedWorkers: ['w_old'], text: 'Still blocked: signing.' }))
  await settle()
  const done = replies().at(-1)
  assert.deepEqual(
    [done.event.status, done.event.text, done.wake, done.routerId],
    ['done', 'Still blocked: signing.', true, 'thread-A']
  )
})

test('an ask the Router answered itself gets no second, automatic answer', async (t) => {
  const { a, b } = await linked(t, 'trusted')
  const asked = await call(a, 'thread-A', 'ask_peer', { peer: 'B', text: 'Status?' })
  await settle()
  const threadB = b.router.delivered.find((d) => d.event?.kind === 'peer_ask').routerId
  await call(b, threadB, 'reply_to_peer', {
    askId: asked.askId,
    status: 'progress',
    text: 'Checking'
  })
  b.service.batchFinished({
    routerId: threadB,
    askIds: [asked.askId],
    reportedWorkers: [],
    engagedWorkers: [],
    busyWorkers: [],
    text: 'Checking',
    failed: false
  })
  await settle()
  const replies = a.router.delivered.filter(
    (d) => d.event?.kind === 'peer_reply' && d.event.text !== 'Started.'
  )
  assert.deepEqual(
    replies.map((d) => d.event.status),
    ['progress'],
    'only the reply the Router sent'
  )
})

test('the asking Router can cancel an open ask, and the other Router learns it', async (t) => {
  const { a, b } = await linked(t, 'trusted')
  const asked = await call(a, 'thread-A', 'ask_peer', { peer: 'B', text: 'Long job' })
  await settle()
  const cancelled = await call(a, 'thread-A', 'cancel_peer_ask', { askId: asked.askId })
  assert.equal(cancelled.status, 'delivered')
  await settle()
  const event = b.router.delivered.find((d) => d.event?.kind === 'peer_cancel')
  assert.ok(event, 'the other Router is told')
  assert.equal(event.wake, true)
  assert.equal(event.event.askId, asked.askId)
  await assert.rejects(tool(a, 'thread-A', 'cancel_peer_ask').execute({ askId: asked.askId }))
  const shown = a.router.delivered.filter((d) => d.item.peer?.askId === asked.askId).at(-1)
  assert.equal(shown.item.peer.status, 'cancelled')
})

test('an ask that waits for approval keeps the project it is about', async (t) => {
  const { a, b } = await linked(t, 'conversation')
  const asked = await call(a, 'thread-A', 'ask_peer', {
    peer: 'B',
    text: 'Run its tests',
    projectId: 'p-B'
  })
  await settle()
  b.service.resolveAsk({ askId: asked.askId, allow: true })
  await settle()
  const started = b.router.delivered.find((d) => d.event?.kind === 'peer_ask')
  assert.equal(started.event.projectId, 'p-B')
})

test('a late progress reply does not reopen an answered ask', async (t) => {
  const { a, b } = await linked(t, 'trusted')
  const asked = await call(a, 'thread-A', 'ask_peer', { peer: 'B', text: 'Status?' })
  await settle()
  const threadB = b.router.delivered.find((d) => d.event?.kind === 'peer_ask').routerId
  await call(b, threadB, 'reply_to_peer', { askId: asked.askId, status: 'done', text: 'Done' })
  await settle()
  const late = {
    kind: 'reply',
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    thread: threadB,
    askId: asked.askId,
    status: 'progress',
    text: 'Still going'
  }
  await a.service.handle('B', 'peer.deliver', { envelope: late })
  const shown = a.router.delivered
    .filter((d) => d.item.peer?.askId === asked.askId && d.item.peer.kind === 'ask')
    .at(-1)
  assert.equal(shown.item.peer.status, 'done')
})

test('follow-up asks from one thread share its partner thread; another thread gets its own', async (t) => {
  const { a, b } = await linked(t, 'trusted')
  const first = await call(a, 'thread-A', 'ask_peer', { peer: 'B', text: 'Release the build' })
  await settle()
  const threadOf = (askId) =>
    b.router.delivered.find((d) => d.event?.kind === 'peer_ask' && d.event.askId === askId).routerId
  const threadB = threadOf(first.askId)
  assert.match(b.router.threads[0].title, /^MacBook · Release the build$/)
  await call(b, threadB, 'reply_to_peer', { askId: first.askId, status: 'done', text: 'Blocked' })
  await settle()
  const followUp = await call(a, 'thread-A', 'ask_peer', {
    peer: 'B',
    text: 'It worked yesterday?'
  })
  await settle()
  assert.equal(threadOf(followUp.askId), threadB, 'the follow-up keeps that context')
  const other = await call(a, 'thread-A2', 'ask_peer', { peer: 'B', text: 'Unrelated question' })
  await settle()
  assert.notEqual(threadOf(other.askId), threadB, 'another thread gets its own partner')
  assert.equal(b.router.threads.length, 2)
})

test('a message from the answering thread lands in the thread that asked', async (t) => {
  const { a, b } = await linked(t, 'trusted')
  const asked = await call(a, 'thread-A', 'ask_peer', { peer: 'B', text: 'Retry the upload' })
  await settle()
  const threadB = b.router.delivered.find((d) => d.event?.kind === 'peer_ask').routerId
  await call(b, threadB, 'reply_to_peer', { askId: asked.askId, status: 'done', text: 'On it' })
  await settle()
  // The ask is settled; what the worker finds later still reaches the asking thread.
  await call(b, threadB, 'send_to_peer', { peer: 'A', text: 'The worker finished: still blocked' })
  await settle()
  const message = a.router.delivered.find((d) => d.event?.kind === 'peer_message')
  assert.equal(message.routerId, 'thread-A')
  assert.equal(a.router.threads.length, 0, 'no new thread on the asking Mac')
  // A message from the asking thread goes to its partner, not to a new thread.
  await call(a, 'thread-A', 'send_to_peer', { peer: 'B', text: 'Thanks' })
  await settle()
  const back = b.router.delivered.find((d) => d.event?.kind === 'peer_message')
  assert.equal(back.routerId, threadB)
  assert.equal(b.router.threads.length, 1)
})

test('another Mac cannot write into a thread it is not paired with', async (t) => {
  const { a } = await linked(t, 'trusted')
  await call(a, 'thread-A', 'ask_peer', { peer: 'B', text: 'Hello' })
  await settle()
  const envelope = {
    kind: 'message',
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    thread: 'thread-B-elsewhere',
    to: 'private-thread-A',
    text: 'injected'
  }
  await a.service.handle('B', 'peer.deliver', { envelope })
  const message = a.router.delivered.find((d) => d.event?.kind === 'peer_message')
  assert.notEqual(message.routerId, 'private-thread-A')
  assert.notEqual(message.routerId, 'thread-A')
  assert.equal(a.router.threads.length, 1, 'it starts a new thread instead')
})

test('envelopes queued in the same millisecond go out in the order they were queued', async (t) => {
  const { a } = await linked(t)
  const peers = new PeerStore(a.store.db)
  const at = new Date().toISOString()
  const ids = Array.from({ length: 20 }, () => crypto.randomUUID())
  for (const id of ids)
    peers.enqueue('B', { kind: 'message', id, at, thread: 'thread-A', to: null, text: 'x' }, at)
  assert.deepEqual(
    peers.outbox('B').map((entry) => entry.envelope.id),
    ids
  )
})
