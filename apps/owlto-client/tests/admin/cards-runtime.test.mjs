import assert from 'node:assert/strict'
import fs, {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { openSqlite } from '../fixtures/sqlite.mjs'

const require = createRequire(import.meta.url)
const { CardService, CardStore, OwltoStore } = require('../../out/main/app/runtime.js')

const MIGRATIONS = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/owlto-sdk/migrations'
)
const PROJECTS = [{ id: 'p1', name: 'Owlto', path: '/tmp/owlto' }]
const NOW = new Date('2026-11-12T12:00:00.000Z')

function setup(t, content = () => assert.fail('no capture expected')) {
  const dir = mkdtempSync(join(tmpdir(), 'owlto-cards-'))
  const client = openSqlite(join(dir, 'owlto.db'))
  t.after(() => {
    client.close()
    rmSync(dir, { recursive: true, force: true })
  })
  let changes = 0
  const notes = join(dir, 'notes')
  const owlto = new OwltoStore(client, MIGRATIONS)
  const store = new CardStore(owlto, notes, () => NOW)
  // A stand-in for the macOS Trash: files move into a folder of their own, and a test can
  // act just before a move (another app touching the folder) or make it fail.
  const trash = { folder: join(dir, 'Trash'), moved: [], before: null }
  const service = new CardService({
    store,
    projects: () => PROJECTS,
    content,
    changed: () => changes++,
    trash: async (path) => {
      if (trash.before) await trash.before(path)
      mkdirSync(trash.folder, { recursive: true })
      const to = join(trash.folder, `${trash.moved.length} ${basename(path)}`)
      renameSync(path, to)
      trash.moved.push(to)
    },
    now: () => NOW
  })
  return { service, store, notes, client, owlto, trash, changes: () => changes }
}
const files = (notes) =>
  readdirSync(notes)
    .filter((name) => !name.startsWith('.'))
    .sort()
/** Writes a file as another app would, with a later modified time so a scan sees it. */
function writeElsewhere(path, content) {
  writeFileSync(path, content)
  const later = new Date(Date.now() + 5_000)
  utimesSync(path, later, later)
}
const add = (service, title, body = '', extra = {}) =>
  service.save({ action: 'add', title, body, tags: [], projectId: null, ...extra })

test('cards save, update, and delete as versioned records', async (t) => {
  const { service, changes } = setup(t)
  const card = add(service, 'OAuth refresh', 'Rotate tokens.', {
    tags: ['b', 'a'],
    projectId: 'p1'
  })
  assert.match(card.id, /^c_[0-9a-f]{12}$/)
  assert.equal(card.source, null)
  const updated = service.save({
    action: 'update',
    id: card.id,
    title: 'OAuth refresh tokens',
    body: 'Rotate on every use.',
    tags: ['auth'],
    projectId: null
  })
  assert.ok(updated.rev > card.rev, 'every change takes the next version')
  assert.equal(updated.createdAt, card.createdAt)
  assert.deepEqual(service.library().cards, [updated])
  assert.deepEqual(await service.remove([card.id]), {
    trashed: [card.id],
    stopped: null,
    untried: []
  })
  assert.deepEqual(service.library().cards, [])
  assert.deepEqual(await service.remove([card.id]), {
    trashed: [],
    stopped: { reason: 'missing', cardIds: [card.id] },
    untried: []
  })
  assert.throws(() => add(service, 'Lost', '', { projectId: 'gone' }), { code: 'project_required' })
  assert.equal(changes(), 3)
})

test('a captured card freezes the source text and records where it came from', (t) => {
  const sources = []
  const { service } = setup(t, (source) => {
    sources.push(source)
    return {
      text: 'Use refresh token rotation.',
      source: {
        kind: 'message',
        threadId: 't1',
        threadTitle: 'Login',
        itemId: 'i1',
        workerId: null
      }
    }
  })
  const source = { kind: 'item', routerId: crypto.randomUUID(), itemId: 'i1' }
  const card = service.capture({ source, title: 'Refresh plan', tags: ['auth'], projectId: 'p1' })
  assert.deepEqual(sources, [source])
  assert.equal(card.body, 'Use refresh token rotation.')
  assert.deepEqual(card.source, {
    kind: 'message',
    threadId: 't1',
    threadTitle: 'Login',
    itemId: 'i1',
    workerId: null
  })
})

