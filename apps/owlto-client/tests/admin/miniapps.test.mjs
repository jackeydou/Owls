import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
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
  MiniappService,
  MiniappStore,
  OwltoStore,
  artifactLine,
  removeMiniapp,
  isMiniappHotkey,
  miniappAppearance,
  miniappHostSchema,
  miniappImage,
  miniappManifestSchema,
  miniappTools,
  saveMiniappSettings,
  sandboxedCsp,
  withMiniappAppearance,
  workerReportSchema
} = require('../../out/main/app/runtime.js')

const MIGRATIONS = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/owlto-sdk/migrations'
)

function tempStore(t) {
  const root = mkdtempSync(join(tmpdir(), 'owlto-miniapps-'))
  const client = openSqlite(join(root, 'owlto.db'))
  t.after(() => {
    client.close()
    rmSync(root, { recursive: true, force: true })
  })
  return { root, store: new OwltoStore(client, MIGRATIONS) }
}

/**
 * An engine that calls its first tool with `answers`, in order, and writes `texts` as its
 * reply, each first half-written and then whole. It reports `usage` once.
 */
function fakeEngine(answers, seen = {}, { texts = [], usage = null } = {}) {
  return (request) => {
    seen.request = request
    return {
      async run(input, sink) {
        seen.text = input.text
        seen.attachments = input.attachments.map((file) => ({
          ...file,
          existed: existsSync(file.path)
        }))
        seen.errors = []
        for (const answer of answers) {
          try {
            await request.tools[0].execute(answer)
          } catch (error) {
            seen.errors.push(error.message)
          }
        }
        for (const [index, text] of texts.entries()) {
          const id = `item-${index}`
          const base = { id, kind: 'assistant', detail: '', turnId: input.batchId }
          sink.item({ ...base, status: 'running', text: text.slice(0, Math.ceil(text.length / 2)) })
          sink.item({ ...base, status: 'completed', text })
        }
        if (usage) sink.usage(usage)
        return { status: 'completed', error: null, native: { kind: 'none' } }
      },
      async steer() {
        return 'not_running'
      },
      abort() {}
    }
  }
}

/** A MiniappAi on `kv`'s settings and call log, with a scratch folder that is cleaned up. */
function aiFor(t, kv, engine, choice = () => ({ provider: 'claude-code', model: null })) {
  const scratch = mkdtempSync(join(tmpdir(), 'owlto-miniapp-ai-'))
  t.after(() => rmSync(scratch, { recursive: true, force: true }))
  return {
    scratch,
    ai: new MiniappAi({
      engine,
      choice,
      limits: (appId) => kv.settings(appId),
      log: kv,
      scratch: () => scratch
    })
  }
}

const declaresAi = () => ['ai']
/** Stands in for MiniappSystem: records what the bridge asked of it. */
function fakeSystem(seen = {}) {
  return {
    source: (appId) =>
      appId === 'none' ? null : { name: 'TextEdit', bundleId: 'com.apple.TextEdit' },
    selection: async (appId) => {
      seen.selection = appId
      return 'The cat sat.'
    },
    insertText: async (appId, text, hidePanel) => {
      seen.inserted = { appId, text }
      hidePanel()
    },
    captureScreen: async (window) => {
      seen.window = window
      return { image: 'data:image/jpeg;base64,AA==', width: 2, height: 1 }
    }
  }
}
const ONE_PIXEL_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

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
  kv.grant('one', 'selection')
  assert.deepEqual(kv.grants('one'), ['ai', 'selection'])
  assert.deepEqual(kv.grants('two'), [])
  assert.equal(kv.granted('two', 'ai'), false)
})

test('AI asks once per app, remembers a yes, and stops asking after a no', async (t) => {
  const { store } = tempStore(t)
  const kv = new MiniappStore(store.db)
  const { ai } = aiFor(t, kv, fakeEngine([], {}, { texts: ['hi there friend'] }))
  const bridge = new MiniappBridge(kv, ai, declaresAi, fakeSystem())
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
  // Taking it back, or forgetting a no, makes the app ask again.
  kv.revoke('allowed', 'ai')
  bridge.forgetDecline('declined', 'ai')
  await bridge.call('allowed', 'ai.complete', { prompt: 'x' }, yes)
  await bridge.call('declined', 'ai.complete', { prompt: 'x' }, yes)
  assert.equal(asked, 4)

  await assert.rejects(bridge.call('allowed', 'fs.read', {}, yes), /no method/)
  await assert.rejects(bridge.call('allowed', 'storage.get', { key: '' }, yes), /Invalid arguments/)
  await bridge.call('allowed', 'storage.set', { key: 'k', value: 3 }, yes)
  assert.equal(await bridge.call('allowed', 'storage.get', { key: 'k' }, yes), 3)
})

