import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { memoryRouterStore } from '../fixtures/router-store.mjs'

const require = createRequire(import.meta.url)
const MIGRATIONS = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/owlto-sdk/migrations'
)
const {
  OwltoHost,
  acpNormalize,
  artifactLine,
  checkoutOnly,
  parseReport,
  parseToolReport,
  previewCsp,
  previewFileRef,
  sandboxedNavigationAllowed,
  OwltoStore,
  renderBatch,
  TaskArtifacts,
  WORKER_REPORT_JSON_SCHEMA,
  WorkerPool,
  workerReportSchema
} = require('../../out/main/app/runtime.js')

/** A task artifacts root with one worker's preview: a page, its stylesheet, and an image. */
function artifactsRoot(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-task-previews-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'task-artifacts')
  const artifacts = new TaskArtifacts(base, root)
  const folder = artifacts.ensure('w_0000aaaa')
  mkdirSync(join(folder, 'option a'), { recursive: true })
  writeFileSync(
    join(folder, 'option a', 'index.html'),
    '<link rel="stylesheet" href="style.css"><h1>A</h1>'
  )
  writeFileSync(join(folder, 'option a', 'style.css'), 'h1 { color: red }')
  writeFileSync(join(folder, 'shot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  writeFileSync(join(folder, 'notes.md'), '# not a preview')
  // Outside the worker's folder: a secret, and another worker's preview.
  writeFileSync(join(base, 'secret.html'), '<p>secret</p>')
  const other = artifacts.ensure('w_0000bbbb')
  writeFileSync(join(other, 'index.html'), '<p>other</p>')
  symlinkSync(join(base, 'secret.html'), join(folder, 'link.html'))
  return { base, root, artifacts, folder, other }
}

test('reports keep old artifacts readable and take typed previews', () => {
  const old = workerReportSchema.parse({
    status: 'done',
    summary: 'Old report.',
    artifacts: [
      { kind: 'file', ref: 'a.md' },
      { kind: 'url', ref: 'https://example.com' },
      { kind: 'note', ref: 'Tests were not run.' }
    ]
  })
  assert.equal(old.artifacts.length, 3)
  assert.deepEqual(workerReportSchema.parse({ status: 'done', summary: 'No list.' }).artifacts, [])

  const preview = { kind: 'preview', ref: '/x/index.html', title: '  Option A ', format: 'html' }
  const parsed = parseToolReport({ status: 'done', summary: 'Made it.', artifacts: [preview] })
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.report.artifacts[0], { ...preview, title: 'Option A' })
  for (const bad of [
    { kind: 'preview', ref: '/x/index.html', format: 'html' },
    { kind: 'preview', ref: '/x/index.html', title: ' ', format: 'html' },
    { kind: 'preview', ref: '/x/index.html', title: 'A', format: 'pdf' },
    { kind: 'preview', ref: '/x/index.html', title: 'x'.repeat(121), format: 'html' },
    { kind: 'image', ref: '/x/a.png' }
  ])
    assert.equal(parseToolReport({ status: 'done', summary: 'x', artifacts: [bad] }).ok, false)

  // A final message may carry a preview or an app too; the output schema lists every shape.
  const final = parseReport(
    null,
    JSON.stringify({ status: 'done', summary: 'Ok.', artifacts: [preview] })
  )
  assert.equal(final.degraded, false)
  assert.equal(final.report.artifacts[0].kind, 'preview')
  const items = WORKER_REPORT_JSON_SCHEMA.properties.artifacts.items
  assert.deepEqual(
    items.anyOf.map((shape) => shape.properties.kind.enum ?? [shape.properties.kind.const]),
    [['file', 'url', 'note'], ['preview'], ['app']]
  )
  for (const shape of items.anyOf) assert.equal(shape.additionalProperties, false)

  assert.equal(artifactLine({ kind: 'file', ref: 'a.md' }), 'file:a.md')
  assert.equal(
    artifactLine({ kind: 'preview', ref: '/x/index.html', title: 'Option "A"', format: 'html' }),
    'preview:"Option \\"A\\"" (html) /x/index.html'
  )
})

test('a preview must be a file of its format inside its own worker folder', (t) => {
  const { base, artifacts, folder, other } = artifactsRoot(t)
  const page = join(folder, 'option a', 'index.html')
  assert.deepEqual(artifacts.check('w_0000aaaa', page, 'html'), { ok: true, path: page })
  assert.deepEqual(artifacts.check('w_0000aaaa', 'option a/index.html', 'html'), {
    ok: true,
    path: page
  })
  assert.deepEqual(artifacts.check('w_0000aaaa', `file://${page}`, 'html'), {
    ok: true,
    path: page
  })
  assert.equal(artifacts.check('w_0000aaaa', join(folder, 'shot.png'), 'image').ok, true)
  const reason = (ref, format = 'html', id = 'w_0000aaaa') =>
    artifacts.check(id, ref, format).reason
  assert.equal(reason(join(folder, 'shot.png')), 'format')
  assert.equal(reason(join(folder, 'notes.md')), 'format')
  assert.equal(reason(page, 'image'), 'format')
  assert.equal(reason(join(folder, 'missing.html')), 'missing')
  assert.equal(reason(join(base, 'secret.html')), 'outside')
  assert.equal(reason('../../secret.html'), 'outside')
  assert.equal(reason(join(other, 'index.html')), 'outside', "another worker's file")
  assert.equal(reason(join(folder, 'link.html')), 'outside', 'a symlink out of the folder')
  assert.equal(reason(folder), 'outside', 'the folder itself')
  assert.equal(reason(page, 'html', '../w_0000aaaa'), 'no_folder')
  assert.equal(artifacts.folder('W_Upper'), null, 'IDs must work as a lowercase URL host')

  const report = {
    status: 'done',
    summary: 'Two previews.',
    artifacts: [
      { kind: 'note', ref: 'Kept.' },
      { kind: 'preview', ref: 'option a/index.html', title: 'A', format: 'html' },
      { kind: 'preview', ref: join(base, 'secret.html'), title: 'B', format: 'html' }
    ]
  }
  const strict = artifacts.checkReport('w_0000aaaa', report, true)
  assert.equal(strict.ok, false)
  assert.match(
    strict.text,
    /^Invalid report\. artifacts\.2: a preview must be a file inside your task artifacts folder/
  )
  assert.ok(strict.text.includes(folder))
  const lenient = artifacts.checkReport('w_0000aaaa', report, false)
  assert.deepEqual(lenient.report.artifacts, [
    { kind: 'note', ref: 'Kept.' },
    { kind: 'preview', ref: page, title: 'A', format: 'html' },
    { kind: 'file', ref: join(base, 'secret.html') }
  ])
})