test('boards keep one place per live card, and a deleted card leaves every board', async (t) => {
  const { service } = setup(t)
  const a = add(service, 'A')
  const b = add(service, 'B')
  const board = service.saveBoard({ action: 'add', name: 'Login', projectId: 'p1' })
  const placed = service.saveBoard({
    action: 'place',
    id: board.id,
    placements: [
      { cardId: a.id, x: 0, y: 0 },
      { cardId: b.id, x: 300, y: 0 },
      { cardId: a.id, x: 40, y: 40 },
      { cardId: 'c_missing', x: 0, y: 0 }
    ]
  })
  assert.deepEqual(placed.placements, [
    { cardId: a.id, x: 40, y: 40 },
    { cardId: b.id, x: 300, y: 0 }
  ])
  await service.remove([a.id])
  assert.deepEqual(service.library().boards[0].placements, [{ cardId: b.id, x: 300, y: 0 }])
  service.removeBoard(board.id)
  assert.deepEqual(service.library().boards, [])
  assert.throws(
    () => service.saveBoard({ action: 'rename', id: board.id, name: 'X', projectId: null }),
    {
      code: 'request_unavailable'
    }
  )
})

/** Three notes on one board, for the delete tests, with each file's text as written. */
function threeOnABoard(service, notes) {
  const a = add(service, 'A', 'alpha')
  const b = add(service, 'B', 'beta')
  const c = add(service, 'C', 'gamma')
  const board = service.saveBoard({ action: 'add', name: 'Plan', projectId: null })
  const placements = [
    { cardId: a.id, x: 0, y: 0 },
    { cardId: b.id, x: 300, y: 0 },
    { cardId: c.id, x: 600, y: 0 }
  ]
  service.saveBoard({ action: 'place', id: board.id, placements })
  const text = Object.fromEntries(
    ['A', 'B', 'C'].map((name) => [name, readFileSync(join(notes, `${name}.md`), 'utf8')])
  )
  return { a, b, c, placements, text }
}
/** Every name in the folder, hidden ones included, so nothing is left out of sight. */
const allFiles = (notes) => readdirSync(notes).sort()
const read = (path) => readFileSync(path, 'utf8')
const statusOf = (client, id) =>
  client.prepare('SELECT status FROM note_files WHERE id = ?').get(id).status
const boardPlacements = (client) =>
  JSON.parse(client.prepare('SELECT value FROM boards').get().value).placements

test('deleting several notes moves their files to the Trash, whole, and takes them off boards', async (t) => {
  const { service, store, notes, client, trash, changes } = setup(t)
  const { a, b, c, text } = threeOnABoard(service, notes)
  const before = changes()
  const scan = t.mock.method(store, 'scan')
  assert.deepEqual(await service.remove([a.id, c.id]), {
    trashed: [a.id, c.id],
    stopped: null,
    untried: []
  })
  assert.equal(scan.mock.callCount(), 1, 'one scan however many notes go')
  t.mock.restoreAll()
  assert.deepEqual(allFiles(notes), ['B.md'], 'nothing is left in the folder, hidden or not')
  assert.deepEqual(trash.moved.map(read), [text.A, text.C], 'the Trash holds each file whole')
  assert.deepEqual(
    [a, b, c].map((card) => statusOf(client, card.id)),
    ['deleted', 'active', 'deleted']
  )
  assert.deepEqual(boardPlacements(client), [{ cardId: b.id, x: 300, y: 0 }])
  assert.equal(changes(), before + 1, 'one delete is one change')
})

test('a note already gone stops the delete before any file moves, and its change is announced', async (t) => {
  const { service, notes, client, trash, changes } = setup(t)
  const { a, b, c, placements, text } = threeOnABoard(service, notes)
  unlinkSync(join(notes, 'B.md'))
  const before = changes()
  assert.deepEqual(await service.remove([a.id, b.id]), {
    trashed: [],
    stopped: { reason: 'missing', cardIds: [b.id] },
    untried: [a.id]
  })
  assert.deepEqual(trash.moved, [])
  assert.deepEqual(allFiles(notes), ['A.md', 'C.md'])
  assert.equal(read(join(notes, 'A.md')), text.A)
  assert.deepEqual(
    [a, b, c].map((card) => statusOf(client, card.id)),
    ['active', 'deleted', 'active']
  )
  assert.deepEqual(boardPlacements(client), placements, 'a file deleted elsewhere keeps its place')
  assert.equal(changes(), before + 1, 'the scan that found B gone tells the list to reload')
})

