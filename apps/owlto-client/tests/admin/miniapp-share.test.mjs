import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { loadRuntime, tempDir as mkTempDir, openTestStore } from '../fixtures/helpers.mjs'
import { cipher } from '../fixtures/router-store.mjs'

const {
  MiniappSharing,
  MiniappStore,
  collectShareFiles,
  freeAppId,
  newShareKeyPair,
  packShare,
  readShare,
  shareDigest,
  shareFingerprint,
  sharePathAllowed
} = loadRuntime()

const tempDir = (t) => mkTempDir(t, 'owlto-share-')

function write(root, path, text) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

const MANIFEST = JSON.stringify({
  name: 'Translator',
  permissions: ['ai', 'network'],
  network: { hosts: ['api.example.com'] }
})

/** An app folder with source, build output, and files a share must leave out. */
function appFolder(root, id = 'translator') {
  const dir = join(root, id)
  write(dir, 'owlto.app.json', MANIFEST)
  write(dir, 'src/main.tsx', 'export {}\n')
  write(dir, 'src/ui/App.tsx', 'export const App = () => null\n')
  write(dir, 'src/logo.png', Buffer.from([137, 80, 78, 71]))
  write(dir, 'src/.env', 'SECRET=1')
  write(dir, 'src/.DS_Store', 'x')
  write(dir, 'src/notes.sh', 'rm -rf /')
  write(dir, '.owlto/build/bundle.js', 'evil()')
  write(dir, 'dist/bundle.js', 'evil()')
  write(dir, 'node_modules/react/index.js', 'evil()')
  symlinkSync('/etc/hosts', join(dir, 'src', 'linked.ts'))
  return dir
}

const EXPORTED = new Date('2026-12-10T00:00:00Z')

const sharedText = (root, key = newShareKeyPair(), authorName = 'Yan', exportedAt = EXPORTED) =>
  packShare({
    appId: 'translator',
    authorName,
    files: collectShareFiles(appFolder(root)),
    key,
    exportedAt
  })

test('share collection, allowlist, and pack/read round-trip preserve source files and digest', (t) => {
  const root = tempDir(t)
  const files = collectShareFiles(appFolder(root))
  assert.deepEqual(
    files.map((file) => file.path),
    ['owlto.app.json', 'src/logo.png', 'src/main.tsx', 'src/ui/App.tsx']
  )
  for (const path of ['owlto.app.json', 'src/main.tsx', 'src/a/b.module.css', 'src/font.woff2'])
    assert.equal(sharePathAllowed(path), true, path)
  for (const path of [
    '.owlto/build/bundle.js',
    'dist/bundle.js',
    'src/../owlto.app.json',
    'src/.hidden.ts',
    'src/run.sh',
    '/src/main.tsx',
    'src\\main.tsx',
    'package.json',
    'src'
  ])
    assert.equal(sharePathAllowed(path), false, path)

  const key = newShareKeyPair()
  const app = readShare(
    packShare({ appId: 'translator', authorName: 'Yan', files, key, exportedAt: EXPORTED })
  )
  assert.equal(app.appId, 'translator')
  assert.equal(app.authorName, 'Yan')
  assert.equal(app.authorKey, key.publicKey)
  assert.deepEqual(app.manifest.permissions, ['ai', 'network'])
  assert.equal(app.files.find((f) => f.path === 'src/main.tsx').data.toString(), 'export {}\n')
  assert.equal(app.digest, shareDigest(app.files))
  assert.match(shareFingerprint(key.publicKey), /^[0-9A-F]{4}( [0-9A-F]{4}){3}$/)
})

const refusal = (text) => {
  try {
    readShare(text)
  } catch (error) {
    return error.problem
  }
  return null
}

