import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

// The Overview's data modules are plain TypeScript: shared code comes through the app's alias,
// and their own relative imports carry no extension.
const shared = fileURLToPath(new URL('../../../../packages/owlto-sdk/src/', import.meta.url))
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@owlto/sdk/'))
      return next(
        pathToFileURL(`${shared}${specifier.slice('@owlto/sdk/'.length)}.ts`).href,
        context
      )
    if (
      specifier.startsWith('.') &&
      specifier.endsWith('.js') &&
      context.parentURL?.includes(shared)
    )
      return next(specifier.replace(/\.js$/, '.ts'), context)
    if (specifier.startsWith('.') && context.parentURL?.includes('/src/renderer/'))
      return next(`${specifier}.ts`, context)
    return next(specifier, context)
  }
})
const load = (path) => import(`../../src/renderer/src/${path}.ts`)
const { collectTasks, plainExcerpt, quickAnswers, splitTasks, unresolvedAt } =
  await load('router/overview/tasks')
const { openAsks } = await load('router/overview/asks')
const history = await load('router/overview/history')
const { daysAt, layDune, periodAt, periodDays, spanOf, xOf } = await load('router/overview/dune')
const { dayNumber } = await load('router/overview/days')
const { applyGlance, glancesOf } = await load('remote/fleet-sessions')

// Local times, so the days hold in every time zone.
const NOW = new Date(2026, 11, 15, 12).getTime()
const TODAY = dayNumber(NOW)
const at = (daysAgo, hour = 10) => new Date(2026, 11, 15 - daysAgo, hour).toISOString()

const worker = (id, extra = {}) => ({
  id,
  routerId: 'r',
  sessionId: `s-${id}`,
  provider: 'codex',
  goal: `Goal ${id}`,
  title: null,
  parentId: null,
  context: null,
  permission: 'workspace-write',
  next: null,
  status: 'running',
  workspace: { kind: 'checkout' },
  report: null,
  degraded: false,
  createdAt: at(1),
  updatedAt: at(1),
  completedAt: null,
  ...extra
})
const report = (status, summary = '') => ({ status, summary, artifacts: [] })
const done = (id, day, extra = {}) =>
  worker(id, { status: 'idle', completedAt: at(day), report: report('done', 'All good'), ...extra })
const project = (id, name) => ({ id, name, path: `/x/${id}`, settings: { color: null } })
const source = (owner, extra = {}) => ({
  owner,
  online: true,
  projects: [],
  routers: [],
  workers: [],
  homes: new Map(),
  ...extra
})
const request = (extra = {}) => ({
  id: 'q',
  kind: 'command',
  title: 'ls',
  detail: '',
  questions: [],
  status: 'pending',
  turnId: 't',
  ...extra
})
const ids = (list) => list.map((entry) => entry.worker.id)

test('collects every device once, sharing a project by name', () => {
  const { tasks, busy, kept } = collectTasks(
    [
      source(null, {
        projects: [project('p1', 'App')],
        workers: [
          worker('a'),
          worker('gone', { status: 'removed' }),
          worker('kept', { status: 'removed', workspace: { kind: 'worktree', state: 'kept' } })
        ],
        routers: [
          { id: 'r', status: 'running' },
          { id: 'thinking', status: 'running' },
          { id: 'quiet', status: 'idle' }
        ],
        homes: new Map([['a', 'p1']])
      }),
      source('mac-b', {
        online: false,
        projects: [project('p2', 'App')],
        workers: [worker('a'), worker('b'), worker('c')],
        homes: new Map([['b', 'p2']])
      })
    ],
    'Workspace'
  )
  assert.deepEqual(
    tasks.map((t) => [t.worker.id, t.owner, t.online, t.project.name]),
    [
      ['a', null, true, 'App'],
      ['b', 'mac-b', false, 'App'],
      ['c', 'mac-b', false, 'Workspace']
    ]
  )
  assert.equal(tasks[0].project.key, tasks[1].project.key)
  // A Router with a worker at work shows as that worker.
  assert.deepEqual(
    busy.map((b) => b.router.id),
    ['thinking']
  )
  assert.deepEqual(ids(kept), ['kept'])
})