test('a sync conflict copy with the same note id that takes the path is not moved', async (t) => {
  const { service, notes, client, trash } = setup(t)
  const { a, b, c, text } = threeOnABoard(service, notes)
  const copy = text.B.replace('beta', 'beta, with an edit made only on another Mac')
  trash.before = (path) => {
    if (!path.endsWith('A.md')) return
    // While A moves, sync moves B aside and puts a conflict copy with B's id at B's path.
    renameSync(join(notes, 'B.md'), join(notes, 'B (original).md'))
    writeFileSync(join(notes, 'B.md'), copy)
  }
  assert.deepEqual(await service.remove([a.id, b.id, c.id]), {
    trashed: [a.id],
    stopped: { reason: 'changed', cardIds: [b.id] },
    untried: [c.id]
  })
  assert.deepEqual(trash.moved.map(read), [text.A], 'only A went')
  assert.deepEqual(allFiles(notes), ['B (original).md', 'B.md', 'C.md'])
  assert.equal(read(join(notes, 'B.md')), copy, 'the copy and its edit are untouched')
  assert.equal(read(join(notes, 'B (original).md')), text.B)
  assert.equal(read(join(notes, 'C.md')), text.C, 'C was not tried')
  assert.deepEqual(
    [a, b, c].map((card) => statusOf(client, card.id)),
    ['deleted', 'active', 'active']
  )
  assert.deepEqual(
    boardPlacements(client).map((p) => p.cardId),
    [b.id, c.id]
  )
})

test('the first note is checked again just before it moves, after the others are checked', async (t) => {
  const { service, store, notes, client, trash } = setup(t)
  const { a, b, placements, text } = threeOnABoard(service, notes)
  const copy = text.A.replace('alpha', 'alpha, with an edit made only on another Mac')
  const deleteTarget = store.deleteTarget
  t.mock.method(store, 'deleteTarget', function (id, ...rest) {
    // While B is checked, after A passed, sync swaps a same-id conflict copy in for A.
    if (id === b.id && !existsSync(join(notes, 'A (original).md'))) {
      renameSync(join(notes, 'A.md'), join(notes, 'A (original).md'))
      writeFileSync(join(notes, 'A.md'), copy)
    }
    return deleteTarget.call(this, id, ...rest)
  })
  assert.deepEqual(await service.remove([a.id, b.id]), {
    trashed: [],
    stopped: { reason: 'changed', cardIds: [a.id] },
    untried: [b.id]
  })
  t.mock.restoreAll()
  assert.deepEqual(trash.moved, [], 'nothing went to the Trash')
  assert.equal(read(join(notes, 'A.md')), copy)
  assert.equal(read(join(notes, 'A (original).md')), text.A)
  assert.equal(read(join(notes, 'B.md')), text.B)
  assert.deepEqual(
    [a, b].map((card) => statusOf(client, card.id)),
    ['active', 'active']
  )
  assert.deepEqual(boardPlacements(client), placements)
})

test('checking many notes lists the folder a fixed number of times, not once per note', async (t) => {
  const { service, notes } = setup(t)
  const ids = Array.from({ length: 20 }, (_, i) => add(service, `N${i}`).id)
  const readdir = t.mock.method(fs, 'readdirSync')
  const result = await service.remove(ids)
  const calls = readdir.mock.calls.filter((call) => String(call.arguments[0]) === notes).length
  t.mock.restoreAll()
  assert.equal(result.trashed.length, 20)
  assert.ok(calls <= 4, `the notes folder was listed ${calls} times`)
})

test('a file that cannot move stops the delete; earlier notes stay in the Trash, later ones untouched', async (t) => {
  const { service, notes, client, trash } = setup(t)
  const { a, b, c, text } = threeOnABoard(service, notes)
  trash.before = (path) => {
    if (path.endsWith('B.md'))
      throw Object.assign(new Error(`EACCES: permission denied, '${path}'`), { code: 'EACCES' })
  }
  assert.deepEqual(await service.remove([a.id, b.id, c.id]), {
    trashed: [a.id],
    stopped: { reason: 'failed', cardIds: [b.id], code: 'EACCES' },
    untried: [c.id]
  })
  assert.deepEqual(trash.moved.map(read), [text.A])
  assert.deepEqual(allFiles(notes), ['B.md', 'C.md'], 'no file is left under another name')
  assert.equal(read(join(notes, 'B.md')), text.B)
  assert.equal(read(join(notes, 'C.md')), text.C)
  assert.deepEqual(
    [a, b, c].map((card) => statusOf(client, card.id)),
    ['deleted', 'active', 'active']
  )
  assert.deepEqual(
    boardPlacements(client).map((p) => p.cardId),
    [b.id, c.id]
  )
  assert.deepEqual(
    service
      .library()
      .cards.map((card) => card.title)
      .sort(),
    ['B', 'C'],
    'a reload still lists the notes that did not go'
  )
})

test('a note the app cannot read still moves whole, since nothing is read or put back', async (t) => {
  const { service, notes, client, trash } = setup(t)
  const { b, text } = threeOnABoard(service, notes)
  chmodSync(join(notes, 'B.md'), 0o000)
  assert.deepEqual(await service.remove([b.id]), { trashed: [b.id], stopped: null, untried: [] })
  chmodSync(trash.moved[0], 0o644)
  assert.equal(read(trash.moved[0]), text.B)
  assert.deepEqual(allFiles(notes), ['A.md', 'C.md'])
  assert.equal(statusOf(client, b.id), 'deleted')
})