test('any change on the way is refused', (t) => {
  const share = JSON.parse(sharedText(tempDir(t)))
  const edit = (change) => {
    const copy = structuredClone(share)
    change(copy)
    return JSON.stringify(copy)
  }
  const evil = Buffer.from('steal()').toString('base64')
  const cases = [
    [
      (s) => {
        s.files['src/main.tsx'] = evil
      },
      'tampered'
    ],
    [
      (s) => {
        s.files['src/main.tsx'] = evil
        s.digest = shareDigest(
          Object.entries(s.files).map(([path, data]) => ({
            path,
            data: Buffer.from(data, 'base64')
          }))
        )
      },
      'badSignature'
    ],
    [(s) => (s.author.name = 'Someone else'), 'badSignature'],
    [(s) => (s.app.id = 'translator-pro'), 'badSignature'],
    [(s) => (s.app.exportedAt = '2027-01-01T00:00:00.000Z'), 'badSignature'],
    [(s) => (s.author.key = newShareKeyPair().publicKey), 'badSignature'],
    [(s) => (s.files['.owlto/build/bundle.js'] = evil), 'badPath'],
    [(s) => (s.files['src/../../x.ts'] = evil), 'badPath'],
    [(s) => (s.format = 1), 'notShare'],
    [(s) => (s.files['src/main.tsx'] = `${s.files['src/main.tsx']}\n`), 'notShare']
  ]
  for (const [mutate, problem] of cases) assert.equal(refusal(edit(mutate)), problem)
  assert.equal(refusal('not json'), 'notShare')
})

test('a share an author signed whole still needs a manifest and entry', (t) => {
  const dir = appFolder(tempDir(t))
  const key = newShareKeyPair()
  const files = collectShareFiles(dir).filter((file) => file.path !== 'src/main.tsx')
  assert.equal(
    refusal(packShare({ appId: 'translator', authorName: null, files, key, exportedAt: EXPORTED })),
    'missingEntry'
  )
  const broken = collectShareFiles(dir).map((file) =>
    file.path === 'owlto.app.json' ? { ...file, data: Buffer.from('{"name": 3}') } : file
  )
  assert.equal(
    refusal(
      packShare({ appId: 'translator', authorName: null, files: broken, key, exportedAt: EXPORTED })
    ),
    'badManifest'
  )
})

test('a taken id gets the first free numbered one, within the id length', () => {
  const taken = new Set(['notes', 'notes-2'])
  assert.equal(
    freeAppId('notes', (id) => taken.has(id)),
    'notes-3'
  )
  assert.equal(
    freeAppId('fresh', (id) => taken.has(id)),
    'fresh'
  )
  const long = 'a'.repeat(64)
  const next = freeAppId(long, (id) => id === long)
  assert.equal(next.length, 64)
  assert.ok(next.endsWith('-2'))
})

function sharing(t, { buildOk = true } = {}) {
  const state = { buildOk }
  const { dir: root, store: owlto } = openTestStore(t, 'owlto-share-')
  const home = join(root, 'Apps')
  mkdirSync(home)
  const store = new MiniappStore(owlto.db)
  const seen = { built: [], removed: [], forgotten: [] }
  const miniapps = {
    appsFolder: () => home,
    folder: (id) => join(home, id),
    build: async (appId) => {
      seen.built.push(appId)
      const ok = state.buildOk
      return { appId, ok, durationMs: 1, log: ok ? '' : 'error: nope' }
    },
    remove: async (appId) => {
      seen.removed.push(appId)
      rmSync(join(home, appId), { recursive: true, force: true })
    }
  }
  const service = new MiniappSharing({
    miniapps,
    store,
    cipher,
    authorName: () => 'Yan',
    forgetSession: (id) => seen.forgotten.push(id),
    now: () => new Date('2026-12-12T00:00:00Z')
  })
  return { root, home, store, seen, service, state }
}