test('resolving a project respects the device, project id, and offline status', () => {
  const failed = (id) => worker(id, { status: 'failed' })
  const { tasks } = collectTasks(
    [
      source(null, {
        projects: [project('p', 'App'), project('other', 'Other')],
        workers: [
          failed('one'),
          failed('two'),
          failed('three'),
          worker('handled', { status: 'failed', resolved: true }),
          worker('running')
        ],
        homes: new Map([
          ['one', 'p'],
          ['two', 'p'],
          ['three', 'other'],
          ['handled', 'p'],
          ['running', 'p']
        ])
      }),
      source('peer', {
        projects: [project('p', 'App')],
        workers: [failed('remote')],
        homes: new Map([['remote', 'p']])
      })
    ],
    'Workspace'
  )
  assert.deepEqual(ids(unresolvedAt(tasks, tasks[0])), ['one', 'two'])
  assert.deepEqual(ids(unresolvedAt(tasks, tasks.at(-1))), ['remote'])
  assert.deepEqual(unresolvedAt(tasks, { ...tasks[0], online: false }), [])
})

test('splits what needs the user from what is moving', () => {
  const task = (w, owner = null, online = true) => ({
    worker: w,
    owner,
    online,
    project: { key: 'k', name: 'App', hueOf: null }
  })
  const { needs, running } = splitTasks(
    [
      task(worker('moving', { createdAt: at(0, 9) })),
      task(worker('older', { createdAt: at(0, 8) })),
      task(worker('line', { status: 'queued', createdAt: at(0, 7) })),
      task(worker('failed', { status: 'failed', updatedAt: at(0, 9) })),
      task(worker('blocked', { status: 'idle', report: report('blocked'), updatedAt: at(0, 11) })),
      task(worker('late', { status: 'waiting', updatedAt: at(0, 11) })),
      task(worker('early', { status: 'waiting', updatedAt: at(0, 8) })),
      task(worker('asks', { status: 'waiting', updatedAt: at(0, 9) })),
      task(worker('away', { status: 'waiting', updatedAt: at(3) }), 'mac-b', false),
      task(done('finished', 1)),
      task(worker('handled', { status: 'failed', resolvedAt: at(0), next: null }))
    ],
    new Map([
      ['s-early', request()],
      ['s-asks', request({ kind: 'question' })]
    ])
  )
  assert.deepEqual(
    needs.filter((n) => n.task.worker.id !== 'handled').map((n) => [n.task.worker.id, n.kind]),
    [
      ['early', 'approval'],
      ['asks', 'question'],
      ['late', 'waiting'],
      ['blocked', 'blocked'],
      ['failed', 'failed'],
      ['away', 'waiting']
    ]
  )
  assert.deepEqual(ids(running), ['older', 'moving', 'line'])
})

test('a question is answered in place only when one short choice settles it', () => {
  const question = (extra) => ({
    id: 'x',
    header: '',
    question: 'Which?',
    isSecret: false,
    options: [{ label: 'CSV' }, { label: 'JSON' }],
    ...extra
  })
  const ask = (...questions) => quickAnswers(request({ kind: 'question', questions }))
  assert.deepEqual(ask(question()), ['CSV', 'JSON'])
  assert.equal(ask(question(), question()), null)
  assert.equal(ask(question({ isSecret: true })), null)
  assert.equal(ask(question({ options: null })), null)
  assert.equal(ask(question({ options: [{ label: 'x'.repeat(60) }] })), null)
  assert.equal(quickAnswers(request()), null)
  assert.equal(quickAnswers(null), null)
})

