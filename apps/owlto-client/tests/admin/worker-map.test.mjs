import assert from 'node:assert/strict'
import test from 'node:test'
import { loadRuntime } from '../fixtures/helpers.mjs'

const { buildWorkerMap, signalRoute, workerSignals } = loadRuntime()

let clock = 0
function worker(id, options = {}) {
  clock++
  const at = new Date(Date.UTC(2026, 10, 4, 0, 0, clock)).toISOString()
  return {
    id,
    routerId: 'r1',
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
    createdAt: at,
    updatedAt: at,
    ...options
  }
}
const done = { status: 'done', summary: 'Done.', artifacts: [] }
const project = (id, workers = [], hasConversation = true) => ({
  id,
  name: id,
  hasConversation,
  workers
})
const map = (projects, options = {}) =>
  buildWorkerMap({
    projects,
    approvals: new Set(),
    openDone: new Set(),
    collapsed: new Set(),
    flippedDays: new Set(),
    dayOf: (iso) => iso.slice(0, 10),
    sides: new Map(),
    ...options
  })
const ids = (result) => result.nodes.map((n) => n.id)
const node = (result, id) => result.nodes.find((n) => n.id === id)
const parentOf = (result, id) => result.edges.find((e) => e.to === id)?.from

function overlaps(result) {
  const found = []
  for (const [i, a] of result.nodes.entries()) {
    for (const b of result.nodes.slice(i + 1)) {
      const x = a.x < b.x + b.width && b.x < a.x + a.width
      const y = a.y < b.y + b.height && b.y < a.y + a.height
      if (x && y) found.push([a.id, b.id])
    }
  }
  return found
}

test('projects split to both sides and workers hang off their parent away from center', () => {
  const tree = map([
    project('owlto', [worker('a'), worker('b', { parentId: 'a' }), worker('c', { parentId: 'b' })]),
    project('site', [worker('d')])
  ])
  for (const [id, parent] of [
    ['project:owlto', 'root'],
    ['a', 'project:owlto'],
    ['b', 'a'],
    ['c', 'b'],
    ['d', 'project:site']
  ])
    assert.equal(parentOf(tree, id), parent)

  const result = map([
    project('a', [worker('a1'), worker('a2', { parentId: 'a1' })]),
    project('b', [worker('b1'), worker('b2', { parentId: 'b1' })])
  ])
  assert.notEqual(node(result, 'project:a').side, node(result, 'project:b').side)
  for (const [parent, child] of [
    ['project:a', 'a1'],
    ['a1', 'a2'],
    ['project:b', 'b1'],
    ['b1', 'b2']
  ]) {
    const from = node(result, parent)
    const to = node(result, child)
    if (from.side > 0) assert.ok(to.x >= from.x + from.width, `${child} is right of ${parent}`)
    else assert.ok(to.x + to.width <= from.x, `${child} is left of ${parent}`)
  }
})

test('nodes never overlap, including deep and tall subtrees', () => {
  const workers = [worker('root')]
  for (let i = 0; i < 12; i++) workers.push(worker(`k${i}`, { parentId: 'root' }))
  workers.push(worker('deep', { parentId: 'k3' }), worker('deeper', { parentId: 'deep' }))
  const result = map(
    [
      project('big', workers),
      project('small', [worker('s1', { status: 'waiting' })]),
      project('empty', [], false)
    ],
    { approvals: new Set(['s1', 'k5']) }
  )
  assert.deepEqual(overlaps(result), [])
})

test('layout is deterministic, order-independent, and keeps project sides when growing', () => {
  const a = worker('a')
  const b = worker('b', { parentId: 'a' })
  const c = worker('c')
  const strip = (r) => r.nodes.map(({ id, x, y }) => ({ id, x, y }))
  assert.deepEqual(
    strip(map([project('x', [a, b]), project('y', [c])])),
    strip(map([project('y', [c]), project('x', [b, a])]))
  )

  const before = map([project('a', [worker('a1')]), project('b', [worker('b1')])])
  const grown = Array.from({ length: 8 }, (_, i) => worker(`a${i + 2}`))
  const after = map([project('a', [worker('a1'), ...grown]), project('b', [worker('b1')])], {
    sides: before.sides
  })
  assert.equal(after.sides.get('a'), before.sides.get('a'))
  assert.equal(after.sides.get('b'), before.sides.get('b'))
})