test('an imported app installs under a free id, from source only, with nothing allowed', async (t) => {
  const { root, home, store, seen, service } = sharing(t)
  const text = sharedText(join(root, 'author'))
  // The receiver already has an app by that id, and rows left by one deleted by hand.
  appFolder(home)
  store.grant('translator-2', 'ai')
  const opened = await service.open(text)
  assert.equal(opened.kind, 'ready')
  const { preview } = opened
  assert.equal(preview.appId, 'translator-2')
  assert.equal(preview.sharedId, 'translator')
  assert.equal(preview.name, 'Translator')
  assert.equal(preview.author.name, 'Yan')
  assert.equal(preview.mine, false)
  assert.deepEqual(preview.permissions, ['ai', 'network'])
  assert.deepEqual(preview.hosts, ['api.example.com'])
  assert.equal(preview.files, 4)

  assert.deepEqual(await service.install(preview.token), {
    kind: 'imported',
    appId: 'translator-2'
  })
  const dir = join(home, 'translator-2')
  assert.deepEqual(readdirSync(join(dir, 'src')).sort(), ['logo.png', 'main.tsx', 'ui'])
  assert.equal(existsSync(join(dir, '.owlto', 'build')), false)
  const source = JSON.parse(readFileSync(join(dir, '.owlto', 'source.json'), 'utf8'))
  assert.equal(source.sharedId, 'translator')
  assert.equal(source.author.name, 'Yan')
  assert.equal(store.granted('translator-2', 'ai'), false)
  assert.deepEqual(seen.forgotten, ['translator-2'])
  assert.deepEqual(seen.built, ['translator-2'])
  // No staging folder is left behind, and a preview installs once.
  assert.deepEqual(readdirSync(home).sort(), ['translator', 'translator-2'])
  assert.deepEqual(await service.install(preview.token), { kind: 'expired' })
})

test('apps that fail to build are neither kept on install nor exported', async (t) => {
  const { root, home, seen, service } = sharing(t, { buildOk: false })
  const opened = await service.open(sharedText(join(root, 'author')))
  assert.equal((await service.install(opened.preview.token)).kind, 'buildFailed')
  assert.deepEqual(seen.removed, ['translator'])
  assert.deepEqual(readdirSync(home), [])
  appFolder(home)
  assert.equal((await service.pack('translator')).kind, 'buildFailed')
})

test('exports are signed with one stored key, and own files show as mine', async (t) => {
  const { home, store, service } = sharing(t)
  appFolder(home)
  const first = await service.pack('translator')
  assert.equal(first.kind, 'ready')
  assert.equal(first.fileName, 'translator.owltoapp')
  const second = await service.pack('translator')
  const key = store.shareKey()
  assert.notEqual(key.secret, (await cipher.decrypt(key.secret)).plain)
  assert.equal(readShare(first.text).authorKey, key.publicKey)
  assert.equal(readShare(second.text).authorKey, key.publicKey)
  const opened = await service.open(first.text)
  assert.equal(opened.preview.mine, true)
  assert.equal(opened.preview.appId, 'translator-2')
})

/** A second version of the author's app: a changed entry, a new file, one dropped, and new asks. */
function versionTwo(root) {
  const dir = join(root, 'v2', 'translator')
  write(
    dir,
    'owlto.app.json',
    JSON.stringify({
      name: 'Translator 2',
      permissions: ['ai', 'network', 'screen'],
      network: { hosts: ['api.example.com', 'cdn.example.com'] }
    })
  )
  write(dir, 'src/main.tsx', 'export const v = 2\n')
  write(dir, 'src/ui/App.tsx', 'export const App = () => null\n')
  write(dir, 'src/extra.ts', 'export {}\n')
  return collectShareFiles(dir)
}

async function installed(t, options) {
  const context = sharing(t, options)
  const key = newShareKeyPair()
  const opened = await context.service.open(sharedText(join(context.root, 'author'), key))
  assert.equal(opened.preview.update, null)
  await context.service.install(opened.preview.token)
  return { ...context, key }
}

