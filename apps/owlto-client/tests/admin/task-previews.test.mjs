import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { memoryRouterStore } from '../fixtures/router-store.mjs'

const require = createRequire(import.meta.url)
const MIGRATIONS = resolve(dirname(fileURLToPath(import.meta.url)), '../../migrations')
const {
  artifactLine,
  checkoutOnly,
  parseReport,
  parseToolReport,
  previewCsp,
  previewNavigationAllowed,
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
  const artifacts = new TaskArtifacts(root)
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

  // A final message may carry a preview too; the output schema lists both shapes.
  const final = parseReport(
    null,
    JSON.stringify({ status: 'done', summary: 'Ok.', artifacts: [preview] })
  )
  assert.equal(final.degraded, false)
  assert.equal(final.report.artifacts[0].kind, 'preview')
  const items = WORKER_REPORT_JSON_SCHEMA.properties.artifacts.items
  assert.equal(items.anyOf.length, 2)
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
    previewNavigationAllowed({ current, target, fromApp })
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
  const inbox = { add: (_routerId, body) => events.push(body), settle: () => {} }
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
    format: 'html'
  })
  assert.equal(pool.taskPreview(join(folder, 'other.html')), null)

  pool.dropThread('thread-1')
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(existsSync(folder), false, "a deleted thread's previews go with it")
  assert.ok(existsSync(artifacts.folder('w_0000aaaa')), "other workers' previews stay")
})
