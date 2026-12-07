import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { buildWorkerMap, mapAsks, peerAskSummaries } = require('../../out/main/app/runtime.js')

const NOW = new Date('2026-12-06T12:00:00.000Z')
const ago = (minutes) => new Date(NOW.getTime() - minutes * 60_000).toISOString()

function worker(id, routerId = 'r-b') {
  return {
    id,
    routerId,
    sessionId: `s-${id}`,
    provider: 'codex',
    goal: id,
    title: null,
    parentId: null,
    context: null,
    permission: 'workspace-write',
    next: null,
    status: 'running',
    workspace: { kind: 'checkout' },
    report: null,
    degraded: false,
    createdAt: ago(5),
    updatedAt: ago(5)
  }
}
function ask(id, options = {}) {
  return {
    id,
    direction: 'out',
    deviceId: 'dv_b',
    routerId: 'r-a',
    status: 'running',
    title: 'Ship the build',
    projectId: null,
    workers: [],
    createdAt: ago(10),
    updatedAt: ago(10),
    ...options
  }
}
const project = (device, id, workers = []) => ({
  id,
  name: id,
  hasConversation: true,
  workers,
  device
})
const map = (projects) =>
  buildWorkerMap({
    projects,
    approvals: new Set(),
    openDone: new Set(),
    collapsed: new Set(),
    flippedDays: new Set(),
    dayOf: (iso) => iso.slice(0, 10),
    sides: new Map(),
    devices: [
      { id: 'dv_a', online: true },
      { id: 'dv_b', online: true }
    ]
  })
const projects = (bWorkers = []) => [
  project('dv_a', 'workspace'),
  project('dv_a', 'app'),
  project('dv_b', 'workspace'),
  project('dv_b', 'ios', bWorkers)
]
const threads = { dv_a: { 'r-a': 'app' }, dv_b: { 'r-b': null } }
const draw = (result, asks, now = NOW) =>
  mapAsks({
    map: result,
    asks,
    threadProject: (device, routerId) =>
      routerId in (threads[device] ?? {}) ? threads[device][routerId] : undefined,
    now
  })

test('peerAskSummaries keeps open and recent asks, newest 40, oldest first', () => {
  const rows = [
    {
      ...ask('open-old', { status: 'approval', updatedAt: ago(60 * 48), createdAt: ago(60 * 48) }),
      text: 'Wait\nmore'
    },
    {
      ...ask('done-old', { status: 'done', updatedAt: ago(60 * 30), createdAt: ago(60 * 30) }),
      text: 'Old'
    },
    {
      ...ask('done-new', {
        status: 'done',
        updatedAt: ago(30),
        createdAt: ago(40),
        workers: ['z', 'a']
      }),
      text: `  \n${'x'.repeat(100)}`
    }
  ]
  const summaries = peerAskSummaries(rows, NOW)
  assert.deepEqual(
    summaries.map((s) => s.id),
    ['open-old', 'done-new']
  )
  assert.equal(summaries[0].title, 'Wait')
  assert.equal(summaries[1].title.length, 80)
  assert.ok(summaries[1].title.endsWith('…'))
  assert.deepEqual(summaries[1].workers, ['a', 'z'])
  assert.equal('text' in summaries[0], false)
  const many = Array.from({ length: 50 }, (_, i) => ({
    ...ask(`a${String(i).padStart(2, '0')}`, { createdAt: ago(100 - i) }),
    text: 'x'
  }))
  const kept = peerAskSummaries(many, NOW)
  assert.equal(kept.length, 40)
  assert.equal(kept[0].id, 'a10')
  assert.equal(kept.at(-1).id, 'a49')
})

test('an ask runs from the asking project to the worker started for it', () => {
  const result = map(projects([worker('wb')]))
  const arcs = draw(result, [
    { device: 'dv_a', ask: ask('k') },
    {
      device: 'dv_b',
      ask: ask('k', {
        direction: 'in',
        deviceId: 'dv_a',
        routerId: 'r-b',
        workers: ['wb'],
        projectId: 'ios',
        updatedAt: ago(1)
      })
    }
  ])
  assert.deepEqual(arcs, [
    {
      id: 'k',
      title: 'Ship the build',
      status: 'running',
      from: 'project:dv_a/app',
      to: 'wb',
      thread: { device: 'dv_b', routerId: 'r-b' }
    }
  ])
})

test('without workers it ends at the project asked about, else the receiving hub', () => {
  const result = map(projects())
  const [about] = draw(result, [{ device: 'dv_a', ask: ask('k', { projectId: 'ios' }) }])
  assert.equal(about.to, 'project:dv_b/ios')
  assert.deepEqual(about.thread, { device: 'dv_a', routerId: 'r-a' })
  const [none] = draw(result, [{ device: 'dv_a', ask: ask('k') }])
  assert.equal(none.to, 'device:dv_b')
  // Only the receiver's side known: the arc starts at the asking device's hub.
  const [inOnly] = draw(result, [
    {
      device: 'dv_b',
      ask: ask('k', { direction: 'in', deviceId: 'dv_a', routerId: 'r-b', status: 'approval' })
    }
  ])
  assert.equal(inOnly.from, 'device:dv_a')
  assert.equal(inOnly.status, 'approval')
})

test('the newer side sets the status; cancelled, stale, and off-map asks are left out', () => {
  const result = map(projects())
  const [newer] = draw(result, [
    { device: 'dv_a', ask: ask('k', { status: 'running', updatedAt: ago(9) }) },
    {
      device: 'dv_b',
      ask: ask('k', {
        direction: 'in',
        deviceId: 'dv_a',
        routerId: 'r-b',
        status: 'done',
        updatedAt: ago(2)
      })
    }
  ])
  assert.equal(newer.status, 'done')
  assert.deepEqual(draw(result, [{ device: 'dv_a', ask: ask('k', { status: 'cancelled' }) }]), [])
  assert.deepEqual(
    draw(result, [{ device: 'dv_a', ask: ask('k', { status: 'done', updatedAt: ago(61) }) }]),
    []
  )
  assert.equal(
    draw(result, [{ device: 'dv_a', ask: ask('k', { status: 'approval', updatedAt: ago(600) }) }])
      .length,
    1
  )
  assert.deepEqual(draw(result, [{ device: 'dv_a', ask: ask('k', { deviceId: 'dv_gone' }) }]), [])
})