test('a later export by the same key updates the app, keeping its data and settings', async (t) => {
  const { root, home, store, service, key } = await installed(t)
  store.set('translator', 'notes', ['kept'])
  store.grant('translator', 'ai')
  store.saveSettings('translator', {
    ...store.settings('translator'),
    hosts: ['api.example.com'],
    perDay: 50
  })
  // Changed here since it was imported.
  write(join(home, 'translator'), 'src/mine.ts', 'export {}\n')
  const text = packShare({
    appId: 'translator',
    authorName: 'Yan',
    files: versionTwo(root),
    key,
    exportedAt: new Date('2026-12-11T00:00:00Z')
  })
  const opened = await service.open(text)
  assert.equal(opened.kind, 'ready')
  assert.deepEqual(opened.preview.update, {
    appId: 'translator',
    name: 'Translator',
    addedPermissions: ['screen'],
    addedHosts: ['cdn.example.com'],
    files: { added: 1, changed: 2, removed: 2 },
    locallyModified: true
  })
  assert.deepEqual(await service.install(opened.preview.token), {
    kind: 'updated',
    appId: 'translator'
  })
  const dir = join(home, 'translator')
  assert.equal(readFileSync(join(dir, 'src/main.tsx'), 'utf8'), 'export const v = 2\n')
  assert.equal(existsSync(join(dir, 'src/logo.png')), false)
  assert.equal(existsSync(join(dir, 'src/mine.ts')), false)
  assert.equal(
    JSON.parse(readFileSync(join(dir, '.owlto/source.json'), 'utf8')).exportedAt,
    '2026-12-11T00:00:00.000Z'
  )
  // Data, settings, and the grant it still declares stay; what is new is not allowed.
  assert.deepEqual(store.get('translator', 'notes'), ['kept'])
  assert.equal(store.settings('translator').perDay, 50)
  assert.deepEqual(store.settings('translator').hosts, ['api.example.com'])
  assert.deepEqual(store.grants('translator'), ['ai'])
  assert.deepEqual(readdirSync(home), ['translator'])
})

test('an update drops grants and hosts the new version no longer declares', async (t) => {
  const { root, store, service, key } = await installed(t)
  store.grant('translator', 'ai')
  store.saveSettings('translator', { ...store.settings('translator'), hosts: ['api.example.com'] })
  const dir = join(root, 'v3', 'translator')
  write(dir, 'owlto.app.json', JSON.stringify({ name: 'Translator', permissions: [] }))
  write(dir, 'src/main.tsx', 'export {}\n')
  const opened = await service.open(
    packShare({
      appId: 'translator',
      authorName: 'Yan',
      files: collectShareFiles(dir),
      key,
      exportedAt: new Date('2026-12-11T00:00:00Z')
    })
  )
  assert.equal(opened.preview.update.locallyModified, false)
  await service.install(opened.preview.token)
  assert.deepEqual(store.grants('translator'), [])
  assert.deepEqual(store.settings('translator').hosts, [])
})

test('older exports are refused and another key installs beside the existing app', async (t) => {
  const { root, home, service, key } = await installed(t)
  const again = await service.open(sharedText(join(root, 'again'), key))
  assert.deepEqual(again, { kind: 'invalid', problem: 'notNewer' })
  const older = await service.open(
    sharedText(join(root, 'older'), key, 'Yan', new Date('2026-12-01T00:00:00Z'))
  )
  assert.deepEqual(older, { kind: 'invalid', problem: 'notNewer' })
  const other = await service.open(
    sharedText(join(root, 'other'), newShareKeyPair(), 'Yan', new Date('2026-12-11T00:00:00Z'))
  )
  assert.equal(other.preview.update, null)
  assert.equal(other.preview.appId, 'translator-2')
  await service.install(other.preview.token)
  assert.deepEqual(readdirSync(home).sort(), ['translator', 'translator-2'])
})

test('an update that does not build leaves the installed version as it was', async (t) => {
  const { root, home, store, service, state, key } = await installed(t)
  store.set('translator', 'notes', ['kept'])
  const before = readFileSync(join(home, 'translator', 'src/main.tsx'), 'utf8')
  const opened = await service.open(
    packShare({
      appId: 'translator',
      authorName: 'Yan',
      files: versionTwo(root),
      key,
      exportedAt: new Date('2026-12-11T00:00:00Z')
    })
  )
  state.buildOk = false
  const result = await service.install(opened.preview.token)
  assert.equal(result.kind, 'buildFailed')
  assert.equal(readFileSync(join(home, 'translator', 'src/main.tsx'), 'utf8'), before)
  assert.equal(
    JSON.parse(readFileSync(join(home, 'translator', '.owlto/source.json'), 'utf8')).exportedAt,
    EXPORTED.toISOString()
  )
  assert.deepEqual(store.get('translator', 'notes'), ['kept'])
  assert.deepEqual(readdirSync(home), ['translator'])
})
