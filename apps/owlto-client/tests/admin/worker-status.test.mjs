import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import {
  applyFleetEvent,
  fromSnapshot,
  replayEvents
} from '../../src/renderer/src/remote/fleet-threads.ts'
import { onViewedReconnect } from '../../src/renderer/src/remote/viewed-reconnect.ts'

const require = createRequire(import.meta.url)
const { workerState, workerTone } = require('../../out/main/app/runtime.js')

const worker = (id, options = {}) => ({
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
  pullRequest: null,
  report: null,
  degraded: false,
  createdAt: '2026-12-12T10:00:00.000Z',
  updatedAt: '2026-12-12T10:00:00.000Z',
  ...options
})
const reported = (status) => ({ status, summary: status, artifacts: [] })

test('resolved work shows as resolved and stops waiting on the user', () => {
  for (const options of [
    { status: 'reported', report: reported('blocked') },
    { status: 'idle', report: reported('needs_input') },
    { status: 'failed' }
  ]) {
    const open = worker('w', options)
    assert.notEqual(workerState(open), 'resolved')
    assert.notEqual(workerTone(open), 'done')
    const resolved = worker('w', { ...options, resolved: true })
    assert.equal(workerState(resolved), 'resolved')
    assert.equal(workerTone(resolved), 'done')
  }
})

test('a resolved flag left on a worker that runs again does not hide its state', () => {
  assert.equal(workerState(worker('w', { status: 'running', resolved: true })), 'running')
  assert.equal(
    workerState(worker('w', { status: 'reported', report: reported('done'), resolved: true })),
    'done'
  )
})

test('events that overtook a device snapshot are replayed over it', () => {
  const snapshot = {
    routers: [],
    workers: [worker('w', { updatedAt: '2026-12-12T10:00:01.000Z' })],
    projects: []
  }
  const finished = worker('w', {
    status: 'reported',
    report: reported('done'),
    completedAt: '2026-12-12T10:00:01.500Z',
    updatedAt: '2026-12-12T10:00:02.000Z'
  })
  const stale = worker('w', { status: 'starting', updatedAt: '2026-12-12T10:00:00.000Z' })
  const threads = replayEvents(fromSnapshot(snapshot), [
    { type: 'worker', worker: stale },
    { type: 'worker', worker: finished }
  ])
  assert.equal(threads.workers.length, 1)
  assert.equal(threads.workers[0].status, 'reported')
  assert.equal(threads.workers[0].completedAt, finished.completedAt)
  assert.equal(
    fromSnapshot({ ...snapshot, workers: [finished] }).workers[0].completedAt,
    finished.completedAt
  )
  // An event older than the snapshot never wins.
  const kept = applyFleetEvent(fromSnapshot(snapshot), { type: 'worker', worker: stale })
  assert.equal(kept.workers[0].status, 'running')
})

test('the shown device reloads when its link comes back, not on a switch', () => {
  let viewing = 'mac-b'
  let reloads = 0
  const listen = onViewedReconnect(
    () => viewing,
    () => reloads++
  )
  const overview = (status, deviceId = 'mac-b') => ({ devices: [{ deviceId, status }] })
  listen(overview('online'))
  listen(overview('offline'))
  assert.equal(reloads, 0)
  listen(overview('online'))
  assert.equal(reloads, 1)
  listen(overview('online'))
  assert.equal(reloads, 1)
  // Another device going offline and back while this Mac is shown is not a reconnect.
  viewing = null
  listen(overview('offline'))
  listen(overview('online'))
  assert.equal(reloads, 1)
  // A switch to a device that is already online is loaded by the switch itself.
  viewing = 'mac-c'
  listen({ devices: [{ deviceId: 'mac-c', status: 'online' }] })
  assert.equal(reloads, 1)
})