test('the preview protocol serves only a known worker its own files', async (t) => {
  const { artifacts } = artifactsRoot(t)
  const known = (id) => id === 'w_0000aaaa'
  const get = (url, method = 'GET') => artifacts.respond({ url, method }, known)

  const page = await get('owlto-preview://w_0000aaaa/option%20a/index.html')
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8')
  assert.equal(page.headers.get('content-security-policy'), previewCsp())
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff')
  assert.match(await page.text(), /<h1>A<\/h1>/)
  const css = await get('owlto-preview://w_0000aaaa/option%20a/style.css')
  assert.equal(css.headers.get('content-type'), 'text/css; charset=utf-8')
  assert.equal((await get('owlto-preview://w_0000aaaa/shot.png', 'HEAD')).status, 200)

  for (const url of [
    'owlto-preview://w_0000bbbb/index.html', // a worker this app does not know
    'owlto-preview://w_0000aaaa/link.html', // a symlink out of the folder
    'owlto-preview://w_0000aaaa/%2E%2E/secret.html',
    'owlto-preview://w_0000aaaa/..%2Fsecret.html',
    'owlto-preview://w_0000aaaa/option%20a%2Fstyle.css',
    'owlto-preview://w_0000aaaa/notes.md', // no content type for it
    'owlto-preview://w_0000aaaa/missing.html',
    'owlto-preview://w_0000aaaa/',
    'file:///etc/hosts',
    'not a url'
  ])
    assert.equal((await get(url)).status, 404, url)
  assert.equal((await get('owlto-preview://w_0000aaaa/option%20a/index.html', 'POST')).status, 404)

  const csp = previewCsp()
  assert.match(csp, /connect-src 'none'/)
  assert.match(csp, /form-action 'none'/)
  assert.match(csp, /sandbox allow-scripts/)
  assert.match(csp, /script-src 'self' 'unsafe-inline'/)
  assert.doesNotMatch(csp, /https?:|\*/)
})

test('preview URLs stay on their worker host and cannot navigate away', (t) => {
  const { artifacts, folder } = artifactsRoot(t)
  assert.equal(
    artifacts.url('w_0000aaaa', join(folder, 'option a', 'index.html')),
    'owlto-preview://w_0000aaaa/option%20a/index.html'
  )
  assert.equal(artifacts.url('w_0000aaaa', join(folder, '..', 'secret.html')), null)

  const allowed = (current, target, fromApp = false) =>
    sandboxedNavigationAllowed({ current, target, fromApp })
  const a = 'owlto-preview://w_0000aaaa/index.html'
  assert.equal(allowed('about:blank', a, true), true, 'the app opens a preview')
  assert.equal(
    allowed(a, 'owlto-preview://w_0000bbbb/index.html', true),
    true,
    'the app switches it'
  )
  assert.equal(
    allowed(a, 'owlto-preview://w_0000aaaa/page2.html'),
    true,
    'a link inside the preview'
  )
  assert.equal(allowed(a, 'owlto-preview://w_0000bbbb/index.html'), false, 'another worker')
  assert.equal(allowed(a, 'https://example.com'), false)
  assert.equal(allowed(a, 'file:///etc/hosts'), false)
  assert.equal(allowed(a, 'about:blank'), false)
  assert.equal(allowed('about:blank', 'https://example.com'), true, 'other frames are not ours')
  assert.equal(allowed('https://example.com', a), false, 'only the app opens a preview')
})

