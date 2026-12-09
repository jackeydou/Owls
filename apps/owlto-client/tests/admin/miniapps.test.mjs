import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { openSqlite } from '../fixtures/sqlite.mjs'

const require = createRequire(import.meta.url)
const {
  CodexService,
  MiniappAi,
  MiniappBridge,
  MiniappStore,
  OwltoStore,
  artifactLine,
  miniappTools,
  workerReportSchema
} = require('../../out/main/app/runtime.js')

const MIGRATIONS = resolve(dirname(fileURLToPath(import.meta.url)), '../../migrations')

function tempStore(t) {
  const root = mkdtempSync(join(tmpdir(), 'owlto-miniapps-'))
  const client = openSqlite(join(root, 'owlto.db'))
  t.after(() => {
    client.close()
    rmSync(root, { recursive: true, force: true })
  })
  return { root, store: new OwltoStore(client, MIGRATIONS) }
}

/** An engine that calls the tools it was given with `answers`, in order, then completes. */
function fakeEngine(answers, seen = {}) {
  return (request) => {
    seen.request = request
    return {
      async run(input) {
        seen.text = input.text
        const tool = request.tools[0]
        seen.errors = []
        for (const answer of answers) {
          try {
            await tool.execute(answer)
          } catch (error) {
            seen.errors.push(error.message)
          }
        }
        return { status: 'completed', error: null, native: { kind: 'none' } }
      },
      async steer() {
        return 'not_running'
      },
      abort() {}
    }
  }
}

test('app artifacts parse and show their title and id', () => {
  const report = workerReportSchema.parse({
    status: 'done',
    summary: 'Made it.',
    artifacts: [{ kind: 'app', ref: 'english-grammar', title: 'English Grammar' }]
  })
  assert.equal(artifactLine(report.artifacts[0]), 'app:"English Grammar" english-grammar')
})

test('the app tools pass ids through and trim long build logs', async () => {
  const calls = []
  const tools = miniappTools({
    list: () => [{ id: 'a', name: 'A', builtAt: null }],
    create: (appId, name) => {
      calls.push(['create', appId, name])
      return { appId, folder: `/apps/${appId}`, files: ['owlto.app.json'] }
    },
    build: async (appId) => ({ appId, ok: false, durationMs: 5, log: 'x'.repeat(20_000) }),
    reportProblem: () => null
  })
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ['app_build', 'app_create', 'app_list']
  )
  const [build, create, list] = tools
  const created = await create.call({ appId: 'english-grammar', name: '  English Grammar ' })
  assert.equal(created.ok, true)
  assert.deepEqual(calls, [['create', 'english-grammar', 'English Grammar']])
  const bad = await create.call({ appId: 'Not Kebab', name: 'x' })
  assert.equal(bad.ok, false)
  const built = JSON.parse((await build.call({ appId: 'a' })).text)
  assert.equal(built.ok, false)
  assert.equal(built.log.length, 8_000)
  assert.deepEqual(JSON.parse((await list.call({})).text), [{ id: 'a', name: 'A', builtAt: null }])
})

test('mini app storage keeps each app to its own keys and limits', (t) => {
  const { store } = tempStore(t)
  const kv = new MiniappStore(store.db)
  kv.set('one', 'b', { n: 1 })
  kv.set('one', 'a', [1, 2])
  kv.set('two', 'a', 'other')
  assert.deepEqual(kv.get('one', 'b'), { n: 1 })
  assert.deepEqual(kv.keys('one'), ['a', 'b'])
  assert.equal(kv.get('one', 'missing'), null)
  kv.delete('one', 'b')
  assert.deepEqual(kv.keys('one'), ['a'])
  assert.equal(kv.get('two', 'a'), 'other')
  assert.throws(() => kv.set('one', 'big', 'x'.repeat(1_000_001)), /at most 1 MB/)
  assert.equal(kv.granted('one', 'ai'), false)
  kv.grant('one', 'ai')
  kv.grant('one', 'ai')
  assert.equal(kv.granted('one', 'ai'), true)
  assert.equal(kv.granted('two', 'ai'), false)
})