test('finished and resolved work fold into one node while failed and undecided work stay', () => {
  const needsYou = { status: 'needs_input', summary: 'Pick one.', artifacts: [] }
  const blocked = { status: 'blocked', summary: 'Stuck.', artifacts: [] }
  const result = map([
    project('p', [
      worker('finished', { status: 'idle', report: done }),
      worker('stopped', { status: 'stopped' }),
      worker('failed', { status: 'failed' }),
      // After the Router reads a report the worker is idle, which must not hide it.
      worker('asks', { status: 'idle', report: needsYou }),
      worker('stuck', { status: 'reported', report: blocked }),
      worker('queued', { status: 'queued' })
    ])
  ])
  assert.deepEqual(ids(result).sort(), [
    'asks',
    'done:p',
    'failed',
    'project:p',
    'queued',
    'root',
    'stuck'
  ])
  assert.equal(node(result, 'done:p').count, 2)
  assert.equal(node(result, 'done:p').open, false)

  const resolved = map([
    project('p', [
      worker('failed', { status: 'failed', resolved: true }),
      worker('stuck', { status: 'idle', report: blocked, resolved: true }),
      worker('open', { status: 'idle', report: blocked })
    ])
  ])
  assert.deepEqual(ids(resolved).sort(), ['done:p', 'open', 'project:p', 'root'])
  assert.equal(node(resolved, 'done:p').count, 2)
})

test('a finished parent stays while work continues below it', () => {
  const result = map([
    project('p', [
      worker('parent', { status: 'idle', report: done }),
      worker('child', { parentId: 'parent' }),
      worker('sibling', { parentId: 'parent', status: 'idle', report: done })
    ])
  ])
  assert.ok(ids(result).includes('parent'))
  assert.ok(ids(result).includes('child'))
  assert.ok(!ids(result).includes('sibling'), 'finished siblings stay out of the active view')
})

test('opening finished work groups into days with newest open and toggleable days', () => {
  const single = [worker('finished', { status: 'idle', report: done })]
  assert.ok(!ids(map([project('p', single)])).includes('finished'))
  const toggled = map([project('p', single)], { openDone: new Set(['p']) })
  assert.equal(parentOf(toggled, 'finished'), 'day:p:2026-11-04')
  assert.equal(parentOf(toggled, 'day:p:2026-11-04'), 'done:p')

  const on = (day, hour) => new Date(Date.UTC(2026, 10, day, hour)).toISOString()
  const finished = (id, at) =>
    worker(id, { status: 'idle', report: done, createdAt: at, updatedAt: at })
  const workers = [
    finished('old', on(1, 9)),
    finished('morning', on(3, 8)),
    finished('evening', on(3, 20)),
    finished('middle', on(2, 12))
  ]
  const open = map([project('p', workers)], { openDone: new Set(['p']) })
  assert.deepEqual(
    open.nodes.filter((n) => n.kind === 'day').map((n) => [n.day, n.count, n.open]),
    [
      ['2026-11-03', 2, true],
      ['2026-11-02', 1, false],
      ['2026-11-01', 1, false]
    ]
  )
  assert.deepEqual(
    open.nodes.filter((n) => n.kind === 'worker').map((n) => n.id),
    ['evening', 'morning'],
    'newest worker first inside a day'
  )
  assert.deepEqual(overlaps(open), [])

  const flipped = map([project('p', workers)], {
    openDone: new Set(['p']),
    flippedDays: new Set(['p:2026-11-03', 'p:2026-11-01'])
  })
  assert.deepEqual(
    flipped.nodes.filter((n) => n.kind === 'worker').map((n) => n.id),
    ['old']
  )
})