test('system calls need their declared permission and a yes, except naming the source app', async (t) => {
  const { store } = tempStore(t)
  const kv = new MiniappStore(store.db)
  const { ai } = aiFor(t, kv, fakeEngine([], {}, { texts: ['x'] }))
  const seen = {}
  const declared = (appId) => (appId === 'bare' ? [] : ['insert', 'screen', 'selection'])
  const bridge = new MiniappBridge(kv, ai, declared, fakeSystem(seen))
  const asked = []
  const answer = (allow) => async (capability) => {
    asked.push(capability)
    return allow
  }
  assert.deepEqual(await bridge.call('bare', 'system.frontmostApp', {}, answer(true)), {
    name: 'TextEdit',
    bundleId: 'com.apple.TextEdit'
  })
  assert.equal(await bridge.call('none', 'system.frontmostApp', {}, answer(true)), null)
  await assert.rejects(
    bridge.call('bare', 'system.selection', {}, answer(true)),
    /does not declare the "selection" permission/
  )
  assert.deepEqual(asked, [])
  assert.equal(await bridge.call('app', 'system.selection', {}, answer(true)), 'The cat sat.')
  assert.equal(await bridge.call('app', 'system.selection', {}, answer(false)), 'The cat sat.')
  assert.deepEqual(asked, ['selection'])
  let hidden = 0
  await assert.rejects(
    bridge.call('app', 'system.insertText', { text: 'Hi' }, answer(false), {
      hidePanel: () => hidden++
    }),
    /did not allow this app to write into other apps/
  )
  assert.equal(seen.inserted, undefined)
  await assert.rejects(
    bridge.call('app', 'system.insertText', { text: '' }, answer(true)),
    /Invalid arguments/
  )
  await assert.rejects(
    bridge.call('app', 'system.captureScreen', {}, answer(false)),
    /did not allow this app to capture the screen/
  )
  kv.grant('other', 'insert')
  kv.grant('other', 'screen')
  await bridge.call('other', 'system.insertText', { text: 'Hi' }, answer(false), {
    hidePanel: () => hidden++
  })
  assert.deepEqual(seen.inserted, { appId: 'other', text: 'Hi' })
  assert.equal(hidden, 1)
  const window = { id: 7 }
  const shot = await bridge.call('other', 'system.captureScreen', {}, answer(false), { window })
  assert.equal(shot.width, 2)
  assert.equal(seen.window, window)
  assert.deepEqual(kv.grants('app'), ['selection'])
})

test('an app that does not declare ai is refused before the user is asked', async (t) => {
  const { store } = tempStore(t)
  const kv = new MiniappStore(store.db)
  const { ai } = aiFor(t, kv, fakeEngine([], {}, { texts: ['x'] }))
  const bridge = new MiniappBridge(kv, ai, () => ['network'], fakeSystem())
  let asked = 0
  await assert.rejects(
    bridge.call('quiet', 'ai.complete', { prompt: 'x' }, async () => {
      asked += 1
      return true
    }),
    /does not declare the "ai" permission/
  )
  assert.equal(asked, 0)
})

test('ai.json sends bad answers back to the model and returns the fixed one', async (t) => {
  const { store } = tempStore(t)
  const kv = new MiniappStore(store.db)
  const seen = {}
  const schema = {
    type: 'object',
    properties: { subject: { type: 'string' }, verb: { type: 'string' } },
    required: ['subject', 'verb']
  }
  const { ai } = aiFor(
    t,
    kv,
    fakeEngine([{ value: { subject: 'She' } }, { value: { subject: 'She', verb: 'runs' } }], seen),
    () => ({ provider: 'codex', model: 'gpt-fast' })
  )
  const value = await ai.json({
    appId: 'app',
    prompt: 'Parse: She runs.',
    schema,
    system: 'You teach grammar.',
    images: []
  })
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
  const request = { appId: 'app', prompt: 'x', system: null, images: [] }
  await assert.rejects(aiFor(t, kv, fakeEngine([])).ai.complete(request), /without an answer/)
  await assert.rejects(
    aiFor(
      t,
      kv,
      () => ({ code: 'cursor_not_connected', message: '' }),
      () => ({
        provider: 'cursor',
        model: null
      })
    ).ai.complete(request),
    /Grok Build is not connected/
  )
})