test('AI asks once per app, remembers a yes, and stops asking after a no', async (t) => {
  const { store } = tempStore(t)
  const kv = new MiniappStore(store.db)
  const ai = new MiniappAi({
    engine: fakeEngine([{ text: 'hi there friend' }]),
    choice: () => ({ provider: 'claude-code', model: null })
  })
  const bridge = new MiniappBridge(kv, ai)
  let asked = 0
  const yes = async () => {
    asked += 1
    return true
  }
  const no = async () => {
    asked += 1
    return false
  }
  // Two calls while the question is up share one question.
  const both = await Promise.all([
    bridge.call('allowed', 'ai.complete', { prompt: 'Say hi' }, yes),
    bridge.call('allowed', 'ai.complete', { prompt: 'Say hi' }, yes)
  ])
  assert.deepEqual(both, ['hi there friend', 'hi there friend'])
  assert.equal(asked, 1)
  await bridge.call('allowed', 'ai.complete', { prompt: 'Again' }, yes)
  assert.equal(asked, 1)
  assert.equal(kv.granted('allowed', 'ai'), true)

  await assert.rejects(bridge.call('declined', 'ai.complete', { prompt: 'x' }, no), /did not allow/)
  await assert.rejects(
    bridge.call('declined', 'ai.complete', { prompt: 'x' }, yes),
    /did not allow/
  )
  assert.equal(asked, 2)

  await assert.rejects(bridge.call('allowed', 'fs.read', {}, yes), /no method/)
  await assert.rejects(bridge.call('allowed', 'storage.get', { key: '' }, yes), /Invalid arguments/)
  await bridge.call('allowed', 'storage.set', { key: 'k', value: 3 }, yes)
  assert.equal(await bridge.call('allowed', 'storage.get', { key: 'k' }, yes), 3)
})

test('ai.json sends bad answers back to the model and returns the fixed one', async () => {
  const seen = {}
  const schema = {
    type: 'object',
    properties: { subject: { type: 'string' }, verb: { type: 'string' } },
    required: ['subject', 'verb']
  }
  const ai = new MiniappAi({
    engine: fakeEngine(
      [{ value: { subject: 'She' } }, { value: { subject: 'She', verb: 'runs' } }],
      seen
    ),
    choice: () => ({ provider: 'codex', model: 'gpt-fast' })
  })
  const value = await ai.json('app', 'Parse: She runs.', schema, 'You teach grammar.')
  assert.deepEqual(value, { subject: 'She', verb: 'runs' })
  assert.equal(seen.errors.length, 1)
  assert.match(seen.errors[0], /Invalid answer/)
  assert.equal(seen.request.provider, 'codex')
  assert.equal(seen.request.model, 'gpt-fast')
  assert.deepEqual(
    seen.request.tools.map((tool) => tool.name),
    ['answer']
  )
  assert.match(seen.text, /Instructions from the app:\nYou teach grammar\./)
  await assert.rejects(
    new MiniappAi({
      engine: fakeEngine([]),
      choice: () => ({ provider: 'codex', model: 'gpt-fast' })
    }).complete('app', 'x', null),
    /without an answer/
  )
  await assert.rejects(
    new MiniappAi({
      engine: () => ({ code: 'claude_not_connected', message: '' }),
      choice: () => ({ provider: 'claude-code', model: null })
    }).complete('app', 'x', null),
    /Claude Code is not connected/
  )
})

test('the Apps project is created once, moves with its folder, cannot be removed, and hides with its experiment', (t) => {
  const { root, store } = tempStore(t)
  const codex = new CodexService(store, () => {})
  const first = join(root, 'apps')
  const second = join(root, 'elsewhere')
  mkdirSync(first)
  mkdirSync(second)
  const apps = codex.ensureAppsProject(first)
  assert.equal(apps.fixed, 'apps')
  assert.equal(apps.path, realpathSync(first))
  assert.equal(codex.ensureAppsProject(first).id, apps.id)
  const moved = codex.ensureAppsProject(second)
  assert.equal(moved.id, apps.id)
  assert.equal(moved.path, realpathSync(second))
  assert.equal(store.allProjects().filter((p) => p.fixed === 'apps').length, 1)
  assert.throws(() => codex.removeProject(apps.id))
  // Hidden while the experiment is off; the row and its id stay for when it comes back on.
  assert.equal(
    store.projects().some((p) => p.id === apps.id),
    false
  )
  const settings = store.settings()
  store.saveSettings({ ...settings, experiments: { ...settings.experiments, miniapps: true } })
  assert.equal(
    store.projects().some((p) => p.id === apps.id),
    true
  )
})
