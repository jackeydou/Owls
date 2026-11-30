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

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
}

/**
 * Two Macs, A and B, paired one way (A drives B). Each has its own database, a stand-in
 * Router that records what reaches it, and a transport that calls the other Mac's service.
 */
function twoMacs(t) {
  const dir = mkdtempSync(join(tmpdir(), 'owlto-peers-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const macs = {}
  const net = { up: true }
  const make = (id, name, other, isHost) => {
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
              order: [{ id: 'codex', on: true }],
              models: { codex: [], 'claude-code': [], cursor: [], antigravity: [] }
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
        hosts: () => (isHost ? [] : [{ deviceId: other, name: macs[other].name }]),
        paired: (deviceId) => deviceId === other,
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
  make('A', 'MacBook', 'B', false)
  make('B', 'iMac', 'A', true)
  return { a: macs.A, b: macs.B, net }
}

async function linked(t, permission = 'trusted') {
  const macs = twoMacs(t)
  await macs.a.service.link('B')
  await macs.b.service.accept('A')
  await settle()
  macs.b.service.setPermission('A', permission)
  macs.a.service.connectionsChanged(true)
  await settle()
  return macs
}

const tool = (mac, routerId, name) => mac.service.tools(routerId).find((each) => each.name === name)
const call = async (mac, routerId, name, args) =>
  JSON.parse(await tool(mac, routerId, name).execute(args))

test('the Router sees no peers until the experiment is on and a Mac accepts the link', async (t) => {
  const { a, b } = twoMacs(t)
  assert.equal(a.service.active(), null)
  await a.service.link('B')
  assert.equal(a.service.links()[0].state, 'outgoing')
  assert.equal(b.service.links()[0].state, 'incoming')
  assert.equal(a.service.active(), null, 'a link waiting for the other Mac shows nothing')
  await b.service.accept('A')
  await settle()
  a.service.connectionsChanged(true)
  await settle()
  assert.equal(a.service.links()[0].state, 'active')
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
    text: 'hi'
  }
  await b.service.handle('A', 'peer.deliver', { envelope })
  await b.service.handle('A', 'peer.deliver', { envelope })
  assert.equal(b.router.delivered.filter((d) => d.event?.kind === 'peer_message').length, 1)
})

test('unlinking on one Mac ends the link on both', async (t) => {
  const { a, b } = await linked(t)
  await b.service.unlink('A')
  assert.deepEqual(b.service.links(), [])
  assert.deepEqual(a.service.links(), [])
  assert.equal(a.service.active(), null)
})