test('a failed board cleanup after a move is reported, and stops the rest', async (t) => {
  const { service, notes, client, trash } = setup(t)
  const { a, b, placements, text } = threeOnABoard(service, notes)
  client.exec(`CREATE TRIGGER fail_boards BEFORE UPDATE ON boards
    BEGIN SELECT RAISE(ABORT, 'board write failed'); END`)
  assert.deepEqual(await service.remove([a.id, b.id]), {
    trashed: [a.id],
    stopped: { reason: 'unrecorded', cardIds: [a.id] },
    untried: [b.id]
  })
  assert.deepEqual(trash.moved.map(read), [text.A], 'A is in the Trash, whole')
  assert.equal(read(join(notes, 'B.md')), text.B, 'B was not tried')
  assert.equal(statusOf(client, a.id), 'active', 'the index write rolled back')
  assert.deepEqual(boardPlacements(client), placements, 'the board places are still there')
  client.exec('DROP TRIGGER fail_boards')
  assert.ok(
    !service.library().cards.some((card) => card.id === a.id),
    'the next scan finds it gone'
  )
  assert.equal(statusOf(client, a.id), 'deleted')
})

test('a rename, or a folder taking the path, since the scan stops the delete without moving it', async (t) => {
  const { service, store, notes, client, trash } = setup(t)
  const { a, b, c, text } = threeOnABoard(service, notes)
  trash.before = (path) => {
    if (!path.endsWith('A.md')) return
    renameSync(join(notes, 'B.md'), join(notes, 'Moved.md'))
  }
  assert.deepEqual(await service.remove([a.id, b.id]), {
    trashed: [a.id],
    stopped: { reason: 'changed', cardIds: [b.id] },
    untried: []
  })
  assert.equal(read(join(notes, 'Moved.md')), text.B, 'a renamed note is changed, not missing')
  assert.equal(statusOf(client, b.id), 'active')

  trash.before = null
  const target = join(notes, 'C.md')
  // A folder takes C's path after the delete's scan, as another app could.
  store.scan()
  const snapshot = store.deleteTarget(c.id)
  renameSync(target, join(notes, 'C moved.md'))
  mkdirSync(target)
  writeFileSync(join(target, 'inside.txt'), 'keep me')
  assert.equal(store.checkTarget(snapshot), 'changed', 'a folder is not the scanned file')
  assert.equal(read(join(target, 'inside.txt')), 'keep me')
  assert.equal(read(join(notes, 'C moved.md')), text.C)
  assert.deepEqual(trash.moved.map(read), [text.A])
})

test('a note iCloud has not downloaded is refused, even before this store has read it', async (t) => {
  const { service, notes, client, owlto, trash } = setup(t)
  const { a, b, placements } = threeOnABoard(service, notes)
  unlinkSync(join(notes, 'B.md'))
  writeFileSync(join(notes, '.B.md.icloud'), 'placeholder')
  // A fresh store, as after a restart: it has never read B.
  const cold = new CardService({
    store: new CardStore(owlto, notes, () => NOW),
    projects: () => PROJECTS,
    content: () => assert.fail('no capture expected'),
    changed: () => {},
    trash: async () => assert.fail('nothing moves'),
    now: () => NOW
  })
  assert.deepEqual(await cold.remove([a.id, b.id]), {
    trashed: [],
    stopped: { reason: 'not_downloaded', cardIds: [b.id] },
    untried: [a.id]
  })
  assert.deepEqual(trash.moved, [])
  assert.deepEqual(allFiles(notes), ['.B.md.icloud', 'A.md', 'C.md'])
  assert.equal(statusOf(client, b.id), 'active')
  assert.deepEqual(boardPlacements(client), placements)
})

test('one delete runs at a time', async (t) => {
  const { service, notes, trash } = setup(t)
  const { a, b } = threeOnABoard(service, notes)
  let release
  trash.before = () =>
    new Promise((resolve) => {
      release = resolve
    })
  const first = service.remove([a.id])
  await assert.rejects(service.remove([b.id]), { code: 'busy' })
  release()
  assert.deepEqual((await first).trashed, [a.id])
})

test('system errors from deleting or reading notes carry only their code, not a path', async (t) => {
  const { service, notes } = setup(t)
  const { a } = threeOnABoard(service, notes)
  rmSync(notes, { recursive: true, force: true })
  writeFileSync(notes, 'not a folder')
  const codeOnly = (error) => error.code === 'native_error' && /^E[A-Z]+$/.test(error.message)
  await assert.rejects(service.remove([a.id]), codeOnly)
  assert.throws(() => service.library(), codeOnly)
})