test('workers get an artifacts folder, report previews into it, and lose it with their thread', async (t) => {
  const { base, root, artifacts } = artifactsRoot(t)
  const sessions = []
  const owlto = new OwltoStore(join(root, 'owlto.db'), MIGRATIONS)
  t.after(() => owlto.close?.())
  const settings = owlto.settings()
  const host = {
    projects: () => [],
    threadHome: () => root,
    workspace: () => root,
    settings: () => ({ ...settings, router: { ...settings.router, worktrees: false } }),
    providerReady: (provider) => provider === 'codex',
    agentModels: () => [],
    createSession: (input) => {
      const session = { id: crypto.randomUUID(), ...input }
      sessions.push(session)
      return session
    },
    remove: () => {},
    send: async () => {},
    steer: async () => 'steered',
    interrupt: async () => {},
    respond: () => {}
  }
  const events = []
  // Tracks each event's status the way the Inbox does, so superseded notes are visible.
  const status = new Map()
  const inbox = {
    add: (_routerId, body) => {
      events.push(body)
      status.set(body, 'pending')
    },
    settle: (_routerId, match, next) => {
      for (const body of events)
        if (status.get(body) === 'pending' && match({ ...body, seq: 0 })) status.set(body, next)
    }
  }
  const pool = new WorkerPool(memoryRouterStore(), host, inbox, () => {}, checkoutOnly)
  t.after(() => pool.close())
  pool.attachArtifacts(artifacts)
  const { workerId } = await pool.dispatch({
    routerId: 'thread-1',
    defaultProjectId: null,
    input: { goal: 'Design the list', provider: 'codex' }
  })
  const worker = pool.get(workerId)
  const folder = artifacts.folder(workerId)

  // Before the turn the folder exists and the agent may write it; the instructions name it.
  assert.deepEqual(await pool.prepare(worker.sessionId), [folder])
  assert.ok(existsSync(folder))
  const profile = pool.profile(worker.sessionId)
  assert.deepEqual(profile.writable, [folder])
  assert.ok(profile.instructions.includes(`Your task artifacts folder is ${folder}.`))
  assert.match(profile.instructions, /"kind": "preview"/)

  writeFileSync(join(folder, 'index.html'), '<h1>List</h1>')
  pool.get(workerId).status = 'running'
  const report = (artifact) =>
    pool.toolReport(worker.sessionId, { status: 'done', summary: 'Done.', artifacts: [artifact] })
  const outside = report({
    kind: 'preview',
    ref: join(base, 'secret.html'),
    title: 'List',
    format: 'html'
  })
  assert.equal(outside.ok, false)
  assert.match(outside.text, /inside your task artifacts folder/)
  assert.equal(
    report({ kind: 'preview', ref: 'index.html', title: 'List', format: 'html' }).ok,
    true
  )
  pool.settled(worker.sessionId, { status: 'completed', structured: null, text: '' })
  const kept = pool.get(workerId).report.artifacts[0]
  assert.deepEqual(kept, {
    kind: 'preview',
    ref: join(folder, 'index.html'),
    title: 'List',
    format: 'html'
  })
  const event = events.find((e) => e.kind === 'worker_report')
  const batch = renderBatch('b_1', [{ ...event, seq: 7 }], null)
  assert.ok(batch.includes(`Artifacts: preview:"List" (html) ${join(folder, 'index.html')}`))

  // The viewer finds the preview by the file's real path; any other file is not one.
  assert.deepEqual(pool.taskPreview(join(folder, 'index.html')), {
    workerId,
    title: 'List',
    format: 'html',
    tooLarge: false
  })
  assert.equal(pool.taskPreview(join(folder, 'other.html')), null)

  // An HTML page the worker saved in its folder without reporting it as a preview still
  // renders, titled by its name; other files there, and other folders, stay source.
  mkdirSync(join(folder, 'mock'), { recursive: true })
  writeFileSync(join(folder, 'mock', 'page.html'), '<h1>Page</h1>')
  writeFileSync(join(folder, 'notes.md'), '# Notes')
  assert.deepEqual(pool.taskPreview(join(folder, 'mock', 'page.html')), {
    workerId,
    title: 'page.html',
    format: 'html',
    tooLarge: false
  })
  assert.equal(pool.taskPreview(join(folder, 'notes.md')), null)
  const stranger = join(artifacts.trustedRoot(), 'w_unknown')
  mkdirSync(stranger, { recursive: true })
  writeFileSync(join(stranger, 'page.html'), '<h1>Stranger</h1>')
  assert.equal(pool.taskPreview(join(stranger, 'page.html')), null, 'no such worker')

  // A worker saved before it kept a list: its last report's previews seed the list, so a
  // new preview does not lose the old one.
  delete pool.get(workerId).previews
  assert.equal(pool.taskPreview(join(folder, 'index.html'))?.title, 'List', 'legacy lookup')
  // Two entries for one file in one report: the later one wins, in the list and the lookup.
  writeFileSync(join(folder, 'dup.html'), '<h1>Dup</h1>')
  pool.get(workerId).status = 'running'
  assert.equal(
    pool.toolReport(worker.sessionId, {
      status: 'progress',
      summary: 'Twice.',
      artifacts: [
        { kind: 'preview', ref: 'dup.html', title: 'First', format: 'html' },
        { kind: 'preview', ref: 'dup.html', title: 'Second', format: 'html' }
      ]
    }).ok,
    true
  )
  assert.deepEqual(
    pool.get(workerId).previews.map((p) => p.title),
    ['List', 'Second']
  )
  assert.equal(pool.taskPreview(join(folder, 'dup.html'))?.title, 'Second')
  pool.settled(worker.sessionId, { status: 'completed', structured: null, text: '' })

  // A progress report's preview reaches the Router and stays openable.
  writeFileSync(join(folder, 'draft.html'), '<h1>Draft</h1>')
  pool.get(workerId).status = 'running'
  const progress = pool.toolReport(worker.sessionId, {
    status: 'progress',
    summary: 'First draft.',
    artifacts: [{ kind: 'preview', ref: 'draft.html', title: 'Draft', format: 'html' }]
  })
  assert.equal(progress.ok, true)
  const noted = events.findLast((e) => e.kind === 'worker_progress')
  assert.deepEqual(noted.artifacts, [
    { kind: 'preview', ref: join(folder, 'draft.html'), title: 'Draft', format: 'html' }
  ])
  assert.ok(
    renderBatch('b_2', [{ ...noted, seq: 8 }], null).includes(
      `Artifacts: preview:"Draft" (html) ${join(folder, 'draft.html')}`
    )
  )
  // The turn ends with no artifacts of its own. A plain progress note would be dropped; one
  // with artifacts stays pending, so the Router still reads its preview.
  assert.equal(
    pool.toolReport(worker.sessionId, { status: 'done', summary: 'Drafted.', artifacts: [] }).ok,
    true
  )
  pool.settled(worker.sessionId, { status: 'completed', structured: null, text: '' })
  assert.deepEqual(pool.get(workerId).report.artifacts, [])
  assert.equal(status.get(noted), 'pending')

  // A follow-up turn without previews replaces the report but keeps earlier previews openable.
  pool.get(workerId).status = 'running'
  assert.equal(
    pool.toolReport(worker.sessionId, { status: 'done', summary: 'Follow-up.', artifacts: [] }).ok,
    true
  )
  pool.settled(worker.sessionId, { status: 'completed', structured: null, text: '' })
  assert.deepEqual(pool.get(workerId).report.artifacts, [])
  assert.equal(pool.taskPreview(join(folder, 'index.html'))?.title, 'List')
  assert.equal(pool.taskPreview(join(folder, 'draft.html'))?.title, 'Draft')
  assert.deepEqual(
    pool.get(workerId).previews.map((p) => p.title),
    ['List', 'Second', 'Draft']
  )
  // A preview that later grows past its limit is still found, marked too large.
  truncateSync(join(folder, 'draft.html'), 32 * 1024 * 1024 + 1)
  assert.equal(pool.taskPreview(join(folder, 'draft.html'))?.tooLarge, true)

  // A full final report, and a failed turn, keep the progress note with its preview too;
  // a progress note without artifacts is dropped as before.
  const progressTurn = (summary, artifacts) => {
    pool.get(workerId).status = 'running'
    assert.equal(
      pool.toolReport(worker.sessionId, { status: 'progress', summary, artifacts }).ok,
      true
    )
    return events.findLast((e) => e.kind === 'worker_progress')
  }
  writeFileSync(join(folder, 'full.html'), '<h1>Full</h1>')
  const fullNote = progressTurn('Full draft.', [
    { kind: 'preview', ref: 'full.html', title: 'Full', format: 'html' }
  ])
  const files = Array.from({ length: 20 }, (_, i) => ({ kind: 'file', ref: `f${i}.md` }))
  assert.equal(
    pool.toolReport(worker.sessionId, { status: 'done', summary: 'Full.', artifacts: files }).ok,
    true
  )
  pool.settled(worker.sessionId, { status: 'completed', structured: null, text: '' })
  assert.equal(pool.get(workerId).report.artifacts.length, 20)
  assert.equal(status.get(fullNote), 'pending', 'a full final report keeps the note')
  writeFileSync(join(folder, 'failed.html'), '<h1>Failed</h1>')
  const failedNote = progressTurn('Before failing.', [
    { kind: 'preview', ref: 'failed.html', title: 'Failed', format: 'html' }
  ])
  const plainNote = progressTurn('No artifacts.', [])
  assert.equal(status.get(failedNote), 'pending', 'a later plain note does not drop it')
  pool.settled(worker.sessionId, { status: 'failed', structured: null, text: '' })
  assert.equal(status.get(failedNote), 'pending', 'a failed turn keeps the note')
  assert.equal(status.get(plainNote), 'superseded')
  assert.ok(events.some((e) => e.kind === 'worker_failed'))
  assert.equal(pool.taskPreview(join(folder, 'failed.html'))?.title, 'Failed')
  assert.equal(pool.taskPreview(join(folder, 'full.html'))?.title, 'Full')

  pool.dropThread('thread-1')
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(existsSync(folder), false, "a deleted thread's previews go with it")
  assert.ok(existsSync(artifacts.folder('w_0000aaaa')), "other workers' previews stay")
})

test('a worker folder that is a symlink is never trusted, and a swapped folder serves nothing', async (t) => {
  const { base, root, artifacts } = artifactsRoot(t)
  // Something outside, made to look like a worker folder.
  const outside = join(base, 'outside')
  mkdirSync(outside)
  writeFileSync(join(outside, 'index.html'), '<p>outside</p>')
  symlinkSync(outside, join(root, 'w_0000cccc'))
  assert.equal(artifacts.trustedFolder('w_0000cccc'), null)
  assert.equal(artifacts.ensure('w_0000cccc'), null, 'no folder, so no writable root either')
  assert.equal(
    artifacts.check('w_0000cccc', join(outside, 'index.html'), 'html').reason,
    'no_folder'
  )
  assert.equal(
    artifacts.check('w_0000cccc', join(root, 'w_0000cccc', 'index.html'), 'html').reason,
    'no_folder'
  )
  const known = () => true
  const get = (url) => artifacts.respond({ url, method: 'GET' }, known)
  assert.equal((await get('owlto-preview://w_0000cccc/index.html')).status, 404)

  // A trusted folder swapped for a symlink after it was checked serves nothing either.
  const page = 'owlto-preview://w_0000aaaa/option%20a/index.html'
  assert.equal((await get(page)).status, 200)
  const real = join(root, 'w_0000aaaa')
  renameSync(real, join(base, 'moved'))
  mkdirSync(join(outside, 'option a'))
  writeFileSync(join(outside, 'option a', 'index.html'), '<p>outside</p>')
  symlinkSync(outside, real)
  assert.equal((await get(page)).status, 404)
  assert.equal(artifacts.url('w_0000aaaa', join(real, 'option a', 'index.html')), null)
})

