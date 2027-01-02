import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

// The renderer's module imports the shared types' helpers through the app's alias.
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
    return next(specifier, context)
  }
})
const { applySession, KEPT_SESSIONS, keepSession, mergeSnapshot, placeSession, releaseSessions } =
  await import('../../src/renderer/src/app/session-entries.ts')

const full = (id, at, extra = {}) => ({
  id,
  updatedAt: at,
  status: 'idle',
  requests: [],
  items: [{ id: `${id}-item`, text: 'history' }],
  diff: 'diff',
  ...extra
})
const head = (id, at, extra = {}) => {
  const { items: _items, diff: _diff, ...rest } = full(id, at, extra)
  return rest
}
const whole = (sessions) => sessions.filter((s) => 'items' in s).map((s) => s.id)

test('an event keeps a conversation only while its session is active or kept', () => {
  const running = applySession(
    [head('a', '1'), head('b', '1')],
    full('a', '2', { status: 'running' }),
    []
  )
  assert.deepEqual(whole(running), ['a'])
  assert.deepEqual(
    running.map((s) => s.id),
    ['a', 'b'],
    'newest first'
  )
  // The turn ends: the conversation goes unless a panel opened it.
  assert.deepEqual(whole(applySession(running, full('a', '3'), [])), [])
  assert.deepEqual(whole(applySession(running, full('a', '3'), ['a'])), ['a'])
})

test('a head keeps the open requests the lists and the map show', () => {
  const requests = [
    { id: 'old', status: 'resolved' },
    { id: 'now', status: 'pending' }
  ]
  const [entry] = applySession([], full('a', '1', { requests }), [])
  assert.deepEqual(
    entry.requests.map((r) => r.id),
    ['now']
  )
})

test('only the sessions opened last stay whole, and active ones are never released', () => {
  let kept = []
  for (let i = 0; i <= KEPT_SESSIONS; i++) kept = keepSession(kept, `s${i}`)
  assert.equal(kept.length, KEPT_SESSIONS)
  assert.ok(!kept.includes('s0'))
  assert.equal(keepSession(kept, 's3')[0], 's3')
  assert.equal(keepSession(kept, 's3').length, KEPT_SESSIONS)
  const sessions = [full('s0', '1'), full('s1', '1', { status: 'waiting' }), full('s2', '1')]
  assert.deepEqual(whole(releaseSessions(sessions, ['s0', 's1'])), ['s1', 's2'])
  // Nothing to release leaves the list as it is, so nothing renders again.
  assert.equal(releaseSessions(sessions, ['s1']), sessions)
})

test('a loaded conversation loses to newer events and never brings a session back', () => {
  const loaded = full('a', '2', { title: 'loaded' })
  assert.deepEqual(placeSession([head('a', '2')], loaded), [loaded])
  const newer = [full('a', '3')]
  assert.equal(placeSession(newer, loaded), newer, 'an event overtook the reply')
  const same = [full('a', '2')]
  assert.equal(placeSession(same, loaded), same)
  const gone = [head('b', '1')]
  assert.equal(placeSession(gone, loaded), gone, 'removed while it loaded')
  assert.equal(placeSession([head('a', '3')], loaded), null, 'changed while it loaded')
})

test('a snapshot keeps newer entries and marks kept conversations that missed changes', () => {
  const current = [full('live', '5'), full('kept', '1', { title: 'old' }), full('other', '1')]
  const snapshot = [
    head('live', '4'),
    head('kept', '2', { title: 'new' }),
    head('other', '2'),
    full('active', '2', { status: 'running' })
  ]
  const { sessions, stale } = mergeSnapshot(current, snapshot, ['kept'])
  assert.deepEqual(stale, ['kept'])
  assert.equal(sessions[0], current[0])
  // The old conversation stays on screen under the new head until it is read again.
  assert.equal(sessions[1].title, 'new')
  assert.deepEqual(whole(sessions), ['live', 'kept', 'active'])
  const again = placeSession(sessions, full('kept', '2', { title: 'reloaded' }))
  assert.equal(again[1].title, 'reloaded')
})

test('a snapshot from a host that sends every session whole keeps them', () => {
  const { sessions, stale } = mergeSnapshot([head('a', '1')], [full('a', '1'), full('b', '1')], [])
  assert.deepEqual(whole(sessions), ['a', 'b'])
  assert.deepEqual(stale, [])
})
