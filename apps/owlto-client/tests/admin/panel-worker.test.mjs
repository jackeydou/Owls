import assert from 'node:assert/strict'
import test from 'node:test'
import { applySessionEvent, panelDevice } from '../../src/renderer/src/router/device-sessions.ts'

const session = (id, updatedAt, extra = {}) => ({ id, updatedAt, items: [], ...extra })

test('a worker panel names its device or follows the window', () => {
  assert.deepEqual(panelDevice(undefined, null), { device: null, foreign: false })
  assert.deepEqual(panelDevice(undefined, 'mac-b'), { device: 'mac-b', foreign: false })
  // A worker of this Mac opened while the window shows another device.
  assert.deepEqual(panelDevice(null, 'mac-b'), { device: null, foreign: true })
  assert.deepEqual(panelDevice('mac-b', null), { device: 'mac-b', foreign: true })
  assert.deepEqual(panelDevice('mac-b', 'mac-b'), { device: 'mac-b', foreign: false })
})

test('events keep the session of a worker on another device current', () => {
  const event = (s) => ({ type: 'session', session: s })
  const start = session('s1', '2026-12-30T00:00:01.000Z')
  const next = session('s1', '2026-12-30T00:00:02.000Z', { title: 'new' })
  assert.equal(applySessionEvent(start, 's1', event(next)), next)
  // A worker that had no session yet gets it from its first event.
  assert.equal(applySessionEvent(null, 's1', event(next)), next)
  assert.equal(applySessionEvent(start, 's1', { type: 'removed', sessionId: 's1' }), null)
  // Other sessions and other events leave it alone.
  assert.equal(applySessionEvent(start, 's1', event(session('s2', '2027'))), start)
  assert.equal(applySessionEvent(start, 's1', { type: 'removed', sessionId: 's2' }), start)
  assert.equal(applySessionEvent(start, 's1', { type: 'router', router: { id: 'r1' } }), start)
})

test('an older session event never replaces a newer reply', () => {
  const start = session('s1', '2026-12-30T00:00:05.000Z', { title: 'reply' })
  const stale = session('s1', '2026-12-30T00:00:04.000Z', { title: 'stale' })
  assert.equal(applySessionEvent(start, 's1', { type: 'session', session: stale }), start)
})
