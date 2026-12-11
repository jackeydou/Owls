import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const agents = await import(
  `${new URL('../../src/shared/agents.ts', import.meta.url).href}?ts=${Date.now()}`
)
const choice = createRequire(import.meta.url)('../../out/main/app/runtime.js')

const noPick = { models: [], effort: null }

test('the agent order lists every agent, and agents missing from it are in use', () => {
  const order = [{ id: 'cursor', on: false }]
  assert.deepEqual(agents.fullOrder(order), [
    { id: 'cursor', on: false },
    { id: 'codex', on: true },
    { id: 'claude-code', on: true },
    { id: 'antigravity', on: true }
  ])
  assert.deepEqual(agents.usableAgents(order), ['codex', 'claude-code', 'antigravity'])
  const allOff = agents.providerSchema.options.map((id) => ({ id, on: false }))
  assert.deepEqual(agents.usableAgents(allOff), agents.providerSchema.options)
})

test('turning an agent on puts it after the last agent in use; off keeps its place', () => {
  const order = [
    { id: 'claude-code', on: true },
    { id: 'codex', on: false },
    { id: 'cursor', on: true },
    { id: 'antigravity', on: false }
  ]
  assert.deepEqual(
    agents.setAgentOn([...order].reverse(), 'codex', true).map((a) => a.id),
    ['antigravity', 'cursor', 'claude-code', 'codex']
  )
  assert.deepEqual(
    agents.setAgentOn(order, 'antigravity', true).map((a) => a.id),
    ['claude-code', 'codex', 'cursor', 'antigravity']
  )
  assert.deepEqual(agents.setAgentOn(order, 'claude-code', false)[0], {
    id: 'claude-code',
    on: false
  })
})

test('reordering the visible agents keeps hidden ones in their slots', () => {
  const order = [
    { id: 'claude-code', on: true },
    { id: 'codex', on: false },
    { id: 'cursor', on: true },
    { id: 'antigravity', on: true }
  ]
  assert.deepEqual(
    agents.reorderVisible(order, ['antigravity', 'claude-code', 'cursor']).map((a) => a.id),
    ['antigravity', 'codex', 'claude-code', 'cursor']
  )
})

test('a project follows the app order and settings until it sets its own', () => {
  const defaults = [{ id: 'cursor', on: true }]
  const own = {
    custom: true,
    order: [{ id: 'codex', on: true }],
    picks: { ...agents.defaultProjectAgents.picks, codex: { models: ['gpt-6'], effort: 'high' } }
  }
  assert.equal(agents.projectOrder(null, defaults), defaults)
  assert.equal(agents.projectOrder({ ...own, custom: false }, defaults), defaults)
  assert.deepEqual(agents.projectOrder(own, defaults), own.order)
  assert.deepEqual(agents.projectPick({ ...own, custom: false }, 'codex'), noPick)
  assert.deepEqual(agents.projectPick(own, 'codex'), { models: ['gpt-6'], effort: 'high' })
  const tooMany = { ...own, picks: { ...own.picks, codex: { models: ['a', 'a'], effort: null } } }
  assert.equal(agents.projectAgentsSchema.safeParse(tooMany).success, false)
  const old = { order: [], models: { codex: [{ id: 'x', on: true }] } }
  assert.equal(agents.projectAgentsSchema.safeParse(old).success, false)
})

function context(overrides = {}) {
  const model = (id, efforts = []) => ({ id, name: id, efforts, isDefault: false })
  return {
    order: [],
    pick: () => noPick,
    agents: {
      ...agents.defaultAgentConfigs,
      codex: { ...agents.defaultAgentConfigs.codex, model: 'gpt-a', effort: 'low' }
    },
    ready: (p) => p === 'codex',
    models: () => [model('gpt-a', ['low', 'high']), model('gpt-b', ['high'])],
    ...overrides
  }
}

test('the model is the one asked for, then the project list, then the agent setting', () => {
  const pick = () => ({ models: ['gpt-b', 'gpt-a'], effort: 'high' })
  assert.deepEqual(choice.chooseAgent({}, context()), {
    provider: 'codex',
    permission: 'workspace-write',
    model: 'gpt-a',
    effort: 'low'
  })
  assert.equal(choice.chooseAgent({}, context({ pick })).model, 'gpt-b')
  assert.equal(choice.chooseAgent({}, context({ pick })).effort, 'high')
  const asked = choice.chooseAgent({ model: 'gpt-a' }, context({ pick }))
  assert.deepEqual([asked.model, asked.effort], ['gpt-a', 'high'])
  const stale = () => ({ models: ['gone'], effort: null })
  assert.equal(choice.chooseAgent({}, context({ pick: stale })).model, 'gpt-a')
  const listed = () => ({ models: ['gone', 'gpt-b'], effort: null })
  assert.equal(choice.chooseAgent({}, context({ pick: listed })).model, 'gpt-b')
  assert.throws(
    () => choice.chooseAgent({ model: 'gpt-a' }, context({ pick: listed })),
    (error) => error.code === 'invalid_request',
    'a model outside the project list is refused'
  )
})

test('an effort is dropped on a model that does not offer it', () => {
  const result = choice.chooseAgent({ model: 'gpt-b' }, context())
  assert.deepEqual([result.model, result.effort], ['gpt-b', null])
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