test('edits under the artifacts folder are approved only when they really land inside it', (t) => {
  const { base, folder } = artifactsRoot(t)
  const n = acpNormalize
  const outside = join(base, 'outside')
  mkdirSync(outside)
  symlinkSync(outside, join(folder, 'escape'))
  symlinkSync(join(base, 'secret.html'), join(folder, 'escape.html'))
  const cwd = join(base, 'worktree')
  mkdirSync(cwd)
  const edit = (path) =>
    n.approvalPolicy(
      'workspace-write',
      n.mergeToolCall(undefined, { toolCallId: path, kind: 'edit', locations: [{ path }] }),
      cwd,
      [],
      [folder]
    )
  assert.equal(edit(join(folder, 'option a', 'index.html')), 'allow', 'an existing file')
  assert.equal(edit(join(folder, 'new', 'deeper', 'page.html')), 'allow', 'a file still to be made')
  assert.equal(
    edit(join(folder, 'escape', 'page.html')),
    'ask',
    'a new file under a symlinked folder'
  )
  assert.equal(edit(join(folder, 'escape.html')), 'ask', 'a symlink to a file outside')
  // The OS follows `escape` before the `..`, so this lands in the folder above `outside`.
  assert.equal(edit(`${folder}/escape/../x.html`), 'ask', 'a path with ..')
  assert.equal(edit(folder), 'ask', 'the folder itself')
  assert.equal(edit(join(base, 'secret.html')), 'ask')
  assert.equal(n.realPathInside(folder, 'relative/page.html'), false)
})

test('preview entries over their format limit are refused, and the viewer says so later', async (t) => {
  const { artifacts, folder } = artifactsRoot(t)
  const big = join(folder, 'big.png')
  writeFileSync(big, '')
  truncateSync(big, 16 * 1024 * 1024 + 1)
  assert.equal(artifacts.check('w_0000aaaa', big, 'image').reason, 'too_large')
  const refused = artifacts.checkReport(
    'w_0000aaaa',
    {
      status: 'done',
      summary: 'x',
      artifacts: [{ kind: 'preview', ref: big, title: 'Big', format: 'image' }]
    },
    true
  )
  assert.equal(refused.ok, false)
  assert.match(refused.text, /an image preview can be at most 16 MB/)
  const page = join(folder, 'option a', 'index.html')
  assert.equal(artifacts.check('w_0000aaaa', page, 'html').ok, true)
  truncateSync(page, 32 * 1024 * 1024 + 1)
  assert.equal(artifacts.check('w_0000aaaa', page, 'html').reason, 'too_large')
  const served = await artifacts.respond(
    { url: 'owlto-preview://w_0000aaaa/option%20a/index.html', method: 'GET' },
    () => true
  )
  assert.equal(served.status, 404, 'the protocol holds the same limit')
})

test('an SVG preview carries its source, cut like a text file', async (t) => {
  const { artifacts, folder } = artifactsRoot(t)
  const svg = join(folder, 'icon.svg')
  writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="3"/></svg>')
  const roots = [{ path: artifacts.trustedRoot(), name: 'task-artifacts' }]
  const result = await previewFileRef(svg, [], roots)
  assert.equal(result.status, 'ok')
  assert.equal(result.preview.body.kind, 'image')
  assert.deepEqual(result.preview.body.source, {
    text: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="3"/></svg>',
    truncated: false
  })
  const png = await previewFileRef(join(folder, 'shot.png'), [], roots)
  assert.equal(png.preview.body.source, null)
  const long = join(folder, 'long.svg')
  writeFileSync(long, `<svg>${'x'.repeat(1024 * 1024)}</svg>`)
  const cut = await previewFileRef(long, [], roots)
  assert.equal(cut.preview.body.source.truncated, true)
  assert.equal(cut.preview.body.source.text.length, 1024 * 1024)
})

test('an artifacts root redirected by a symlink is never trusted, read, granted, or deleted', async (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-task-previews-root-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const data = join(base, 'data')
  const elsewhere = join(base, 'elsewhere')
  mkdirSync(data)
  mkdirSync(join(elsewhere, 'w_0000aaaa'), { recursive: true })
  writeFileSync(join(elsewhere, 'w_0000aaaa', 'index.html'), '<p>elsewhere</p>')
  symlinkSync(elsewhere, join(data, 'task-artifacts'))
  const artifacts = new TaskArtifacts(data, join(data, 'task-artifacts'))
  assert.equal(artifacts.trustedRoot(), null)
  assert.equal(artifacts.trustedFolder('w_0000aaaa'), null)
  assert.equal(artifacts.ensure('w_0000aaaa'), null, 'no writable grant')
  const page = join(data, 'task-artifacts', 'w_0000aaaa', 'index.html')
  assert.equal(artifacts.check('w_0000aaaa', page, 'html').reason, 'no_folder')
  const served = await artifacts.respond(
    { url: 'owlto-preview://w_0000aaaa/index.html', method: 'GET' },
    () => true
  )
  assert.equal(served.status, 404)
  await artifacts.remove(['w_0000aaaa'])
  assert.ok(existsSync(join(elsewhere, 'w_0000aaaa', 'index.html')), 'thread deletion stays inside')
  assert.throws(() => new TaskArtifacts(data, join(base, 'other')), /directly inside the data root/)

  // The data root itself may be a symlink (a user's chosen folder): it is resolved first.
  const linked = join(base, 'linked-data')
  symlinkSync(data, linked)
  rmSync(join(data, 'task-artifacts'))
  const anchored = new TaskArtifacts(linked, join(linked, 'task-artifacts'))
  assert.equal(anchored.ensure('w_0000aaaa'), join(data, 'task-artifacts', 'w_0000aaaa'))
})

