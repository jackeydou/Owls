import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const { settingsSchema, settingsUpdateSchema, startupGuide } = createRequire(import.meta.url)(
  '../../out/main/app/runtime.js'
)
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