test('a collapsed worker hides its children and still counts them', () => {
  const result = map([project('p', [worker('a'), worker('b', { parentId: 'a' })])], {
    collapsed: new Set(['a'])
  })
  assert.ok(!ids(result).includes('b'))
  assert.equal(node(result, 'a').childCount, 1)
  assert.equal(node(result, 'a').collapsed, true)
})

test('removed parents reparent children, keep worktrees visible, and survive cycles', () => {
  const kept = {
    kind: 'worktree',
    repo: '/repo',
    path: '/tmp/w',
    cwd: '/tmp/w',
    branch: 'owlto/w_mid',
    base: 'head',
    baseCommit: 'abc',
    state: 'kept'
  }
  const result = map([
    project('p', [
      worker('top'),
      worker('mid', { parentId: 'top', status: 'removed', workspace: kept }),
      worker('leaf', { parentId: 'mid' }),
      worker('orphan', { parentId: 'w_gone' })
    ])
  ])
  assert.equal(parentOf(result, 'leaf'), 'top')
  assert.equal(parentOf(result, 'orphan'), 'project:p')
  assert.ok(!ids(result).includes('mid'))
  assert.equal(parentOf(result, 'kept:mid'), 'project:p')

  const cyclic = map([
    project('p', [
      worker('a', { parentId: 'b', status: 'removed' }),
      worker('b', { parentId: 'a', status: 'removed' }),
      worker('c', { parentId: 'a' })
    ])
  ])
  assert.equal(parentOf(cyclic, 'c'), 'project:p')
})

test('node height follows what the node shows', () => {
  const result = map(
    [
      project('p', [
        worker('working'),
        worker('asking', { status: 'waiting' }),
        worker('queued', { status: 'queued' })
      ]),
      project('empty', [], false)
    ],
    { approvals: new Set(['asking']) }
  )
  assert.ok(node(result, 'asking').height > node(result, 'working').height)
  assert.ok(node(result, 'working').height > node(result, 'queued').height)
  assert.equal(node(result, 'project:empty').quiet, true)
  assert.ok(node(result, 'project:empty').height < node(result, 'project:p').height)
})

test('workerSignals announces reports and answers, handles batched updates, and skips first sightings', () => {
  const projects = [
    project('p', [
      worker('reported', { status: 'reported' }),
      worker('answered', { status: 'running' }),
      worker('stopped', { status: 'stopped' }),
      worker('new', { status: 'reported' }),
      worker('same', { status: 'running' })
    ])
  ]
  const previous = new Map([
    ['reported', 'running'],
    ['answered', 'waiting'],
    ['stopped', 'waiting'],
    ['same', 'running']
  ])
  assert.deepEqual(workerSignals(previous, projects), [
    { kind: 'report', workerId: 'reported', projectId: 'p' },
    { kind: 'answer', workerId: 'answered', projectId: 'p' }
  ])

  const batched = [
    project('p', [
      worker('fast', { status: 'reported' }),
      worker('read', { status: 'idle' }),
      worker('settled', { status: 'idle' })
    ])
  ]
  assert.deepEqual(
    workerSignals(
      new Map([
        ['fast', 'waiting'],
        ['read', 'running'],
        ['settled', 'reported']
      ]),
      batched
    ),
    [
      { kind: 'answer', workerId: 'fast', projectId: 'p' },
      { kind: 'report', workerId: 'fast', projectId: 'p' },
      { kind: 'report', workerId: 'read', projectId: 'p' }
    ]
  )
})