test('the viewer reads the file that passed the check, even if a link is swapped mid-read', async (t) => {
  const { base, artifacts, folder } = artifactsRoot(t)
  const fsp = require('node:fs/promises')
  const roots = [{ path: artifacts.trustedRoot(), name: 'task-artifacts' }]
  const link = join(folder, 'swap.html')
  const inside = join(folder, 'option a', 'index.html')
  const secret = join(base, 'secret.html')
  const point = (target) => {
    rmSync(link, { force: true })
    symlinkSync(target, link)
  }
  const patch = (name, replacement) => {
    const original = fsp[name]
    fsp[name] = replacement(original)
    return () => {
      fsp[name] = original
    }
  }

  // Swapped after the root check, before the open: the open gets the secret, the path then
  // resolves outside, and nothing is read.
  point(inside)
  let swapped = false
  let restore = patch('stat', (original) => async (path, ...rest) => {
    if (!swapped && path.endsWith('index.html')) {
      swapped = true
      point(secret)
    }
    return original(path, ...rest)
  })
  let result = await previewFileRef(link, [], roots)
  restore()
  assert.ok(swapped, 'the swap ran between the check and the open')
  assert.equal(result.status, 'outside')
  assert.doesNotMatch(JSON.stringify(result), /secret/)

  // Swapped after the open, before the path is resolved again: the path now names the inside
  // file, but the handle holds the secret, so the inode check refuses it.
  point(secret)
  let calls = 0
  restore = patch('realpath', (original) => async (path, ...rest) => {
    if (path === link && ++calls === 2) point(inside)
    return original(path, ...rest)
  })
  const first = await previewFileRef(link, [], roots)
  restore()
  assert.equal(first.status, 'outside', 'a link to outside never passes the root check')
  point(inside)
  calls = 0
  let handleSwapped = false
  restore = patch('realpath', (original) => async (path, ...rest) => {
    if (path === link && ++calls === 2) {
      handleSwapped = true
      point(secret)
      const value = await original(path, ...rest)
      point(inside)
      return original(path, ...rest).then(() => value)
    }
    return original(path, ...rest)
  })
  result = await previewFileRef(link, [], roots)
  restore()
  assert.ok(handleSwapped)
  assert.equal(result.status, 'outside', 'the open file is not the file the path names')
  assert.doesNotMatch(JSON.stringify(result), /secret/)

  // Untouched, the same link reads normally.
  point(inside)
  result = await previewFileRef(link, [], roots)
  assert.equal(result.preview.body.kind, 'text')
  assert.match(result.preview.body.text, /<h1>A<\/h1>/)
})

test('a dangling symlink under the artifacts folder never gets an edit approved', (t) => {
  const { base, folder } = artifactsRoot(t)
  const n = acpNormalize
  symlinkSync(join(base, 'not-yet', 'dir'), join(folder, 'dangling'))
  symlinkSync(join(folder, 'loop'), join(folder, 'loop'))
  const edit = (path) =>
    n.approvalPolicy(
      'workspace-write',
      n.mergeToolCall(undefined, { toolCallId: path, kind: 'edit', locations: [{ path }] }),
      join(base, 'worktree'),
      [],
      [folder]
    )
  assert.equal(edit(join(folder, 'dangling')), 'ask', 'the dangling link itself')
  assert.equal(edit(join(folder, 'dangling', 'page.html')), 'ask', 'a file through it')
  assert.equal(edit(join(folder, 'loop', 'page.html')), 'ask', 'a symlink loop')
  assert.equal(edit(join(folder, 'missing', 'page.html')), 'allow', 'a plain missing folder')
})

