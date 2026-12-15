import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const agents = await import(
  `${new URL('../../../../packages/owlto-sdk/src/shared/agents.ts', import.meta.url).href}?ts=${Date.now()}`
)
const choice = createRequire(import.meta.url)('../../out/main/app/runtime.js')

test('without saved tiers every agent gets one row on its defaults', () => {
  assert.deepEqual(
    agents.effectiveTiers([]).map((t) => t.provider),
    agents.providerSchema.options
  )
  const own = [{ provider: 'codex', model: 'gpt-6', effort: 'high' }]
  assert.deepEqual(agents.effectiveTiers(own), own)
  assert.deepEqual(agents.tierAgents([...own, { ...own[0], model: 'gpt-5' }]), ['codex'])
})

test('a project follows the app tiers until it sets its own', () => {
  const defaults = [{ provider: 'cursor', model: null, effort: null }]
  const own = { custom: true, tiers: [{ provider: 'codex', model: 'gpt-6', effort: 'high' }] }
  assert.deepEqual(agents.projectTiers(null, defaults), defaults)
  assert.deepEqual(agents.projectTiers({ ...own, custom: false }, defaults), defaults)
  assert.deepEqual(agents.projectTiers(own, defaults), own.tiers)
  const old = { custom: true, order: [], picks: {} }
  assert.equal(agents.projectAgentsSchema.safeParse(old).success, false)
})

const tier = (provider, model = null, effort = null) => ({ provider, model, effort })

function context(overrides = {}) {
  const model = (id, efforts = []) => ({ id, name: id, efforts, isDefault: false })
  return {
    tiers: [tier('claude-code', 'opus', 'max'), tier('codex', 'gpt-b', 'high'), tier('codex')],
    agents: agents.defaultAgentConfigs,
    ready: (p) => p === 'codex',
    models: () => [model('gpt-a', ['low', 'high']), model('gpt-b', ['high'])],
    ...overrides
  }
}

test('the Router picks a tier; omitted, the first connected tier runs', () => {
  assert.deepEqual(choice.chooseAgent({}, context()), {
    provider: 'codex',
    permission: 'workspace-write',
    model: 'gpt-b',
    effort: 'high'
  })
  const third = choice.chooseAgent({ tier: 3 }, context())
  assert.deepEqual([third.model, third.effort], [null, null], "a null row uses the agent's own")
  assert.throws(
    () => choice.chooseAgent({ tier: 1 }, context()),
    (error) => error.code === 'provider_unavailable',
    'a tier on an agent that is not connected is refused'
  )
  assert.throws(
    () => choice.chooseAgent({ tier: 9 }, context()),
    (error) => error.code === 'invalid_request'
  )
})

test('a provider or @ pick limits the rows the worker may run on', () => {
  assert.equal(choice.chooseAgent({ provider: 'codex' }, context()).model, 'gpt-b')
  assert.equal(choice.chooseAgent({ picked: ['codex'], tier: 3 }, context()).model, null)
  assert.throws(
    () => choice.chooseAgent({ picked: ['codex'], tier: 1 }, context()),
    (error) => error.code === 'invalid_request'
  )
  assert.throws(
    () => choice.chooseAgent({ provider: 'cursor' }, context()),
    (error) => error.code === 'provider_unavailable'
  )
  assert.throws(
    () => choice.chooseAgent({ provider: 'claude-code', picked: ['codex'] }, context()),
    (error) => error.code === 'invalid_request'
  )
})

test('a tier model the agent dropped falls back, and an effort it lacks is dropped', () => {
  const gone = choice.chooseAgent({}, context({ tiers: [tier('codex', 'gone', 'high')] }))
  assert.deepEqual([gone.model, gone.effort], [null, 'high'])
  const noEffort = choice.chooseAgent({}, context({ tiers: [tier('codex', 'gpt-b', 'low')] }))
  assert.deepEqual([noEffort.model, noEffort.effort], ['gpt-b', null])
})

test("a permission asked for may not exceed the agent's setting", () => {
  assert.equal(choice.chooseAgent({ permission: 'read-only' }, context()).permission, 'read-only')
  assert.throws(
    () => choice.chooseAgent({ permission: 'full-access' }, context()),
    (error) => error.code === 'permission_not_allowed'
  )
})

test('Cursor offers only read only and full access, and old workspace settings load as full access', () => {
  assert.deepEqual(agents.agentPermissions('cursor'), ['read-only', 'full-access'])
  assert.deepEqual(agents.agentPermissions('codex'), [
    'read-only',
    'workspace-write',
    'full-access'
  ])
  assert.equal(agents.defaultAgentConfigs.cursor.permission, 'full-access')
  const saved = {
    ...agents.defaultAgentConfigs,
    cursor: { model: null, effort: null, permission: 'workspace-write' }
  }
  const parsed = agents.agentConfigsSchema.parse(saved)
  assert.equal(parsed.cursor.permission, 'full-access')
  assert.equal(parsed.codex.permission, 'workspace-write')
})