test('ai.complete streams the reply as it is written and takes no tools', async (t) => {
  const { store } = tempStore(t)
  const kv = new MiniappStore(store.db)
  const seen = {}
  const { ai } = aiFor(t, kv, fakeEngine([], seen, { texts: ['Hello world', 'Second part'] }))
  const heard = []
  const text = await ai.complete({
    appId: 'app',
    prompt: 'Greet',
    system: null,
    images: [],
    onText: (so) => heard.push(so)
  })
  assert.equal(text, 'Hello world\n\nSecond part')
  assert.deepEqual(seen.request.tools, [])
  assert.ok(heard.length >= 1)
  assert.equal(heard.at(-1), 'Hello world\n\nSecond part')
  // Each update is the whole text so far, so it only grows.
  for (const [index, so] of heard.entries())
    if (index > 0) assert.ok(so.startsWith(heard[index - 1].slice(0, 5)))
})

test('images reach the engine as files and are removed after the request', async (t) => {
  const { store } = tempStore(t)
  const kv = new MiniappStore(store.db)
  const seen = {}
  const { ai, scratch } = aiFor(t, kv, fakeEngine([], seen, { texts: ['A dot.'] }))
  const bridge = new MiniappBridge(kv, ai, declaresAi, fakeSystem())
  kv.grant('app', 'ai')
  const answer = await bridge.call(
    'app',
    'ai.complete',
    { prompt: 'What is this?', images: [ONE_PIXEL_PNG] },
    async () => true
  )
  assert.equal(answer, 'A dot.')
  assert.equal(seen.attachments.length, 1)
  assert.equal(seen.attachments[0].mimeType, 'image/png')
  assert.equal(seen.attachments[0].existed, true)
  assert.deepEqual(readdirSync(scratch), [])
  assert.throws(() => miniappImage('data:image/svg+xml;base64,PHN2Zz4='), /PNG, JPEG, GIF, or WebP/)
  assert.throws(() => miniappImage('https://example.com/a.png'), /data: URLs/)
  await assert.rejects(
    bridge.call('app', 'ai.complete', { prompt: 'x', images: ['nope'] }, async () => true),
    /data: URLs/
  )
})

test("AI calls go in the call log and stop at the app's limits", async (t) => {
  const { store } = tempStore(t)
  const kv = new MiniappStore(store.db)
  kv.saveSettings('app', { ...kv.settings('app'), perMinute: 2 })
  const usage = {
    model: 'm',
    input: 10,
    output: 5,
    cacheRead: 2,
    cacheWrite: 1,
    reasoning: 0,
    costUsd: 0.01
  }
  const { ai } = aiFor(t, kv, fakeEngine([], {}, { texts: ['ok'], usage }), () => ({
    provider: 'codex',
    model: 'gpt-fast'
  }))
  const request = { appId: 'app', prompt: 'x', system: null, images: [] }
  await ai.complete(request)
  await ai.complete(request)
  await assert.rejects(ai.complete(request), /2 AI requests a minute/)
  const calls = kv.calls('app', 10)
  assert.equal(calls.length, 2)
  assert.equal(calls[0].status, 'ok')
  assert.equal(calls[0].method, 'ai.complete')
  assert.equal(calls[0].agent, 'codex')
  assert.equal(calls[0].model, 'gpt-fast')
  assert.equal(calls[0].inputTokens, 13)
  assert.equal(calls[0].outputTokens, 5)
  assert.equal(calls[0].costUsd, 0.01)
  assert.equal(kv.callsSince('app', 60_000), 2)
  assert.equal(kv.callsSince('other', 60_000), 0)
  // A failed call is logged with its reason.
  const failing = aiFor(t, kv, fakeEngine([])).ai
  await assert.rejects(failing.complete({ ...request, appId: 'flaky' }), /without an answer/)
  const [failed] = kv.calls('flaky', 10)
  assert.equal(failed.status, 'error')
  assert.match(failed.error, /without an answer/)
})