test('signalRoute follows active branches and reaches folded workers through done groups', () => {
  const result = map([
    project('p', [worker('a'), worker('b', { parentId: 'a' }), worker('c', { parentId: 'b' })])
  ])
  assert.deepEqual(signalRoute(result, { kind: 'report', workerId: 'c', projectId: 'p' }), [
    'project:p',
    'a',
    'b',
    'c'
  ])
  assert.deepEqual(signalRoute(result, { kind: 'answer', workerId: 'b', projectId: 'p' }), [
    'root',
    'project:p',
    'a',
    'b'
  ])

  const folded = map([project('p', [worker('a', { status: 'reported', report: done })])])
  assert.ok(!ids(folded).includes('a'))
  assert.deepEqual(signalRoute(folded, { kind: 'report', workerId: 'a', projectId: 'p' }), [
    'project:p',
    'done:p'
  ])
  assert.deepEqual(signalRoute(folded, { kind: 'answer', workerId: 'a', projectId: 'p' }), [])
  assert.deepEqual(
    signalRoute(map([project('p')]), { kind: 'report', workerId: 'a', projectId: 'p' }),
    []
  )
})

const hubbed = (projects, devices, options = {}) => map(projects, { devices, ...options })
const on = (device, id, workers = []) => ({ ...project(id, workers), device })

test('with devices, projects hang off their device hub and hubs off the center', () => {
  const result = hubbed(
    [
      on('dv_a', 'workspace', [worker('a1')]),
      on('dv_b', 'workspace', [worker('b1')]),
      on('dv_b', 'app')
    ],
    [
      { id: 'dv_a', online: true },
      { id: 'dv_b', online: false }
    ]
  )
  assert.equal(parentOf(result, 'device:dv_a'), 'root')
  assert.equal(parentOf(result, 'device:dv_b'), 'root')
  // The Workspace has one id on every device, so its nodes are scoped by device.
  assert.equal(parentOf(result, 'project:dv_a/workspace'), 'device:dv_a')
  assert.equal(parentOf(result, 'project:dv_b/workspace'), 'device:dv_b')
  assert.equal(parentOf(result, 'a1'), 'project:dv_a/workspace')
  assert.equal(node(result, 'device:dv_b').online, false)
  assert.equal(node(result, 'b1').device, 'dv_b')
  assert.equal(result.sides.get('device:dv_a'), 1)
  assert.equal(result.sides.get('device:dv_b'), -1)
  assert.deepEqual(overlaps(result), [])
})

test('device territories hold their own nodes and never overlap', () => {
  const projects = []
  for (const device of ['dv_a', 'dv_b', 'dv_c'])
    for (const name of ['one', 'two'])
      projects.push(
        on(device, name, [worker(`${device}-${name}-1`), worker(`${device}-${name}-2`)])
      )
  const result = hubbed(projects, [
    { id: 'dv_a', online: true },
    { id: 'dv_b', online: true },
    { id: 'dv_c', online: true }
  ])
  assert.equal(result.territories.length, 3)
  for (const area of result.territories) {
    for (const n of result.nodes.filter((x) => x.device === area.device)) {
      assert.ok(n.x >= area.x && n.x + n.width <= area.x + area.width, n.id)
      assert.ok(n.y >= area.y && n.y + n.height <= area.y + area.height, n.id)
    }
    const root = node(result, 'root')
    assert.ok(area.x > root.x + root.width || area.x + area.width < root.x, area.device)
  }
  const [a, b, c] = result.territories
  for (const [x, y] of [
    [a, b],
    [a, c],
    [b, c]
  ]) {
    const apart =
      x.x + x.width <= y.x || y.x + y.width <= x.x || x.y + x.height <= y.y || y.y + y.height <= x.y
    assert.ok(apart, `${x.device} and ${y.device}`)
  }
  assert.deepEqual(map([project('p', [worker('w')])]).territories, [])
})

test('signals on a device map route through the scoped project', () => {
  const a = worker('sa', { status: 'reported', report: done })
  const result = hubbed([on('dv_a', 'p', [a])], [{ id: 'dv_a', online: true }])
  const [signal] = workerSignals(new Map([['sa', 'running']]), [on('dv_a', 'p', [a])])
  assert.deepEqual(signal, { kind: 'report', workerId: 'sa', projectId: 'p', device: 'dv_a' })
  assert.deepEqual(signalRoute(result, signal), ['project:dv_a/p', 'done:dv_a/p'])
  assert.deepEqual(signalRoute(result, { ...signal, kind: 'answer' }), [])
})