test('the protocol holds the image limit, and special files never block a reader', async (t) => {
  const { artifacts, folder } = artifactsRoot(t)
  const known = () => true
  const get = (name, method = 'GET') =>
    artifacts.respond({ url: `owlto-preview://w_0000aaaa/${name}`, method }, known)
  const big = join(folder, 'big.png')
  writeFileSync(big, '')
  truncateSync(big, 16 * 1024 * 1024 + 1)
  assert.equal((await get('big.png')).status, 404, 'an image past 16 MB is not served')
  const fits = join(folder, 'fits.png')
  writeFileSync(fits, '')
  truncateSync(fits, 16 * 1024 * 1024)
  assert.equal((await get('fits.png', 'HEAD')).status, 200)
  const roots = [{ path: artifacts.trustedRoot(), name: 'task-artifacts' }]
  assert.equal((await previewFileRef(big, [], roots)).preview.body.kind, 'binary')

  // A named pipe nobody writes to: opening it plainly would wait forever.
  execFileSync('mkfifo', [join(folder, 'pipe.html')])
  const timeout = (label) =>
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} blocked`)), 2000))
  const served = await Promise.race([get('pipe.html'), timeout('protocol')])
  assert.equal(served.status, 404)
  const viewed = await Promise.race([
    previewFileRef(join(folder, 'pipe.html'), [], roots),
    timeout('viewer')
  ])
  assert.equal(viewed.preview.body.kind, 'binary')
  assert.equal(artifacts.check('w_0000aaaa', join(folder, 'pipe.html'), 'html').reason, 'missing')
})

test('a resolved root stays the authority even if its path is swapped for a symlink', async (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-task-previews-anchor-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const data = join(base, 'data')
  mkdirSync(data)
  const artifacts = new TaskArtifacts(data, join(data, 'task-artifacts'))
  const folder = artifacts.ensure('w_0000aaaa')
  writeFileSync(join(folder, 'index.html'), '<p>inside</p>')
  mkdirSync(join(folder, 'sub'))
  // The host resolves and checks the root once, then hands it to the viewer as a resolved anchor.
  const roots = [{ path: artifacts.trustedRoot(), name: 'task-artifacts', resolved: true }]
  const page = join(data, 'task-artifacts', 'w_0000aaaa', 'index.html')
  assert.match((await previewFileRef(page, [], roots)).preview.body.text, /inside/)

  // The root is swapped for a symlink to a look-alike tree after it was checked.
  const elsewhere = join(base, 'elsewhere')
  mkdirSync(join(elsewhere, 'w_0000aaaa', 'sub'), { recursive: true })
  writeFileSync(join(elsewhere, 'w_0000aaaa', 'index.html'), '<p>elsewhere</p>')
  writeFileSync(join(elsewhere, 'w_0000aaaa', 'sub', 'leak.txt'), 'elsewhere')
  renameSync(join(data, 'task-artifacts'), join(base, 'moved'))
  symlinkSync(elsewhere, join(data, 'task-artifacts'))
  const swapped = await previewFileRef(page, [], roots)
  assert.equal(swapped.status, 'outside', 'the file resolves outside the original anchor')
  assert.doesNotMatch(JSON.stringify(swapped), /elsewhere<\/p>/)
  const listing = await previewFileRef(join(data, 'task-artifacts', 'w_0000aaaa', 'sub'), [], roots)
  assert.equal(listing.status, 'outside', 'a folder listing is held to the same anchor')
})

test('reads loop over short reads up to the bound, so nothing is cut or marked complete early', async (t) => {
  const { artifacts, folder } = artifactsRoot(t)
  const fsp = require('node:fs/promises')
  const page = '<!doctype html><p>32 bytes!</p>.'
  writeFileSync(join(folder, 'short.html'), page)
  assert.equal(Buffer.byteLength(page), 32)
  // Every read returns at most 8 bytes, as a slow or networked disk may.
  const original = fsp.open
  fsp.open = async (...args) => {
    const handle = await original(...args)
    const read = handle.read.bind(handle)
    handle.read = (buffer, offset, length, position) =>
      read(buffer, offset, Math.min(length, 8), position)
    return handle
  }
  t.after(() => {
    fsp.open = original
  })
  const served = await artifacts.respond(
    { url: 'owlto-preview://w_0000aaaa/short.html', method: 'GET' },
    () => true
  )
  assert.equal(served.status, 200)
  assert.equal(await served.text(), page)
  const roots = [{ path: artifacts.trustedRoot(), name: 'task-artifacts', resolved: true }]
  const viewed = await previewFileRef(join(folder, 'short.html'), [], roots)
  assert.equal(viewed.preview.body.text, page)
  assert.equal(viewed.preview.body.truncated, false)
})

/** Root reads any file whatever its mode, so a chmod 000 file is not unreadable there. */
const permissionsIgnored = process.getuid?.() === 0 && 'root ignores file permissions'

test('a file the viewer cannot read is reported as unreadable, not as an empty binary', {
  skip: permissionsIgnored
}, async (t) => {
  const { artifacts, folder } = artifactsRoot(t)
  const locked = join(folder, 'locked.txt')
  writeFileSync(locked, 'secret')
  chmodSync(locked, 0o000)
  const roots = [{ path: artifacts.trustedRoot(), name: 'task-artifacts', resolved: true }]
  try {
    const result = await previewFileRef(locked, [], roots)
    assert.equal(result.status, 'unreadable')
    assert.equal(result.path, locked)
    const served = await artifacts.respond(
      { url: 'owlto-preview://w_0000aaaa/locked.txt', method: 'GET' },
      () => true
    )
    assert.equal(served.status, 404, 'the protocol still names nothing')
  } finally {
    chmodSync(locked, 0o600)
  }
})

test('a legacy worker keeps its report previews through a direct final report and a reload', async (t) => {
  const { root, artifacts } = artifactsRoot(t)
  const owlto = new OwltoStore(join(root, 'owlto-legacy.db'), MIGRATIONS)
  t.after(() => owlto.close?.())
  const settings = owlto.settings()
  const host = {
    projects: () => [],
    threadHome: () => root,
    workspace: () => root,
    settings: () => ({ ...settings, router: { ...settings.router, worktrees: false } }),
    providerReady: (provider) => provider === 'codex',
    agentModels: () => [],
    createSession: (input) => ({ id: crypto.randomUUID(), ...input }),
    remove: () => {},
    send: async () => {},
    steer: async () => 'steered',
    interrupt: async () => {},
    respond: () => {}
  }
  const inbox = { add: () => {}, settle: () => {} }
  const store = memoryRouterStore()
  const open = () => {
    const pool = new WorkerPool(store, host, inbox, () => {}, checkoutOnly)
    pool.attachArtifacts(artifacts)
    t.after(() => pool.close())
    return pool
  }
  const pool = open()
  const { workerId } = await pool.dispatch({
    routerId: 'thread-legacy',
    defaultProjectId: null,
    input: { goal: 'Legacy', provider: 'codex' }
  })
  const worker = pool.get(workerId)
  const folder = artifacts.ensure(workerId)
  writeFileSync(join(folder, 'a.html'), '<h1>A</h1>')
  writeFileSync(join(folder, 'b.html'), '<h1>B</h1>')
  // A worker record from before the list existed: only its report names preview A.
  worker.report = {
    status: 'done',
    summary: 'Old.',
    artifacts: [{ kind: 'preview', ref: join(folder, 'a.html'), title: 'A', format: 'html' }]
  }
  delete worker.previews
  const finish = (artifacts) => {
    pool.get(workerId).status = 'running'
    assert.equal(
      pool.toolReport(worker.sessionId, { status: 'done', summary: 'x', artifacts }).ok,
      true
    )
    pool.settled(worker.sessionId, { status: 'completed', structured: null, text: '' })
  }
  finish([]) // A direct final report with no previews.
  assert.equal(pool.taskPreview(join(folder, 'a.html'))?.title, 'A')
  finish([{ kind: 'preview', ref: 'b.html', title: 'B', format: 'html' }])
  assert.equal(pool.taskPreview(join(folder, 'a.html'))?.title, 'A')
  assert.equal(pool.taskPreview(join(folder, 'b.html'))?.title, 'B')
  pool.close()
  const reloaded = open()
  assert.equal(reloaded.taskPreview(join(folder, 'a.html'))?.title, 'A', 'kept after a reload')
  assert.equal(reloaded.taskPreview(join(folder, 'b.html'))?.title, 'B')
})

test('folders under a worker-writable anchor are not listed, so a swap during listing leaks nothing', async (t) => {
  const { base, artifacts, folder } = artifactsRoot(t)
  const fsp = require('node:fs/promises')
  const roots = [{ path: artifacts.trustedRoot(), name: 'task-artifacts', resolved: true }]
  const outside = join(base, 'outside-listing')
  mkdirSync(outside)
  writeFileSync(join(outside, 'leaked-name.txt'), '')
  const sub = join(folder, 'option a')
  // The folder is swapped for a link outside only while it is being listed, then swapped
  // back, so every check before and after the listing sees the original folder.
  let listed = false
  const original = fsp.readdir
  fsp.readdir = async (path, ...rest) => {
    if (!String(path).endsWith('option a')) return original(path, ...rest)
    listed = true
    renameSync(sub, `${sub}.kept`)
    symlinkSync(outside, sub)
    try {
      return await original(path, ...rest)
    } finally {
      rmSync(sub)
      renameSync(`${sub}.kept`, sub)
    }
  }
  t.after(() => {
    fsp.readdir = original
  })
  const result = await previewFileRef(sub, [], roots)
  assert.equal(result.status, 'unlisted', 'a folder in the artifacts root is not enumerated')
  assert.equal(result.path, sub)
  assert.equal(listed, false, 'no listing call was made at all')
  assert.doesNotMatch(JSON.stringify(result), /leaked-name/)
  // A file in that folder still previews.
  const page = await previewFileRef(join(sub, 'index.html'), [], roots)
  assert.equal(page.status, 'ok')
  // A folder in one of the user's own roots still lists.
  fsp.readdir = original
  const own = await previewFileRef(sub, [], [{ path: base, name: 'own' }])
  assert.equal(own.status, 'ok')
  assert.deepEqual(
    own.preview.body.entries.map((e) => e.name),
    ['index.html', 'style.css']
  )
})

test('an image that shrinks while it is read is a read error, not an empty image', async (t) => {
  const { artifacts, folder } = artifactsRoot(t)
  const fsp = require('node:fs/promises')
  const svg = join(folder, 'shrinks.svg')
  writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"/>')
  const original = fsp.open
  fsp.open = async (...args) => {
    const handle = await original(...args)
    if (String(args[0]).endsWith('shrinks.svg')) {
      const read = handle.read.bind(handle)
      // The file is cut to nothing after it was opened and measured.
      handle.read = (buffer, offset, length, position) =>
        read(buffer, offset, length, position).then(() => ({ bytesRead: 0, buffer }))
    }
    return handle
  }
  t.after(() => {
    fsp.open = original
  })
  const roots = [{ path: artifacts.trustedRoot(), name: 'task-artifacts', resolved: true }]
  const result = await previewFileRef(svg, [], roots)
  assert.equal(result.status, 'unreadable')
})

test('a file behind a folder without search permission is unreadable, not missing', {
  skip: permissionsIgnored
}, async (t) => {
  const { artifacts, folder } = artifactsRoot(t)
  const locked = join(folder, 'locked-folder')
  mkdirSync(locked)
  writeFileSync(join(locked, 'page.html'), '<p>x</p>')
  chmodSync(locked, 0o000)
  const roots = [{ path: artifacts.trustedRoot(), name: 'task-artifacts', resolved: true }]
  try {
    const result = await previewFileRef(join(locked, 'page.html'), [], roots)
    assert.equal(result.status, 'unreadable')
    // Outside every root it stays `outside`: the viewer says nothing about other places.
    const elsewhere = await previewFileRef(join(locked, 'page.html'), [], [])
    assert.equal(elsewhere.status, 'outside')
    assert.equal((await previewFileRef(join(folder, 'nope.html'), [], roots)).status, 'missing')
  } finally {
    chmodSync(locked, 0o700)
  }
})

test('a user root that overlaps the artifacts root cannot bring back folder listing there', async (t) => {
  const { base, artifacts, folder } = artifactsRoot(t)
  const fsp = require('node:fs/promises')
  const anchor = { path: artifacts.trustedRoot(), name: 'task-artifacts', resolved: true }
  const sub = join(folder, 'option a')
  let listed = 0
  const original = fsp.readdir
  fsp.readdir = (...args) => {
    listed++
    return original(...args)
  }
  t.after(() => {
    fsp.readdir = original
  })
  // Roots in the host's order: the user's own roots first, the artifacts anchor last.
  for (const own of [artifacts.trustedRoot(), folder, base]) {
    const roots = [{ path: own, name: 'own' }, anchor]
    const result = await previewFileRef(sub, [], roots)
    assert.equal(result.status, 'unlisted', `a project at ${own} does not list artifact folders`)
    assert.equal((await previewFileRef(join(sub, 'index.html'), [], roots)).status, 'ok')
  }
  assert.equal(listed, 0, 'no listing call was made')
})

test('a denied relative candidate does not hide a readable one later in the list', {
  skip: permissionsIgnored
}, async (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-task-previews-bases-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const first = join(base, 'first')
  const second = join(base, 'second')
  mkdirSync(join(first, 'docs'), { recursive: true })
  mkdirSync(join(second, 'docs'), { recursive: true })
  writeFileSync(join(second, 'docs', 'guide.md'), 'readable')
  chmodSync(join(first, 'docs'), 0o000)
  const roots = [
    { path: first, name: 'first' },
    { path: second, name: 'second' }
  ]
  try {
    const result = await previewFileRef('docs/guide.md', [first, second], roots)
    assert.equal(result.status, 'ok')
    assert.equal(result.preview.path, join(second, 'docs', 'guide.md'))
    assert.equal(result.preview.body.text, 'readable')
    // With no readable candidate, the denied one is what the viewer reports.
    const only = await previewFileRef('docs/guide.md', [first], roots)
    assert.equal(only.status, 'unreadable')
  } finally {
    chmodSync(join(first, 'docs'), 0o700)
  }
})

test('a folder renamed or replaced right after it is listed returns no stale listing', async (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-task-previews-rename-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const fsp = require('node:fs/promises')
  const folder = join(base, 'docs')
  mkdirSync(folder)
  writeFileSync(join(folder, 'old.md'), '')
  const roots = [{ path: base, name: 'own' }]
  const original = fsp.readdir
  const after = (change) => {
    fsp.readdir = async (...args) => {
      const entries = await original(...args)
      change()
      return entries
    }
  }
  t.after(() => {
    fsp.readdir = original
  })
  after(() => renameSync(folder, join(base, 'renamed')))
  assert.equal((await previewFileRef(folder, [], roots)).status, 'outside', 'renamed away')
  // Replaced by another folder at the same path: same path, different directory.
  renameSync(join(base, 'renamed'), folder)
  after(() => {
    renameSync(folder, join(base, 'old-docs'))
    mkdirSync(folder)
  })
  assert.equal((await previewFileRef(folder, [], roots)).status, 'outside', 'replaced')
  // Untouched, the folder lists.
  fsp.readdir = original
  const stable = await previewFileRef(join(base, 'old-docs'), [], roots)
  assert.deepEqual(
    stable.preview.body.entries.map((e) => e.name),
    ['old.md']
  )
})

/** A real OwltoHost on fake runtimes, with a thin router over a real TaskArtifacts. */
function previewHost(artifacts, projects, workspace, sessions = [], miniapps = null) {
  const runtime = (snapshot) => ({
    setTurnProfiles() {},
    connectionState: () => ({ status: 'ready', account: { kind: 'unknown' } }),
    owns: () => false,
    sessionList: () => [],
    ...snapshot
  })
  const host = new OwltoHost(
    runtime({
      snapshot: () => ({
        sessions,
        projects,
        settings: { workspacePath: workspace, features: { miniapps: miniapps?.on ?? false } }
      })
    }),
    runtime({}),
    runtime({}),
    runtime({}),
    join(workspace, '..', 'threads'),
    join(workspace, '..', 'projects'),
    workspace
  )
  host.attachRouter({
    snapshot: () => ({ routers: [], workers: [] }),
    artifactsRoot: () => artifacts.trustedRoot(),
    artifactsLocation: () => artifacts.location(),
    taskPreview: async () => null,
    miniappSkillFile: () => miniapps?.skillFile ?? null
  })
  return host
}

test('the bundled mini app skill opens in the viewer only while mini apps are on', async (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-task-previews-skill-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const data = join(base, 'data')
  const workspace = join(base, 'workspace')
  const skillDir = join(base, 'resources', 'miniapp-skill')
  mkdirSync(data)
  mkdirSync(workspace)
  mkdirSync(skillDir, { recursive: true })
  const skillFile = join(skillDir, 'SKILL.md')
  writeFileSync(skillFile, '---\nname: owlto-mini-app\n---\n# Owlto mini apps\n')
  const artifacts = new TaskArtifacts(data, join(data, 'task-artifacts'))
  const target = { ref: 'SKILL.md', base: { kind: 'miniappSkill' } }

  const on = previewHost(artifacts, [], workspace, [], { on: true, skillFile })
  const shown = await on.previewFile(target)
  assert.equal(shown.status, 'ok')
  assert.equal(shown.preview.label, 'owlto-mini-app/SKILL.md')
  assert.match(shown.preview.body.text, /# Owlto mini apps/)

  const off = previewHost(artifacts, [], workspace, [], { on: false, skillFile })
  assert.equal((await off.previewFile(target)).status, 'missing')
  assert.equal(
    (await off.previewFile({ ref: skillFile, base: { kind: 'none' } })).status,
    'outside'
  )
})

test('the host keeps the artifacts location out of user roots even after the root is redirected', async (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-task-previews-host-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const data = join(base, 'data')
  const workspace = join(base, 'workspace')
  mkdirSync(data)
  mkdirSync(workspace)
  symlinkSync(data, join(base, 'alias'))
  const artifacts = new TaskArtifacts(data, join(data, 'task-artifacts'))
  const folder = artifacts.ensure('w_0000aaaa')
  writeFileSync(join(folder, 'index.html'), '<p>inside</p>')
  mkdirSync(join(folder, 'sub'))
  // An ordinary project somewhere else, which must keep working.
  const own = join(base, 'own')
  mkdirSync(join(own, 'docs'), { recursive: true })
  writeFileSync(join(own, 'docs', 'readme.md'), 'own project')
  // A look-alike tree the artifacts root will be redirected to.
  const elsewhere = join(base, 'elsewhere')
  mkdirSync(join(elsewhere, 'w_0000aaaa', 'sub'), { recursive: true })
  writeFileSync(join(elsewhere, 'w_0000aaaa', 'index.html'), '<p>elsewhere</p>')
  writeFileSync(join(elsewhere, 'w_0000aaaa', 'sub', 'leak.txt'), 'elsewhere')

  const page = join(data, 'task-artifacts', 'w_0000aaaa', 'index.html')
  const sub = join(data, 'task-artifacts', 'w_0000aaaa', 'sub')
  const view = (host, ref) => host.previewFile({ ref, base: { kind: 'none' } })
  const placements = {
    'at the artifacts root': join(data, 'task-artifacts'),
    'at a worker folder': folder,
    'above it (the data root)': data,
    'through a data root alias': join(base, 'alias', 'task-artifacts', 'w_0000aaaa')
  }
  // On a case-insensitive disk (the macOS default) another spelling names the same folder.
  if (existsSync(join(data, 'TASK-ARTIFACTS')))
    placements['in another letter case'] = join(data, 'TASK-ARTIFACTS', 'w_0000aaaa')
  const hostFor = (path) =>
    previewHost(
      artifacts,
      [
        { id: 'p1', name: 'overlap', path },
        { id: 'p2', name: 'own', path: own }
      ],
      workspace
    )

  for (const [label, path] of Object.entries(placements)) {
    const host = hostFor(path)
    assert.equal((await view(host, page)).status, 'ok', `${label}: the preview opens`)
    assert.equal((await view(host, sub)).status, 'unlisted', `${label}: its folders are not listed`)
    assert.equal(
      (await view(host, join(own, 'docs', 'readme.md'))).preview.body.text,
      'own project'
    )
    assert.deepEqual(
      (await view(host, join(own, 'docs'))).preview.body.entries.map((e) => e.name),
      ['readme.md']
    )
  }

  // The artifacts root is redirected before the viewer opens: the router no longer trusts it.
  renameSync(join(data, 'task-artifacts'), join(base, 'moved'))
  symlinkSync(elsewhere, join(data, 'task-artifacts'))
  assert.equal(artifacts.trustedRoot(), null)
  for (const [label, path] of Object.entries(placements)) {
    const host = hostFor(path)
    const opened = await view(host, page)
    assert.notEqual(opened.status, 'ok', `${label}: no file through the redirected root`)
    assert.doesNotMatch(JSON.stringify(opened), /elsewhere/)
    const listed = await view(host, sub)
    assert.notEqual(listed.status, 'ok', `${label}: no folder through the redirected root`)
    assert.doesNotMatch(JSON.stringify(listed), /leak\.txt/)
    await assert.rejects(
      host.previewedPath(page),
      /cannot be opened/,
      `${label}: not opened elsewhere`
    )
    // The user's own project is unaffected.
    assert.equal(
      (await view(host, join(own, 'docs', 'readme.md'))).preview.body.text,
      'own project'
    )
    assert.equal(
      await host.previewedPath(join(own, 'docs', 'readme.md')),
      join(own, 'docs', 'readme.md')
    )
  }
})

test('a workspace, project, or worker folder that is a symlink into the artifacts location stays out', async (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-task-previews-alias-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const data = join(base, 'data')
  mkdirSync(data)
  const artifacts = new TaskArtifacts(data, join(data, 'task-artifacts'))
  const folder = artifacts.ensure('w_0000aaaa')
  writeFileSync(join(folder, 'index.html'), '<p>artifact</p>')
  mkdirSync(join(folder, 'sub'))
  writeFileSync(join(folder, 'sub', 'note.txt'), 'artifact note')
  const own = join(base, 'own')
  mkdirSync(join(own, 'docs'), { recursive: true })
  writeFileSync(join(own, 'docs', 'readme.md'), 'own project')
  // Direct aliases: each symlink points straight at the reserved root or a worker folder,
  // so no `task-artifacts` appears in the configured path itself.
  const workspaceAlias = join(base, 'workspace-alias')
  const projectAlias = join(base, 'project-alias')
  const cwdAlias = join(base, 'cwd-alias')
  const ancestorAlias = join(base, 'ancestor-alias')
  symlinkSync(folder, workspaceAlias)
  symlinkSync(join(data, 'task-artifacts'), projectAlias)
  symlinkSync(join(data, 'task-artifacts', 'w_0000aaaa'), cwdAlias)
  symlinkSync(data, ancestorAlias)
  const ownAlias = join(base, 'own-alias')
  symlinkSync(own, ownAlias)
  const host = previewHost(
    artifacts,
    [
      { id: 'p1', name: 'project-alias', path: projectAlias },
      { id: 'p2', name: 'own-alias', path: ownAlias }
    ],
    workspaceAlias,
    [{ id: 's1', cwd: cwdAlias, updatedAt: '1' }]
  )
  const view = (ref) => host.previewFile({ ref, base: { kind: 'none' } })
  const userRoots = async () =>
    (await host.previewScope()).roots.filter((r) => !r.resolved).map((r) => r.path)
  const requests = {
    'workspace alias': workspaceAlias,
    'project alias': join(projectAlias, 'w_0000aaaa'),
    'worker cwd alias': cwdAlias,
    'ancestor alias': join(ancestorAlias, 'task-artifacts', 'w_0000aaaa')
  }
  const own_ok = async () => {
    assert.equal((await view(join(ownAlias, 'docs', 'readme.md'))).preview.body.text, 'own project')
    assert.deepEqual(
      (await view(join(ownAlias, 'docs'))).preview.body.entries.map((e) => e.name),
      ['readme.md']
    )
    assert.equal(
      await host.previewedPath(join(ownAlias, 'docs', 'readme.md')),
      join(ownAlias, 'docs', 'readme.md')
    )
  }

  // Trusted: no alias is a user root; files open through the anchor; folders are not listed.
  assert.deepEqual(await userRoots(), [ownAlias])
  for (const [label, path] of Object.entries(requests)) {
    assert.equal((await view(join(path, 'index.html'))).status, 'ok', `${label}: file`)
    assert.equal((await view(join(path, 'sub'))).status, 'unlisted', `${label}: folder`)
  }
  await own_ok()

  const refused = async (state) => {
    assert.equal(artifacts.trustedRoot(), null)
    assert.deepEqual(await userRoots(), [ownAlias], `${state}: no alias becomes a user root`)
    for (const [label, path] of Object.entries(requests)) {
      const file = await view(join(path, 'index.html'))
      assert.notEqual(file.status, 'ok', `${state}, ${label}: no file`)
      assert.doesNotMatch(JSON.stringify(file), /<p>artifact<\/p>/)
      const listed = await view(join(path, 'sub'))
      assert.notEqual(listed.status, 'ok', `${state}, ${label}: no folder`)
      assert.doesNotMatch(JSON.stringify(listed), /note\.txt/)
      await assert.rejects(host.previewedPath(join(path, 'index.html')), /cannot be opened/)
    }
    await own_ok()
  }
  // Redirected: the tree moves, and a symlink keeps the original path pointing at it.
  const moved = join(base, 'moved')
  renameSync(join(data, 'task-artifacts'), moved)
  symlinkSync(moved, join(data, 'task-artifacts'))
  await refused('redirected')
  // Missing: nothing at the reserved location at all.
  rmSync(join(data, 'task-artifacts'))
  await refused('missing')
})
