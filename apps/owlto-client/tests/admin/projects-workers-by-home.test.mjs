import assert from 'node:assert/strict'
import test from 'node:test'
import { workersByHome } from '../../src/renderer/src/router/workers-by-home.ts'

const worker = (id, createdAt, extra = {}) => ({
  id,
  routerId: 'r1',
  status: 'done',
  createdAt,
  ...extra
})
const ids = (map, home) => (map.get(home) ?? []).map((w) => w.id)

test('lists each home newest first, without removed workers or archived threads', () => {
  const routers = [{ id: 'r1' }, { id: 'r2', archivedAt: '2026-12-01T00:00:00Z' }]
  const workers = [
    worker('old', '2026-12-01T00:00:00Z'),
    worker('new', '2026-12-03T00:00:00Z'),
    worker('gone', '2026-12-04T00:00:00Z', { status: 'removed' }),
    worker('archived', '2026-12-05T00:00:00Z', { routerId: 'r2' }),
    worker('other', '2026-12-02T00:00:00Z')
  ]
  const homes = new Map([
    ['old', 'p1'],
    ['new', 'p1'],
    ['gone', 'p1'],
    ['archived', 'p1'],
    ['other', 'p2']
  ])
  const result = workersByHome(routers, workers, homes, new Set())
  assert.deepEqual(ids(result, 'p1'), ['new', 'old'])
  assert.deepEqual(ids(result, 'p2'), ['other'])
})

test('a worker two devices know of is listed under the first device only', () => {
  const seen = new Set()
  const shared = worker('shared', '2026-12-01T00:00:00Z')
  const first = workersByHome([], [shared], new Map([['shared', 'p1']]), seen)
  const second = workersByHome(
    [],
    [shared, worker('own', '2026-12-02T00:00:00Z')],
    new Map([
      ['shared', 'p1'],
      ['own', 'p1']
    ]),
    seen
  )
  assert.deepEqual(ids(first, 'p1'), ['shared'])
  assert.deepEqual(ids(second, 'p1'), ['own'])
})