test('app settings save, keep their model only with an agent, and default otherwise', (t) => {
  const { store } = tempStore(t)
  const kv = new MiniappStore(store.db)
  assert.deepEqual(kv.settings('app'), {
    aiProvider: null,
    aiModel: null,
    perMinute: 10,
    perDay: 200,
    hosts: [],
    hotkey: null
  })
  kv.saveSettings('app', {
    aiProvider: 'cursor',
    aiModel: 'auto',
    perMinute: 20,
    perDay: 500,
    hosts: ['b.example.com', 'a.example.com', 'a.example.com'],
    hotkey: 'Alt+Space'
  })
  assert.deepEqual(kv.settings('app'), {
    aiProvider: 'cursor',
    aiModel: 'auto',
    perMinute: 20,
    perDay: 500,
    hosts: ['a.example.com', 'b.example.com'],
    hotkey: 'Alt+Space'
  })
  kv.saveSettings('app', { ...kv.settings('app'), aiProvider: null })
  assert.equal(kv.settings('app').aiModel, null)
})

test('hotkeys are modifiers in a fixed order and one key, or a function key alone', () => {
  for (const ok of [
    'Alt+Space',
    'Command+Shift+G',
    'Command+Control+Alt+Shift+K',
    'F5',
    'Control+/'
  ])
    assert.equal(isMiniappHotkey(ok), true, ok)
  for (const bad of [
    'G',
    'Space',
    'Shift+Command+G',
    'Alt+Alt+K',
    'Cmd+K',
    'Alt+',
    'Alt+Plus',
    'Hyper+K'
  ])
    assert.equal(isMiniappHotkey(bad), false, bad)
})

