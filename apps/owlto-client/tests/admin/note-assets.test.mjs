import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { openSqlite } from '../fixtures/sqlite.mjs'

const require = createRequire(import.meta.url)
const {
  CardService,
  CardStore,
  checkNoteAssetFiles,
  directiveAppId,
  MESSAGE_DIRECTIVE_NAMES,
  noteAssetCsp,
  noteAssetSegments,
  noteAssetUrl,
  noteFrameHeight,
  publicWebRequestAllowed,
  OwltoStore,
  parseNoteDirective,
  pendingNotes,
  privateAddress,
  sandboxedNavigationAllowed,
  transferNotes
} = require('../../out/main/app/runtime.js')

const MIGRATIONS = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/owlto-sdk/migrations'
)
const NOW = new Date('2026-12-03T12:00:00.000Z')
const SOURCE = {
  kind: 'message',
  threadId: 't1',
  threadTitle: 'Charts',
  itemId: null,
  workerId: null
}

function setup(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-note-assets-')))
  const client = openSqlite(join(dir, 'owlto.db'))
  t.after(() => {
    client.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const notes = join(dir, 'notes')
  const store = new CardStore(new OwltoStore(client, MIGRATIONS), notes, () => NOW)
  const trashed = []
  const service = new CardService({
    store,
    projects: () => [],
    content: () => assert.fail('no capture expected'),
    changed: () => {},
    trash: async (path) => {
      const to = join(dir, 'Trash', `${trashed.length} ${basename(path)}`)
      mkdirSync(dirname(to), { recursive: true })
      renameSync(path, to)
      trashed.push(to)
    },
    now: () => NOW
  })
  return { dir, notes, service, trashed }
}

const agentNote = (service, files, body = '::html{src="chart.html" height=400}') =>
  service.addFromAgent({ title: 'Chart', body, tags: [], projectId: null, source: SOURCE, files })
const get = (service, url) => service.serveAsset({ url, method: 'GET' })

test('an app directive names a mini app by id, and only it reaches messages', () => {
  const app = parseNoteDirective('::app{id="english-grammar" title="英语语法"}')
  assert.deepEqual(app, { name: 'app', attrs: { id: 'english-grammar', title: '英语语法' } })
  assert.equal(directiveAppId(app), 'english-grammar')
  for (const line of [
    '::app{}',
    '::app{id=""}',
    '::app{id="English"}',
    '::app{id="../notes"}',
    '::app{id="a--b"}',
    `::app{id="${'a'.repeat(65)}"}`
  ])
    assert.equal(directiveAppId(parseNoteDirective(line)), null, line)
  assert.equal(directiveAppId(parseNoteDirective('::html{id="hello"}')), null)
  assert.deepEqual([...MESSAGE_DIRECTIVE_NAMES], ['app'])
})

test('a note directive line reads as a name and attributes, and nothing else does', () => {
  assert.deepEqual(parseNoteDirective('::html{src="chart.html" height=400}'), {
    name: 'html',
    attrs: { src: 'chart.html', height: '400' }
  })
  assert.deepEqual(parseNoteDirective('::html{src=\'a b.html\' title="Q3 plan"}  ').attrs, {
    src: 'a b.html',
    title: 'Q3 plan'
  })
  assert.deepEqual(parseNoteDirective('::html{}'), { name: 'html', attrs: {} })
  for (const line of [
    'html{src="a.html"}',
    ':html{src="a.html"}',
    ':::html{src="a.html"}',
    '::video{src="a.mp4"}',
    '::html{src="a.html" "loose"}',
    '::html{src="a.html"} trailing',
    ' ::html{src="a.html"}'
  ])
    assert.equal(parseNoteDirective(line), null, line)

  assert.deepEqual(noteAssetSegments('lib/app.js'), ['lib', 'app.js'])
  for (const path of [
    '',
    '/etc/hosts',
    '../x.html',
    'a/../b.html',
    'a//b',
    '.hidden',
    'https://x',
    'a\\b',
    'a.html?x'
  ])
    assert.equal(noteAssetSegments(path), null, path)
  assert.equal(
    noteAssetUrl('c_0123456789ab', 'my chart.html'),
    'owlto-note-asset://c_0123456789ab/my%20chart.html'
  )
  assert.equal(noteAssetUrl('C_0123456789AB', 'a.html'), null, 'only store-made ids')
  assert.equal(noteAssetUrl('c_0123456789ab', '../a.html'), null)

  assert.equal(noteFrameHeight(undefined), 320)
  assert.equal(noteFrameHeight('400'), 400)
  assert.equal(noteFrameHeight('5'), 80)
  assert.equal(noteFrameHeight('99999'), 2000)
  assert.equal(noteFrameHeight('tall'), 320)
})

test("agent files land in the note's assets folder and are served sandboxed, own files only", async (t) => {
  const { notes, service } = setup(t)
  const card = agentNote(service, [
    {
      path: 'chart.html',
      content: '<!doctype html><link rel="stylesheet" href="lib/app.css"><h1>Q3</h1>'
    },
    { path: 'lib/app.css', content: 'h1 { color: red }' }
  ])
  const folder = join(notes, 'assets', card.id)
  assert.equal(readFileSync(join(folder, 'lib', 'app.css'), 'utf8'), 'h1 { color: red }')
  assert.equal(card.body, '::html{src="chart.html" height=400}')

  const page = await get(service, `owlto-note-asset://${card.id}/chart.html`)
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('content-security-policy'), noteAssetCsp())
  assert.match(page.headers.get('content-type'), /^text\/html/)
  const html = await page.text()
  assert.ok(html.startsWith('<!doctype html><link'), 'the page is served as written')
  assert.match(html, /owlto-note-frame-height/, 'with the height script after it')
  const css = await get(service, `owlto-note-asset://${card.id}/lib/app.css`)
  assert.equal(await css.text(), 'h1 { color: red }', 'other files are served untouched')

  const other = agentNote(service, [{ path: 'secret.html', content: 'no' }])
  writeFileSync(join(notes, 'outside.html'), 'no')
  for (const url of [
    `owlto-note-asset://${card.id}/secret.html`,
    `owlto-note-asset://${card.id}/../${other.id}/secret.html`,
    `owlto-note-asset://${card.id}/%2e%2e/outside.html`,
    `owlto-note-asset://${card.id}/lib`,
    `owlto-note-asset://c_ffffffffffff/chart.html`,
    `owlto-preview://${card.id}/chart.html`
  ])
    assert.equal((await get(service, url)).status, 404, url)
  writeFileSync(join(folder, 'data.bin'), 'x')
  assert.equal(
    (await get(service, `owlto-note-asset://${card.id}/data.bin`)).status,
    404,
    'unknown type'
  )
  assert.equal(
    (await service.serveAsset({ url: `owlto-note-asset://${card.id}/chart.html`, method: 'POST' }))
      .status,
    404
  )
})

test('a symlinked assets folder or note folder is outside, and writes never follow one', async (t) => {
  const { dir, notes, service } = setup(t)
  const card = agentNote(service, [{ path: 'chart.html', content: 'ok' }])
  const elsewhere = join(dir, 'elsewhere')
  mkdirSync(elsewhere)
  writeFileSync(join(elsewhere, 'chart.html'), 'not the note')
  rmSync(join(notes, 'assets', card.id), { recursive: true })
  symlinkSync(elsewhere, join(notes, 'assets', card.id))
  assert.equal((await get(service, `owlto-note-asset://${card.id}/chart.html`)).status, 404)
  assert.throws(
    () => service.editFromAgent({ id: card.id, files: [{ path: 'chart.html', content: 'x' }] }),
    /not a plain folder/
  )
  assert.equal(readFileSync(join(elsewhere, 'chart.html'), 'utf8'), 'not the note')
})

test('bad file lists are refused before the note is saved', (t) => {
  const { notes, service } = setup(t)
  const refused = [
    [[{ path: '../x.html', content: '' }], /plain relative path/],
    [[{ path: 'run.sh', content: '' }], /must end in one of/],
    [
      [
        { path: 'a.html', content: '' },
        { path: 'A.html', content: '' }
      ],
      /given twice/
    ],
    [[{ path: 'a.html', content: 'x'.repeat(1_000_001) }], /longer than/],
    [Array.from({ length: 21 }, (_, i) => ({ path: `${i}.html`, content: '' })), /at most 20/]
  ]
  for (const [files, message] of refused) {
    assert.throws(() => checkNoteAssetFiles(files), message)
    assert.throws(() => agentNote(service, files), message)
  }
  assert.equal(existsSync(notes) && existsSync(join(notes, 'Chart.md')), false)
})

test('edit_note files replace or add files without touching the body, and count as a change', (t) => {
  const { notes, service } = setup(t)
  const card = agentNote(service, [{ path: 'chart.html', content: 'v1' }])
  const edited = service.editFromAgent({
    id: card.id,
    files: [
      { path: 'chart.html', content: 'v2' },
      { path: 'data.json', content: '[1,2]' }
    ]
  })
  assert.equal(edited.body, card.body)
  assert.ok(edited.rev > card.rev, 'the note moves to a new version as any edit does')
  const folder = join(notes, 'assets', card.id)
  assert.equal(readFileSync(join(folder, 'chart.html'), 'utf8'), 'v2')
  assert.equal(readFileSync(join(folder, 'data.json'), 'utf8'), '[1,2]')
  assert.throws(() => service.editFromAgent({ id: card.id, files: [] }), /at least one/)
})

test("read_note lists a note's files and reads the text ones asked for, never through a symlink", (t) => {
  const { dir, notes, service } = setup(t)
  const card = agentNote(service, [
    { path: 'chart.html', content: '<p>v1</p>' },
    { path: 'lib/app.js', content: 'x'.repeat(100_010) }
  ])
  const folder = join(notes, 'assets', card.id)
  writeFileSync(join(folder, 'photo.png'), 'png')
  writeFileSync(join(folder, '.hidden.txt'), 'no')
  const read = service.readForAgent(card.id, ['chart.html', 'lib/app.js'])
  assert.deepEqual(read.files, [
    { path: 'chart.html', bytes: 9 },
    { path: 'lib/app.js', bytes: 100_010 },
    { path: 'photo.png', bytes: 3 }
  ])
  assert.deepEqual(read.contents[0], { path: 'chart.html', content: '<p>v1</p>' })
  assert.equal(read.contents[1].content.length, 100_000)
  assert.equal(read.contents[1].truncated, true)
  assert.throws(() => service.readForAgent(card.id, ['photo.png']), /not a text file/)
  assert.throws(() => service.readForAgent(card.id, ['missing.html']), /has no file/)
  assert.throws(() => service.readForAgent(card.id, ['../x.html']), /plain relative path/)
  assert.throws(() => service.readForAgent(card.id, ['lib']), /must be|not a text|has no file/)

  const elsewhere = join(dir, 'secret.txt')
  writeFileSync(elsewhere, 'secret')
  symlinkSync(elsewhere, join(folder, 'link.txt'))
  assert.throws(() => service.readForAgent(card.id, ['link.txt']), /has no file/)
  assert.ok(!service.readForAgent(card.id).files.some((f) => f.path === 'link.txt'))
})

test('deleting a note moves its assets folder to the Trash with it', async (t) => {
  const { notes, service, trashed } = setup(t)
  const card = agentNote(service, [{ path: 'chart.html', content: 'x' }])
  const plain = agentNote(service, undefined, 'no files')
  const result = await service.remove([card.id, plain.id])
  assert.deepEqual(result.trashed, [card.id, plain.id])
  assert.equal(existsSync(join(notes, 'assets', card.id)), false)
  assert.deepEqual(
    trashed.map((path) => basename(path).replace(/^\d+ /, '')),
    ['Chart.md', card.id, 'Chart 2.md']
  )
  assert.equal((await get(service, `owlto-note-asset://${card.id}/chart.html`)).status, 404)
})

test('note pages may load and fetch https, but cannot submit forms, frame pages, or start workers', () => {
  const csp = noteAssetCsp()
  assert.match(csp, /script-src 'self' 'unsafe-inline' https:/)
  assert.match(csp, /connect-src https: wss:/)
  assert.match(csp, /img-src 'self' data: blob: https:/)
  for (const directive of ['form-action', 'frame-src', 'worker-src', 'object-src', 'base-uri'])
    assert.match(csp, new RegExp(`${directive} 'none'`), directive)
  assert.match(csp, /sandbox allow-scripts(;|$)/)
  assert.doesNotMatch(csp, /http:|ws:|\*/)
})

test('note page requests reach public https hosts only, never this machine or the LAN', async () => {
  const dns = {
    'example.com': ['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'],
    'localtest.me': ['127.0.0.1'],
    'split.example': ['93.184.216.34', '192.168.1.10'],
    'v6local.example': ['fd00::1']
  }
  const resolve = async (host) => {
    const found = dns[host]
    if (!found) throw new Error('ENOTFOUND')
    return found
  }
  const allowed = async (url) => publicWebRequestAllowed(url, resolve)
  assert.equal(await allowed('https://example.com/data.json'), true)
  assert.equal(await allowed('wss://example.com/live'), true)
  assert.equal(await allowed('https://93.184.216.34/'), true)
  for (const url of [
    'http://example.com/', // plain http
    'ws://example.com/',
    'https://localhost:5173/',
    'https://api.localhost/',
    'https://printer.local/',
    'https://router/', // a single-label LAN name
    'https://127.0.0.1/',
    'https://2130706433/', // 127.0.0.1 as a number
    'https://10.0.0.8/',
    'https://172.20.1.1/',
    'https://192.168.1.1/',
    'https://169.254.169.254/latest/meta-data',
    'https://100.100.1.1/',
    'https://0.0.0.0/',
    'https://[::1]/',
    'https://[::ffff:127.0.0.1]/',
    'https://[fe80::1]/',
    'https://[fd12:3456::1]/',
    'https://localtest.me/', // a public name that points at this machine
    'https://split.example/', // any private address refuses the name
    'https://v6local.example/',
    'https://unknown.example/', // does not resolve
    'not a url'
  ])
    assert.equal(await allowed(url), false, url)
  assert.equal(privateAddress('8.8.8.8'), false)
  assert.equal(privateAddress('172.32.0.1'), false)
  assert.equal(privateAddress('2001:4860:4860::8888'), false)
  assert.equal(privateAddress('::ffff:8.8.8.8'), false)
})

test('sandboxed frames stay on their own scheme and host', () => {
  const allowed = (current, target, fromApp = false) =>
    sandboxedNavigationAllowed({ current, target, fromApp })
  const note = 'owlto-note-asset://c_0123456789ab/chart.html'
  assert.equal(allowed('about:blank', note, true), true, 'the app opens a note page')
  assert.equal(allowed(note, 'owlto-note-asset://c_0123456789ab/next.html'), true)
  assert.equal(allowed(note, 'owlto-note-asset://c_ba9876543210/chart.html'), false, 'another note')
  assert.equal(allowed(note, 'owlto-preview://c_0123456789ab/chart.html'), false, 'another scheme')
  assert.equal(allowed(note, 'https://example.com'), false)
  assert.equal(allowed('https://example.com', note), false, 'only the app opens a note page')
})

test('moving notes into or out of iCloud brings their assets folders along', (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-note-assets-move-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const from = join(dir, 'local')
  const to = join(dir, 'icloud')
  mkdirSync(join(from, 'assets', 'c_0123456789ab', 'lib'), { recursive: true })
  writeFileSync(join(from, 'Chart.md'), '---\nid: c_0123456789ab\n---\n::html{src="chart.html"}\n')
  writeFileSync(join(from, 'assets', 'c_0123456789ab', 'chart.html'), '<h1>x</h1>')
  writeFileSync(join(from, 'assets', 'c_0123456789ab', 'lib', 'app.js'), '1')

  const copied = transferNotes(from, to, 'copy')
  assert.deepEqual(copied, { moved: 1, skipped: 0 })
  assert.equal(readFileSync(join(to, 'assets', 'c_0123456789ab', 'lib', 'app.js'), 'utf8'), '1')
  assert.ok(
    existsSync(join(from, 'assets', 'c_0123456789ab', 'chart.html')),
    'copy leaves the source'
  )

  rmSync(to, { recursive: true })
  transferNotes(from, to, 'move')
  assert.equal(
    readFileSync(join(to, 'assets', 'c_0123456789ab', 'chart.html'), 'utf8'),
    '<h1>x</h1>'
  )
  assert.equal(
    existsSync(join(from, 'assets', 'c_0123456789ab', 'chart.html')),
    false,
    'move takes it'
  )

  writeFileSync(join(to, 'assets', 'c_0123456789ab', '.app.css.icloud'), '')
  const asked = []
  assert.equal(
    pendingNotes(to, (path) => asked.push(basename(path))),
    1,
    'an asset not downloaded holds the copy back'
  )
  assert.deepEqual(asked, ['app.css'])
})