test('a report shows as one plain line', () => {
  assert.equal(
    plainExcerpt('## Done\n- Fixed `a_b` in [the file](/x/y.ts)\n- **Tests** pass'),
    'Done Fixed a_b in the file Tests pass'
  )
  assert.equal(plainExcerpt('x'.repeat(50), 10), `${'x'.repeat(9)}…`)
})

test('open asks pair both sides, and leave once their workers are listed', () => {
  const ask = (device, direction, extra = {}) => ({
    device,
    ask: {
      id: 'k',
      direction,
      deviceId: device === 'a' ? 'b' : 'a',
      routerId: `r-${device}`,
      status: 'running',
      title: 'Ship it',
      projectId: null,
      workers: [],
      createdAt: at(1),
      updatedAt: at(1),
      ...extra
    }
  })
  const shown = new Set(['a', 'b'])
  const none = new Set()
  const [both] = openAsks(
    [ask('a', 'out'), ask('b', 'in', { status: 'approval', updatedAt: at(0) })],
    shown,
    none
  )
  assert.deepEqual(
    [both.from, both.to, both.status, both.answerable, both.thread],
    ['a', 'b', 'approval', true, { device: 'b', routerId: 'r-b' }]
  )
  // Only the asker's side known: nobody can answer it from here.
  const [out] = openAsks([ask('a', 'out', { status: 'approval' })], shown, none)
  assert.deepEqual([out.answerable, out.thread.device], [false, 'a'])
  assert.deepEqual(openAsks([ask('b', 'in', { workers: ['w'] })], shown, new Set(['w'])), [])
  assert.deepEqual(openAsks([ask('a', 'out', { status: 'done' })], shown, none), [])
  assert.deepEqual(openAsks([ask('a', 'out')], new Set(['c']), none), [])
})

const place = (w, name = 'App', owner = null) => ({
  worker: w,
  owner,
  online: true,
  project: { key: name, name, hueOf: null }
})
const sample = () =>
  history.buildHistory([
    place(done('old', 40, { title: 'Fix login', report: report('done', 'Token refresh') })),
    place(done('new', 0, { title: 'Add export' }), 'Site', 'mac-b'),
    place(done('mid', 3, { title: '修复登录' })),
    place(worker('stopped', { status: 'stopped', completedAt: at(1) })),
    place(worker('failed', { status: 'failed', completedAt: at(1) })),
    place(worker('undecided', { status: 'idle', completedAt: at(1), report: report('blocked') })),
    place(done('removed', 1, { status: 'removed' })),
    // A device on an older Owlto sends no completion time.
    place(done('legacy', 5, { completedAt: undefined, updatedAt: at(5) }))
  ])

test('history holds finished work only, newest first', () => {
  const items = sample()
  assert.deepEqual(ids(items), ['new', 'mid', 'legacy', 'old'])
  assert.deepEqual(
    items.map((item) => TODAY - item.day),
    [0, 3, 5, 40]
  )
})

test('history filters by words, month, project, device, and days together', () => {
  const items = sample()
  const find = (filter) =>
    ids(
      history.filterHistory(items, { ...history.EMPTY_FILTER, ...filter }, (owner) =>
        owner ? 'Studio Mac' : 'Mac mini'
      )
    )
  assert.deepEqual(find({}), ['new', 'mid', 'legacy', 'old'])
  assert.deepEqual(find({ query: ' TOKEN  login ' }), ['old'])
  assert.deepEqual(find({ query: '登录' }), ['mid'])
  assert.deepEqual(find({ query: 'studio export' }), ['new'])
  assert.deepEqual(find({ month: '2026-11' }), ['old'])
  assert.deepEqual(find({ project: 'Site' }), ['new'])
  // This Mac is null, which is not the same as every device.
  assert.deepEqual(find({ device: null }), ['mid', 'legacy', 'old'])
  assert.deepEqual(find({ device: 'mac-b' }), ['new'])
  assert.deepEqual(find({ range: { first: TODAY - 5, last: TODAY - 3 } }), ['mid', 'legacy'])
  assert.deepEqual(find({ project: 'Site', month: '2026-11' }), [])
  assert.deepEqual(history.countMonths(items), [
    { month: '2026-12', count: 3 },
    { month: '2026-11', count: 1 }
  ])
})