function appsHome(t, apps) {
  const home = mkdtempSync(join(tmpdir(), 'owlto-apps-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  for (const [id, manifest] of Object.entries(apps)) {
    mkdirSync(join(home, id))
    writeFileSync(join(home, id, 'owlto.app.json'), JSON.stringify(manifest))
  }
  return new MiniappService(() => home)
}

test("app pages follow Owlto's theme and language, with system following macOS", () => {
  assert.deepEqual(miniappAppearance({ theme: 'system', language: 'zh-CN' }, true), {
    theme: 'dark',
    locale: 'zh-CN'
  })
  assert.deepEqual(miniappAppearance({ theme: 'system', language: 'en' }, false), {
    theme: 'light',
    locale: 'en'
  })
  assert.deepEqual(miniappAppearance({ theme: 'light', language: 'en' }, true), {
    theme: 'light',
    locale: 'en'
  })
  const page = Buffer.from('<!doctype html>\n<html>\n<head></head>\n</html>\n')
  assert.equal(
    withMiniappAppearance(page, { theme: 'dark', locale: 'zh-CN' }).toString(),
    '<!doctype html>\n<html lang="zh-CN" data-theme="dark">\n<head></head>\n</html>\n'
  )
  const other = Buffer.from('<html lang="fr"><body></body></html>')
  assert.equal(withMiniappAppearance(other, { theme: 'dark', locale: 'en' }), other)
})

test('served app pages are marked with the current appearance, other files are not', async (t) => {
  // The real path: files are served only from inside it, and macOS's temp folder is a link.
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-apps-')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const build = join(home, 'notes', '.owlto', 'build')
  mkdirSync(build, { recursive: true })
  writeFileSync(join(home, 'notes', 'owlto.app.json'), JSON.stringify({ name: 'Notes' }))
  writeFileSync(join(build, 'index.html'), '<!doctype html>\n<html>\n</html>\n')
  writeFileSync(join(build, 'bundle.js'), 'console.log("<html>")\n')
  let appearance = { theme: 'light', locale: 'en' }
  const service = new MiniappService(
    () => home,
    () => {},
    () => {},
    () => [],
    () => appearance
  )
  const get = async (path) =>
    (await service.serve({ url: `owlto-miniapp://notes/${path}`, method: 'GET' })).text()
  assert.match(await get('index.html'), /<html lang="en" data-theme="light">/)
  appearance = { theme: 'dark', locale: 'zh-CN' }
  assert.match(await get('index.html'), /<html lang="zh-CN" data-theme="dark">/)
  assert.equal(await get('bundle.js'), 'console.log("<html>")\n')
  const unmarked = new MiniappService(() => home)
  assert.match(
    await (await unmarked.serve({ url: 'owlto-miniapp://notes/index.html', method: 'GET' })).text(),
    /<html>/
  )
})

test('an app opens as a panel when its manifest declares one, within size limits', (t) => {
  const service = appsHome(t, {
    plain: { name: 'Plain' },
    sized: { name: 'Sized', surfaces: { window: { size: { width: 2000, height: 100 } } } },
    launcher: { name: 'Launcher', surfaces: { panel: { size: { width: 720 } } } },
    bare: { name: 'Bare', surfaces: { panel: {} } }
  })
  assert.deepEqual(service.surface('plain'), { kind: 'window', size: { width: 420, height: 600 } })
  assert.deepEqual(service.surface('sized'), { kind: 'window', size: { width: 1600, height: 320 } })
  assert.deepEqual(service.surface('launcher'), {
    kind: 'panel',
    size: { width: 720, height: 420 }
  })
  assert.deepEqual(service.surface('bare'), { kind: 'panel', size: { width: 680, height: 420 } })
  assert.equal(
    miniappManifestSchema.safeParse({ name: 'x', surfaces: { panel: { size: { width: 'wide' } } } })
      .success,
    false
  )
})

test('two apps cannot share a hotkey, and saved hotkeys are listed for registering', (t) => {
  const { store } = tempStore(t)
  const kv = new MiniappStore(store.db)
  const service = appsHome(t, { one: { name: 'One' }, two: { name: 'Two' } })
  const settings = (hotkey) => ({ ...kv.settings('x'), hotkey })
  assert.deepEqual(saveMiniappSettings(service, kv, 'one', settings('Alt+Space')), {
    hostsChanged: false,
    hotkeyChanged: true
  })
  assert.throws(
    () => saveMiniappSettings(service, kv, 'two', settings('Alt+Space')),
    /“One” already uses/
  )
  assert.equal(saveMiniappSettings(service, kv, 'one', settings('Alt+Space')).hotkeyChanged, false)
  saveMiniappSettings(service, kv, 'two', settings('Command+Shift+G'))
  assert.deepEqual(kv.hotkeys(), [
    { appId: 'one', hotkey: 'Alt+Space' },
    { appId: 'two', hotkey: 'Command+Shift+G' }
  ])
  saveMiniappSettings(service, kv, 'one', settings(null))
  assert.deepEqual(kv.hotkeys(), [{ appId: 'two', hotkey: 'Command+Shift+G' }])
})

test('deleting an app removes its folder and all its data, and leaves other apps alone', async (t) => {
  const { store } = tempStore(t)
  const kv = new MiniappStore(store.db)
  const home = mkdtempSync(join(tmpdir(), 'owlto-apps-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  for (const id of ['gone', 'kept']) {
    mkdirSync(join(home, id, '.owlto', 'build'), { recursive: true })
    writeFileSync(join(home, id, 'owlto.app.json'), JSON.stringify({ name: id }))
    writeFileSync(join(home, id, '.owlto', 'build', 'index.html'), '<p>built</p>')
    kv.set(id, 'draft', { text: id })
    kv.grant(id, 'ai')
    kv.recordCall(id, {
      id: `${id}-call`,
      method: 'ai.complete',
      agent: 'codex',
      model: null,
      startedAt: new Date().toISOString(),
      durationMs: 5,
      status: 'ok',
      error: null,
      inputTokens: 1,
      outputTokens: 1,
      costUsd: null
    })
  }
  let changed = 0
  const service = new MiniappService(
    () => home,
    () => {},
    () => changed++
  )
  kv.saveSettings('gone', { ...kv.settings('gone'), hotkey: 'Alt+Space', hosts: ['a.example'] })
  kv.saveSettings('kept', { ...kv.settings('kept'), hotkey: 'Alt+K' })
  const seen = { closed: [], forgot: [], hotkeys: null }
  await removeMiniapp(
    {
      miniapps: service,
      store: kv,
      close: (id) => seen.closed.push(id),
      forget: (id) => seen.forgot.push(id),
      syncHotkeys: (entries) => {
        seen.hotkeys = entries
      }
    },
    'gone'
  )
  assert.equal(existsSync(join(home, 'gone')), false)
  assert.deepEqual(
    service.list().map((app) => app.id),
    ['kept']
  )
  assert.equal(changed, 1)
  assert.deepEqual(kv.keys('gone'), [])
  assert.deepEqual(kv.grants('gone'), [])
  assert.deepEqual(kv.calls('gone', 10), [])
  assert.deepEqual(kv.settings('gone').hosts, [])
  assert.equal(kv.settings('gone').hotkey, null)
  assert.deepEqual(seen.closed, ['gone'])
  assert.deepEqual(seen.forgot, ['gone'])
  assert.deepEqual(seen.hotkeys, [{ appId: 'kept', hotkey: 'Alt+K' }])
  // The other app keeps everything.
  assert.deepEqual(kv.get('kept', 'draft'), { text: 'kept' })
  assert.deepEqual(kv.grants('kept'), ['ai'])
  assert.equal(kv.calls('kept', 10).length, 1)
  assert.equal(existsSync(join(home, 'kept', '.owlto', 'build', 'index.html')), true)
})

test('deleting an app that is not there changes nothing', async (t) => {
  const { store } = tempStore(t)
  const kv = new MiniappStore(store.db)
  kv.set('ghost', 'k', 1)
  const service = appsHome(t, {})
  const deps = {
    miniapps: service,
    store: kv,
    close: () => {},
    forget: () => {},
    syncHotkeys: () => {}
  }
  await assert.rejects(removeMiniapp(deps, 'ghost'), /no mini app "ghost"/)
  assert.equal(kv.get('ghost', 'k'), 1)
  await assert.rejects(removeMiniapp(deps, '../escape'))
})

test('manifests may declare the system permissions', () => {
  const parsed = miniappManifestSchema.parse({
    name: 'Grammar',
    permissions: ['selection', 'insert', 'screen', 'selection']
  })
  assert.deepEqual(parsed.permissions, ['insert', 'screen', 'selection'])
  assert.equal(
    miniappManifestSchema.safeParse({ name: 'x', permissions: ['accessibility'] }).success,
    false
  )
})

test('manifests declare known permissions, and hosts only with network', () => {
  const ok = miniappManifestSchema.parse({
    name: ' Weather ',
    permissions: ['network', 'ai', 'ai'],
    network: { hosts: ['API.Example.com', '*.example.org'] },
    ai: { suggested: { agent: 'claude-code', model: 'sonnet' } },
    extra: true
  })
  assert.equal(ok.name, 'Weather')
  assert.deepEqual(ok.permissions, ['ai', 'network'])
  assert.deepEqual(ok.network.hosts, ['api.example.com', '*.example.org'])
  assert.equal(miniappManifestSchema.parse({ name: 'Plain' }).permissions.length, 0)
  assert.equal(
    miniappManifestSchema.safeParse({ name: 'x', permissions: ['camera'] }).success,
    false
  )
  const noNetwork = miniappManifestSchema.safeParse({
    name: 'x',
    network: { hosts: ['api.example.com'] }
  })
  assert.equal(noNetwork.success, false)
  assert.match(noNetwork.error.issues[0].message, /Add "network" to permissions/)
  for (const host of ['localhost', '127.0.0.1', 'https://a.com', 'a.com/path', 'a.com:8080'])
    assert.equal(miniappHostSchema.safeParse(host).success, false, host)
})

test('an app page may reach only its allowed hosts', () => {
  assert.match(sandboxedCsp(), /connect-src 'none'/)
  const csp = sandboxedCsp({ hosts: ['api.example.com', '*.example.org'] })
  assert.match(csp, /connect-src https:\/\/api\.example\.com https:\/\/\*\.example\.org(;|$)/)
  assert.match(csp, /img-src 'self' data: blob: https:\/\/api\.example\.com/)
  assert.doesNotMatch(csp, /connect-src[^;]*https:(;| )/)
})

test('the Apps project is created once, moves with its folder, cannot be removed, and hides while Mini apps are off', (t) => {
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
  // Mini apps are on by default. Turned off, the project hides; its row and id stay for
  // when they come back on.
  assert.equal(
    store.projects().some((p) => p.id === apps.id),
    true
  )
  const settings = store.settings()
  store.saveSettings({ ...settings, features: { ...settings.features, miniapps: false } })
  assert.equal(
    store.projects().some((p) => p.id === apps.id),
    false
  )
  store.saveSettings({ ...settings, features: { ...settings.features, miniapps: true } })
  assert.equal(
    store.projects().some((p) => p.id === apps.id),
    true
  )
})