test('attaching freezes cards in order and refuses missing or oversized ones', (t) => {
  const { service } = setup(t)
  const a = add(service, 'A', 'alpha')
  const b = add(service, 'B', 'beta')
  assert.deepEqual(
    service.attach([b.id, a.id, b.id]).map((card) => [card.id, card.body]),
    [
      [b.id, 'beta'],
      [a.id, 'alpha']
    ]
  )
  assert.throws(() => service.attach(['c_gone']), { code: 'request_unavailable' })
  const big = add(service, 'Big', 'x'.repeat(16_000))
  const bigger = add(service, 'Bigger', 'y'.repeat(16_000))
  assert.throws(() => service.attach([big.id, bigger.id]), { code: 'invalid_request' })
})

test('each note is a Markdown file with YAML frontmatter, named after its title', async (t) => {
  const { service, notes } = setup(t)
  const card = add(service, 'OAuth: refresh?', '# Plan\n\nRotate tokens.\n', {
    tags: ['a', 'b'],
    projectId: 'p1'
  })
  assert.deepEqual(files(notes), ['OAuth refresh.md'])
  assert.equal(
    readFileSync(join(notes, 'OAuth refresh.md'), 'utf8'),
    [
      '---',
      `id: ${card.id}`,
      'title: "OAuth: refresh?"',
      'tags: [ a, b ]',
      'project: p1',
      `created: ${NOW.toISOString()}`,
      `updated: ${NOW.toISOString()}`,
      '---',
      '# Plan',
      '',
      'Rotate tokens.',
      ''
    ].join('\n')
  )
  const same = add(service, 'OAuth refresh', '')
  assert.deepEqual(files(notes), ['OAuth refresh 2.md', 'OAuth refresh.md'])
  service.save({
    action: 'update',
    id: same.id,
    title: 'Tokens',
    body: 'x',
    tags: [],
    projectId: null
  })
  assert.deepEqual(files(notes), ['OAuth refresh.md', 'Tokens.md'])
  await service.remove([same.id])
  assert.deepEqual(files(notes), ['OAuth refresh.md'])
})

test('edits, renames, copies, and deletions made outside the app are picked up', (t) => {
  const { service, store, notes } = setup(t)
  const card = add(service, 'Plan', 'v1')
  const board = service.saveBoard({ action: 'add', name: 'B', projectId: null })
  service.saveBoard({
    action: 'place',
    id: board.id,
    placements: [{ cardId: card.id, x: 0, y: 0 }]
  })
  assert.equal(store.scan(), false, 'the app’s own writes are not outside changes')

  const path = join(notes, 'Plan.md')
  writeElsewhere(path, readFileSync(path, 'utf8').replace('v1', 'v2'))
  assert.equal(store.scan(), true)
  const edited = service.library().cards[0]
  assert.equal(edited.body, 'v2')
  assert.ok(edited.rev > card.rev)

  renameSync(path, join(notes, 'My plan.md'))
  store.scan()
  assert.deepEqual(
    service.library().cards.map((c) => [c.id, c.title]),
    [[card.id, 'Plan']],
    'a renamed file keeps its id'
  )
  service.save({
    action: 'update',
    id: card.id,
    title: 'Plan',
    body: 'v3',
    tags: [],
    projectId: null
  })
  assert.deepEqual(
    files(notes),
    ['My plan.md'],
    'a name the user picked stays until the title changes'
  )

  writeElsewhere(join(notes, 'Copy.md'), readFileSync(join(notes, 'My plan.md'), 'utf8'))
  writeElsewhere(join(notes, 'Idea.md'), 'Just a thought.\n')
  store.scan()
  const cards = service.library().cards
  assert.equal(cards.length, 3)
  assert.equal(new Set(cards.map((c) => c.id)).size, 3, 'a copied file gets its own id')
  const idea = cards.find((c) => c.title === 'Idea')
  assert.equal(idea.body, 'Just a thought.\n')
  assert.match(readFileSync(join(notes, 'Idea.md'), 'utf8'), new RegExp(`^---\nid: ${idea.id}\n`))
  assert.equal(cards.find((c) => c.id === card.id).body, 'v3', 'the original keeps its id')

  unlinkSync(join(notes, 'My plan.md'))
  assert.equal(store.scan(), true)
  assert.ok(!service.library().cards.some((c) => c.id === card.id))
  assert.deepEqual(service.library().boards[0].placements, [], 'a deleted file leaves every board')
  assert.throws(() => service.attach([card.id]), { code: 'request_unavailable' })
})