test('a stretch of days is summed up by project, with its latest titles', () => {
  const items = history.buildHistory([
    ...Array.from({ length: 6 }, (_, i) => place(done(`a${i}`, 2))),
    ...Array.from({ length: 2 }, (_, i) => place(done(`b${i}`, 1), 'Site')),
    place(done('out', 9))
  ])
  const sum = history.summarize(items, { first: TODAY - 2, last: TODAY })
  assert.equal(sum.count, 8)
  assert.deepEqual(
    sum.projects.map((p) => [p.project.name, p.count, p.percent]),
    [
      ['App', 6, 75],
      ['Site', 2, 25]
    ]
  )
  assert.deepEqual(ids(sum.latest), ['b0', 'b1', 'a0'])
  assert.deepEqual(history.summarize(items, { first: TODAY, last: TODAY }), {
    count: 0,
    projects: [],
    latest: []
  })
})

test('the history list keeps only the rows in view', () => {
  const items = history.buildHistory(
    Array.from({ length: 5000 }, (_, i) => place(done(`w${i}`, Math.floor(i / 10))))
  )
  const { rows, height } = history.historyRows(items)
  assert.equal(rows.length, 5500)
  assert.equal(height, 5000 * history.ROW_HEIGHT + 500 * history.DAY_HEIGHT)
  assert.equal(rows[0].count, 10)
  for (const top of [0, height / 2, height - 600]) {
    const shown = history.visibleRows(rows, top, 600)
    assert.ok(shown.length < 30)
    assert.ok(shown[0].top <= top)
    assert.ok(shown.at(-1).top + history.ROW_HEIGHT >= top + 600)
  }
})

const grains = (count, days) =>
  Array.from({ length: count }, (_, i) => {
    const day = Math.floor(((i * 7919) % count) * (days / count))
    return { id: `t${i}`, day, position: day + (((i * 31) % 100) + 1) / 102, project: `p${i % 5}` }
  })

test('the ground fits its space, from nothing to many thousands', () => {
  assert.deepEqual(layDune([], 900, 150).grains, [])
  assert.deepEqual(layDune(grains(5, 3), 0, 150).grains, [])
  for (const [count, days] of [
    [1, 1],
    [60, 3],
    [1200, 200],
    [20_000, 900]
  ]) {
    const tasks = grains(count, days)
    const dune = layDune(tasks, 900, 150)
    assert.ok(dune.grains.length > 0 && dune.grains.length <= 5000, `${count} tasks`)
    if (count <= 1200) assert.equal(dune.grains.length, count)
    for (const grain of dune.grains) {
      assert.ok(grain.x >= 0 && grain.x <= 900 && grain.y + grain.r <= 150.001)
      assert.ok(grain.y - grain.r >= -0.001)
    }
    assert.deepEqual(layDune([...tasks].reverse(), 900, 150), dune)
  }
})

test('a task that just finished lands on top and moves nothing', () => {
  const before = grains(300, 60)
  const fresh = { id: 'fresh', day: 0, position: 0.001, project: 'p0' }
  const old = new Map(layDune(before, 900, 150).grains.map((g) => [g.id, g]))
  const after = layDune([...before, fresh], 900, 150).grains
  assert.equal(after.length, 301)
  for (const grain of after) if (grain.id !== 'fresh') assert.deepEqual(grain, old.get(grain.id))
})

