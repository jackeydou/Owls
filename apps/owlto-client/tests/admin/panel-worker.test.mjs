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

test('session events keep another device’s sessions current', () => {
  const start = [session('s1', '2026-12-30T00:00:01.000Z')]
  const updated = applySessionEvent(start, {
    type: 'session',
    session: session('s1', '2026-12-30T00:00:02.000Z', { title: 'new' })
  })
  assert.equal(updated.length, 1)
  assert.equal(updated[0].title, 'new')
  const added = applySessionEvent(updated, {
    type: 'session',
    session: session('s2', '2026-12-30T00:00:03.000Z')
  })
  assert.deepEqual(
    added.map((s) => s.id),
    ['s2', 's1']
  )
  assert.deepEqual(
    applySessionEvent(added, { type: 'removed', sessionId: 's1' }).map((s) => s.id),
    ['s2']
  )
})

test('an older session event never replaces a newer snapshot', () => {
  const start = [session('s1', '2026-12-30T00:00:05.000Z', { title: 'snapshot' })]
  const after = applySessionEvent(start, {
    type: 'session',
    session: session('s1', '2026-12-30T00:00:04.000Z', { title: 'stale' })
  })
  assert.equal(after, start)
  // Events about other things leave the list untouched.
  assert.equal(applySessionEvent(start, { type: 'router', router: { id: 'r1' } }), start)
  assert.equal(applySessionEvent(start, { type: 'removed', sessionId: 'nope' }), start)
})