test('the index is rebuilt from the files alone', (t) => {
  const { service, notes } = setup(t)
  const card = add(service, 'Kept', 'body', { tags: ['x'] })
  const dir = mkdtempSync(join(tmpdir(), 'owlto-cards-index-'))
  const client = openSqlite(join(dir, 'owlto.db'))
  t.after(() => {
    client.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const fresh = new CardStore(new OwltoStore(client, MIGRATIONS), notes)
  const [read] = fresh.cards()
  assert.deepEqual(
    { ...read, rev: card.rev },
    card,
    'every field comes back from the Markdown file'
  )
  assert.ok(existsSync(join(notes, 'Kept.md')))
})

test('an agent note is written as a Markdown file and falls back to no project', (t) => {
  const { service, notes, changes } = setup(t)
  const source = {
    kind: 'worker',
    threadId: 't1',
    threadTitle: 'Login',
    itemId: null,
    workerId: 'w_1'
  }
  const card = service.addFromAgent({
    title: 'Findings',
    body: '- Token expires after 1h',
    tags: ['b', 'a', 'b'],
    projectId: 'p1',
    source
  })
  assert.deepEqual(card.tags, ['a', 'b'])
  assert.equal(card.projectId, 'p1')
  assert.deepEqual(card.source, source)
  assert.deepEqual(files(notes), ['Findings.md'])
  const orphan = service.addFromAgent({
    title: 'Elsewhere',
    body: 'x',
    tags: [],
    projectId: 'gone',
    source
  })
  assert.equal(orphan.projectId, null, 'a removed project does not fail the save')
  assert.equal(changes(), 2)
})

test('an agent edits a note by find-and-replace or a whole new body, all or none', (t) => {
  const { service, store, notes } = setup(t)
  const source = {
    kind: 'message',
    threadId: 't1',
    threadTitle: 'Plan',
    itemId: null,
    workerId: null
  }
  const card = service.addFromAgent({
    title: 'Plan',
    body: '- step one\n- step two\n- step two',
    tags: ['a'],
    projectId: 'p1',
    source
  })
  const edited = service.editFromAgent({
    id: card.id,
    edits: [
      { oldText: 'step one', newText: 'first step' },
      { oldText: 'step two', newText: 'next', replaceAll: true }
    ],
    tags: ['z', 'b', 'z']
  })
  assert.equal(edited.body, '- first step\n- next\n- next')
  assert.deepEqual(edited.tags, ['b', 'z'])
  assert.equal(edited.title, 'Plan', 'fields left out stay')
  assert.deepEqual(edited.source, source, 'the note keeps where it came from')
  assert.equal(edited.projectId, 'p1')
  assert.match(readFileSync(join(notes, 'Plan.md'), 'utf8'), /- first step/)

  const before = store.card(card.id).body
  assert.throws(
    () =>
      service.editFromAgent({
        id: card.id,
        edits: [
          { oldText: 'first step', newText: 'one' },
          { oldText: 'missing', newText: 'x' }
        ]
      }),
    { code: 'invalid_request', message: 'Edit 2: oldText was not found in the note.' }
  )
  assert.throws(
    () => service.editFromAgent({ id: card.id, edits: [{ oldText: 'next', newText: 'x' }] }),
    { code: 'invalid_request', message: /occurs 2 times/ }
  )
  assert.equal(store.card(card.id).body, before, 'a failed edit changes nothing')
  assert.throws(() => service.editFromAgent({ id: card.id }), { code: 'invalid_request' })
  assert.throws(
    () =>
      service.editFromAgent({ id: card.id, body: 'x', edits: [{ oldText: 'a', newText: 'b' }] }),
    { code: 'invalid_request' }
  )
  assert.throws(() => service.editFromAgent({ id: 'c_gone', body: 'x' }), {
    code: 'request_unavailable'
  })

  const renamed = service.editFromAgent({
    id: card.id,
    title: 'Roadmap',
    body: 'New text with $& kept'
  })
  assert.equal(renamed.body, 'New text with $& kept')
  assert.deepEqual(files(notes), ['Roadmap.md'], 'a new title renames the file')
  const literal = service.editFromAgent({
    id: card.id,
    edits: [{ oldText: 'New', newText: '$&$&' }]
  })
  assert.equal(literal.body, '$&$& text with $& kept', 'replacement text is literal')
})

test('an agent lists notes by tag or words and reads one whole', (t) => {
  const { service } = setup(t)
  const source = {
    kind: 'message',
    threadId: 't1',
    threadTitle: null,
    itemId: null,
    workerId: null
  }
  const note = (title, body, tags) =>
    service.addFromAgent({ title, body, tags, projectId: null, source })
  const trip = note('Trip to Kyoto', 'Pack the rail pass.', ['Travel'])
  const recipe = note('Ramen', 'Broth takes six hours.', ['food'])
  note('Paris', 'Pack an umbrella.', ['travel'])

  const all = service.listForAgent({ limit: 50 })
  assert.equal(all.total, 3)
  assert.deepEqual(Object.keys(all.notes[0]).sort(), [
    'created',
    'noteId',
    'tags',
    'title',
    'updated'
  ])
  assert.deepEqual(
    service
      .listForAgent({ tag: 'TRAVEL', limit: 50 })
      .notes.map((n) => n.title)
      .sort(),
    ['Paris', 'Trip to Kyoto'],
    'tags match without case'
  )
  assert.deepEqual(
    service.listForAgent({ query: 'pack RAIL', limit: 50 }).notes.map((n) => n.noteId),
    [trip.id],
    'every word must appear'
  )
  assert.deepEqual(
    service.listForAgent({ query: 'food', limit: 50 }).notes.map((n) => n.noteId),
    [recipe.id],
    'words match tags too'
  )
  const cut = service.listForAgent({ limit: 1 })
  assert.equal(cut.total, 3, 'total counts past the limit')
  assert.equal(cut.notes.length, 1)

  const read = service.readForAgent(trip.id)
  assert.equal(read.body, 'Pack the rail pass.')
  assert.equal(read.title, 'Trip to Kyoto')
  assert.deepEqual(read.tags, ['Travel'])
  assert.deepEqual(read.files, [])
  assert.equal(read.contents, undefined)
  assert.throws(() => service.readForAgent('c_gone'), { code: 'request_unavailable' })
})

test('read_note names the notes a note links to and the notes that link to it', (t) => {
  const { service } = setup(t)
  const plan = add(service, 'Trip plan')
  const hotel = add(service, 'Hotel', `Booked for the [trip](owlto://note/${plan.id}).`)
  const gone = 'c_0123456789ab'
  service.save({
    action: 'update',
    id: plan.id,
    title: 'Trip plan',
    body: [
      `See [where we stay](owlto://note/${hotel.id}) and [old](owlto://note/${gone}).`,
      `Again [hotel](owlto://note/${hotel.id}), then [[hotel]] and [[Packing list]].`,
      '`[code](owlto://note/c_aaaaaaaaaaaa)` is an example, not a link.'
    ].join('\n'),
    tags: [],
    projectId: null
  })
  const read = service.readForAgent(plan.id)
  assert.deepEqual(read.links, [
    { noteId: hotel.id, title: 'Hotel' },
    { noteId: gone, missing: true },
    { title: 'Packing list', missing: true }
  ])
  assert.deepEqual(read.linkedFrom, [{ noteId: hotel.id, title: 'Hotel' }])
  assert.deepEqual(service.readForAgent(hotel.id).linkedFrom, [
    { noteId: plan.id, title: 'Trip plan' }
  ])
})

test('a note iCloud has not downloaded stays, with its name and its board place', (t) => {
  const { service, store, notes } = setup(t)
  const card = add(service, 'Trip', 'pack')
  const other = add(service, 'Other')
  const board = service.saveBoard({ action: 'add', name: 'B', projectId: null })
  service.saveBoard({
    action: 'place',
    id: board.id,
    placements: [
      { cardId: card.id, x: 0, y: 0 },
      { cardId: other.id, x: 300, y: 0 }
    ]
  })
  const content = readFileSync(join(notes, 'Trip.md'), 'utf8')
  // iCloud evicts the file, leaving a hidden placeholder.
  unlinkSync(join(notes, 'Trip.md'))
  writeFileSync(join(notes, '.Trip.md.icloud'), 'placeholder')
  store.scan()
  assert.equal(service.library().cards.find((c) => c.id === card.id)?.body, 'pack')
  assert.equal(add(service, 'Trip').title, 'Trip')
  assert.ok(existsSync(join(notes, 'Trip 2.md')), 'a new note does not take the evicted name')

  // Gone for real: hidden on the board, but a restored file lands where it was.
  unlinkSync(join(notes, '.Trip.md.icloud'))
  store.scan()
  assert.ok(!service.library().cards.some((c) => c.id === card.id))
  assert.deepEqual(
    service.library().boards[0].placements.map((p) => p.cardId),
    [other.id]
  )
  service.saveBoard({
    action: 'place',
    id: board.id,
    placements: [{ cardId: other.id, x: 600, y: 0 }]
  })
  writeElsewhere(join(notes, 'Trip.md'), content)
  store.scan()
  assert.deepEqual(service.library().boards[0].placements, [
    { cardId: card.id, x: 0, y: 0 },
    { cardId: other.id, x: 600, y: 0 }
  ])
})

test('two devices give a conflict copy or a hand-written note the same id', (t) => {
  const { service, notes } = setup(t)
  add(service, 'Plan', 'v1')
  const original = readFileSync(join(notes, 'Plan.md'), 'utf8')
  const copy = original.replace('v1', 'v2')
  const handWritten = '---\ntitle: Idea\ntags: [a]\n---\nJust a thought.\n'
  writeElsewhere(join(notes, 'Plan 2.md'), copy)
  writeElsewhere(join(notes, 'Idea.md'), handWritten)
  service.library()
  const first = {
    copy: readFileSync(join(notes, 'Plan 2.md'), 'utf8'),
    idea: readFileSync(join(notes, 'Idea.md'), 'utf8')
  }

  // A second device with its own index reads the same files as they arrived.
  const dir = mkdtempSync(join(tmpdir(), 'owlto-cards-device-'))
  const client = openSqlite(join(dir, 'owlto.db'))
  t.after(() => {
    client.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const otherNotes = join(dir, 'notes')
  const other = new CardStore(new OwltoStore(client, MIGRATIONS), otherNotes)
  other.cards()
  writeFileSync(join(otherNotes, 'Plan.md'), original)
  other.scan()
  writeFileSync(join(otherNotes, 'Plan 2.md'), copy)
  writeFileSync(join(otherNotes, 'Idea.md'), handWritten)
  other.scan()
  assert.equal(readFileSync(join(otherNotes, 'Idea.md'), 'utf8'), first.idea)
  assert.equal(readFileSync(join(otherNotes, 'Plan 2.md'), 'utf8'), first.copy)
  assert.match(
    first.idea,
    /^---\nid: c_[0-9a-f]{12}\ntitle: Idea\ntags: \[a\]\n---\nJust a thought\.\n$/,
    'only the id is added'
  )
  const withoutId = (text) => text.replace(/^---\nid: \S+\n/, '')
  assert.notEqual(first.copy, copy, 'the copy got its own id')
  assert.equal(withoutId(first.copy), withoutId(copy), 'only the id changed')
})

test("an agent's tags take the spelling the notes already use, and list_notes counts every tag", (t) => {
  const { service } = setup(t)
  const source = {
    kind: 'message',
    threadId: 't1',
    threadTitle: null,
    itemId: null,
    workerId: null
  }
  const note = (title, tags) =>
    service.addFromAgent({ title, body: 'x', tags, projectId: null, source })
  add(service, 'Mine', '', { tags: ['Agent', 'Harbor'] })
  const reused = note('Plugins', ['agent', 'AGENT', 'Plugin'])
  assert.deepEqual(reused.tags, ['Agent', 'Plugin'], 'case-only variants join the existing tag')
  const edited = service.editFromAgent({ id: reused.id, tags: ['harbor', 'plugin'] })
  assert.deepEqual(
    edited.tags,
    ['Harbor', 'plugin'],
    "the note's own tags do not count, so an agent can change their case"
  )

  assert.deepEqual(
    service.listForAgent({ tag: 'nothing', limit: 1 }).tags,
    [
      { tag: 'Harbor', notes: 2 },
      { tag: 'Agent', notes: 1 },
      { tag: 'plugin', notes: 1 }
    ],
    'every tag in use, most used first, whatever the filter'
  )
})

test('renaming a tag changes every note, merges into an existing tag, and keeps edit times', (t) => {
  const { service, changes } = setup(t)
  const a = add(service, 'A', '', { tags: ['agent插件', 'Notes'] })
  const b = add(service, 'B', '', { tags: ['Plugin', 'agent插件'] })
  const c = add(service, 'C', '', { tags: ['Other'] })
  const before = changes()

  assert.deepEqual(service.retag({ from: 'agent插件', to: 'Plugin' }), { changed: 2 })
  const byId = new Map(service.library().cards.map((card) => [card.id, card]))
  assert.deepEqual(byId.get(a.id).tags, ['Notes', 'Plugin'])
  assert.deepEqual(byId.get(b.id).tags, ['Plugin'], 'a merge leaves one copy of the tag')
  assert.deepEqual(byId.get(c.id).tags, ['Other'])
  assert.equal(byId.get(a.id).updatedAt, a.updatedAt, 'retagging is not an edit of the note')
  assert.equal(changes(), before + 1, 'one change for the whole retag')

  assert.deepEqual(service.retag({ from: 'Plugin', to: null }), { changed: 2 })
  assert.deepEqual(
    service
      .library()
      .cards.map((card) => card.tags)
      .sort(),
    [[], ['Notes'], ['Other']]
  )
  assert.deepEqual(service.retag({ from: 'missing', to: 'x' }), { changed: 0 })
  assert.equal(changes(), before + 2, 'a retag that changes nothing announces nothing')
})