test('even work makes an even ground', () => {
  // The same number of tasks for every stretch of ground between a week and a month.
  const width = 900
  const span = 100
  const left = xOf(30, width, span)
  const tasks = Array.from({ length: 500 }, (_, i) => {
    const position = daysAt(left + ((i + 0.5) / 500) * (xOf(7, width, span) - left), width, span)
    return { id: `e${i}`, day: Math.floor(position), position, project: 'p' }
  })
  const { grains: laid } = layDune(
    [...tasks, { id: 'end', day: 99, position: 99.5, project: 'p' }],
    width,
    150
  )
  const tops = new Map()
  for (const g of laid)
    if (g.day >= 7 && g.day < 30) tops.set(g.x, Math.max(tops.get(g.x) ?? 0, g.y / g.r))
  const heights = [...tops.values()]
  assert.ok(Math.max(...heights) < Math.min(...heights) * 2, `${heights}`)
})

test('pointing picks a day, then a week, then four weeks', () => {
  const span = spanOf(800)
  const pick = (days) => periodAt(xOf(days, 1000, span), 1000, span)
  assert.deepEqual(pick(0.5), { newest: 0, oldest: 0 })
  assert.deepEqual(pick(3.5), { newest: 3, oldest: 3 })
  assert.deepEqual(pick(17), { newest: 14, oldest: 20 })
  assert.deepEqual(pick(400), { newest: 392, oldest: 419 })
  assert.deepEqual(periodDays({ newest: 7, oldest: 13 }, 100), { first: 87, last: 93 })
  // The far edge stays inside the span.
  assert.equal(periodAt(-5, 1000, span).oldest, span - 1)
})

test('glances follow another device’s requests and lines without keeping its conversations', () => {
  const session = (extra = {}) => ({
    id: 's',
    status: 'running',
    requests: [],
    items: [{ id: 'i', kind: 'command', text: 'pnpm test\nmore' }],
    diff: '',
    ...extra
  })
  const first = glancesOf([session(), session({ id: 'idle', status: 'idle' })])
  assert.deepEqual(first, { s: { request: null, line: { text: 'pnpm test', kind: 'command' } } })
  assert.equal(applyGlance(first, { type: 'session', session: session() }), first)
  const asking = applyGlance(first, {
    type: 'session',
    session: session({ status: 'waiting', requests: [request()] })
  })
  assert.equal(asking.s.request.id, 'q')
  assert.deepEqual(
    applyGlance(asking, { type: 'session', session: session({ status: 'idle' }) }),
    {}
  )
})

test('Overview actions and single reads target the owner even while viewing another Mac', async (t) => {
  const { backendFor } = await load('remote/backend')
  const { useViewingStore } = await load('remote/viewing')
  const calls = []
  const reply = { ok: true, value: null }
  const local = (method) => async (params) => {
    calls.push({ deviceId: null, method, params })
    return reply
  }
  const previous = globalThis.window
  t.after(() => {
    useViewingStore.setState({ deviceId: null })
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  })
  globalThis.window = {
    owlto: {
      respond: local('respond'),
      resolveWorker: local('resolveWorker'),
      session: local('session'),
      remote: {
        call: async (call) => {
          calls.push(call)
          return call.deviceId === 'offline'
            ? { ok: false, error: { code: 'remote_offline' } }
            : reply
        }
      }
    }
  }
  useViewingStore.setState({ deviceId: 'other' })
  const approval = { sessionId: 's', requestId: 'a', decision: 'accept' }
  const answer = { sessionId: 's', requestId: 'b', decision: 'accept', answers: { q: ['Yes'] } }
  const handled = { routerId: 'r', workerId: 'w' }
  for (const deviceId of [null, 'paired']) {
    const owner = backendFor(deviceId)
    await owner.respond(approval)
    await owner.respond(answer)
    await owner.resolveWorker(handled)
    await owner.session('s')
    assert.deepEqual(calls.splice(0), [
      { deviceId, method: 'respond', params: approval },
      { deviceId, method: 'respond', params: answer },
      { deviceId, method: 'resolveWorker', params: handled },
      { deviceId, method: 'session', params: 's' }
    ])
  }
  assert.equal((await backendFor('offline').session('s')).ok, false)
  assert.deepEqual(calls, [{ deviceId: 'offline', method: 'session', params: 's' }])
})
