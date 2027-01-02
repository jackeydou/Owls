import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { showGuideEntry } from '../../src/renderer/src/onboarding/visibility.ts'
import { harness } from '../fixtures/router-harness.mjs'

const { settingsSchema, settingsUpdateSchema, startupGuide, withInitialRouter } = createRequire(
  import.meta.url
)('../../out/main/app/runtime.js')
const guide = settingsSchema.shape.guide.parse(undefined)
const initial = { guide, onboarding: 'pending' }

test('only the first snapshot of a new database opens setup, even with legacy pending status', () => {
  assert.deepEqual(guide, { step: 'agents', hidden: false, reviewed: false })
  const first = startupGuide(true)
  assert.equal(first(initial), true)
  assert.equal(first(initial), false)
  assert.equal(startupGuide(false)(initial), false)
  assert.equal(startupGuide(true)({ ...initial, guide: { ...guide, hidden: true } }), false)
  for (const onboarding of ['skipped', 'done'])
    assert.equal(startupGuide(true)({ ...initial, onboarding }), false)
})

test('guide progress, completion and hiding leave mixed model tiers in order', () => {
  const agentTiers = [
    { provider: 'codex', model: 'a', effort: 'high' },
    { provider: 'claude-code', model: 'b', effort: 'medium' },
    { provider: 'codex', model: 'c', effort: null }
  ]
  const previous = { ...initial, agentTiers }
  for (const onboarding of ['pending', 'skipped', 'done']) {
    for (const hidden of [true, false]) {
      const progress = { guide: { step: 'tiers', hidden, reviewed: true }, onboarding }
      const saved = { ...previous, ...settingsUpdateSchema.parse(progress) }
      assert.deepEqual(saved, { ...previous, ...progress })
      assert.equal(settingsUpdateSchema.safeParse({ ...progress, agentTiers: [] }).success, false)
    }
  }
  assert.equal(
    settingsUpdateSchema.safeParse({ ...initial, guide: { ...guide, step: 'unknown' } }).success,
    false
  )
})

function firstConnection(overrides = {}) {
  let settings = {
    initialRouterPending: true,
    router: { engine: 'claude-code', model: null, worktrees: true },
    agentTiers: [{ provider: 'cursor', model: 'other', effort: null }],
    ...overrides
  }
  const events = []
  const store = {
    settings: () => settings,
    saveSettings: (next) => {
      settings = next
      return next
    }
  }
  const start = () => withInitialRouter(store, (event) => events.push(event))
  let publish = start()
  return {
    store,
    events,
    restart: () => {
      publish = start()
    },
    send(type, status = 'ready', kind = 'signed-in') {
      publish({ type, connection: { status, account: { kind } } })
    }
  }
}

test('no default is set by detection, failed sign-in, or a disconnected agent', () => {
  const { store, send, events } = firstConnection()
  send('connection', 'connecting')
  send('connection', 'ready', 'signed-out')
  send('cursor-connection', 'error')
  send('claude-connection', 'disconnected')
  assert.equal(store.settings().initialRouterPending, true)
  assert.equal(
    events.some((e) => e.type === 'initial-router'),
    false
  )
})

test('first signed-in Codex becomes the new thread default before readiness, even after skipping', () => {
  const { store, send, events, restart } = firstConnection({
    onboarding: 'skipped',
    guide: { ...guide, step: 'projects' }
  })
  const before = store.settings()
  restart()
  send('connection')
  assert.deepEqual(store.settings(), {
    ...before,
    initialRouterPending: false,
    router: { ...before.router, engine: 'codex' }
  })
  assert.deepEqual(events[0], { type: 'initial-router', engine: 'codex' })
  assert.equal(events[1].type, 'connection')
  send('claude-connection')
  assert.equal(store.settings().router.engine, 'codex')
  restart()
  send('connection', 'disconnected')
  send('cursor-connection')
  assert.equal(store.settings().router.engine, 'codex')
})

test('a concurrent default connection wins if usable and falls back after failure', () => {
  for (const status of ['ready', 'error']) {
    const { store, send } = firstConnection()
    send('claude-connection', 'connecting')
    send('connection')
    assert.equal(store.settings().initialRouterPending, true)
    send('claude-connection', status)
    assert.equal(store.settings().router.engine, status === 'ready' ? 'claude-code' : 'codex')
    assert.equal(store.settings().initialRouterPending, false)
  }
})

test('upgrades and manual choices survive reopening, temporary disconnects and restarts', () => {
  const legacy = settingsSchema.shape.initialRouterPending.parse(undefined)
  assert.equal(legacy, false)
  const existing = firstConnection({ initialRouterPending: legacy, onboarding: 'pending' })
  existing.send('connection')
  assert.equal(existing.store.settings().router.engine, 'claude-code')
  const { store, send, restart } = firstConnection()
  send('connection')
  send('cursor-connection')
  const router = { engine: 'cursor', model: 'selected' }
  store.saveSettings({ ...store.settings(), router })
  send('cursor-connection', 'disconnected')
  restart()
  send('connection')
  assert.deepEqual(store.settings().router, router)
})

test('the saved first connection affects only future threads and leaves worker tiers alone', (t) => {
  const { service, settings, current } = harness([], {
    host: { settings: firstConnection().store.settings() }
  })
  t.after(() => service.close())
  const tiers = settings.agentTiers
  const publish = withInitialRouter(
    {
      settings: () => settings,
      saveSettings: (next) => Object.assign(settings, next)
    },
    () => {}
  )
  publish({ type: 'connection', connection: { status: 'ready', account: { kind: 'chatgpt' } } })
  const next = service.createThread({ projectId: null })
  assert.equal(current().engine, 'claude-code')
  assert.equal(next.engine, 'codex')
  assert.equal(next.model, null)
  assert.deepEqual(settings.agentTiers, tiers)
})

test('only a skipped, visible guide has a shortcut outside setup and settings', () => {
  const skipped = { ...initial, onboarding: 'skipped' }
  const hidden = { ...skipped, guide: { ...guide, hidden: true } }
  for (const view of ['chat', 'overview', 'projects', 'cards', 'automations']) {
    assert.equal(showGuideEntry(initial, view), false)
    assert.equal(showGuideEntry(skipped, view), true)
    assert.equal(showGuideEntry(hidden, view), false)
    assert.equal(showGuideEntry({ ...skipped, onboarding: 'done' }, view), false)
  }
  assert.equal(showGuideEntry(skipped, 'guide'), false)
  assert.equal(showGuideEntry(skipped, 'settings'), false)
})
