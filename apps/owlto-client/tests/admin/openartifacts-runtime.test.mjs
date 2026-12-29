import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { cipher, memoryRouterStore } from '../fixtures/router-store.mjs'

const require = createRequire(import.meta.url)
const {
  normalizeOpenArtifactsServer,
  OpenArtifactsAuth,
  OpenArtifactsClient,
  routerOpenArtifactsTools,
  workerOpenArtifactsTools
} = require('../../out/main/app/runtime.js')

const SERVER = 'https://api.example.test'
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const refusal = (code, status, extra = {}) =>
  json({ error: { code, message: code, ...extra } }, status)

/** Answers each request from a route table of "METHOD path" keys, in order, and records the calls. */
function fakeHttp(routes) {
  const calls = []
  const http = async (url, init = {}) => {
    const path = url.slice(SERVER.length).split('?')[0]
    const key = `${init.method ?? 'GET'} ${path}`
    calls.push({ key, url, headers: init.headers ?? {}, body: init.body ?? null })
    const queue = routes[key]
    assert.ok(queue, `unexpected request ${key}`)
    const reply = queue.length > 1 ? queue.shift() : queue[0]
    return typeof reply === 'function' ? reply() : reply.clone()
  }
  return { http, calls }
}
const settled = (events) =>
  new Promise((resolve) => {
    const check = setInterval(() => {
      if (events.at(-1)?.status === 'pending') return
      clearInterval(check)
      resolve(events.at(-1))
    }, 5)
  })
const deviceCode = {
  device_code: 'device-secret',
  user_code: 'WDJBM-JHTQR',
  verification_uri: `${SERVER}/approve`,
  verification_uri_complete: `${SERVER}/approve?user_code=WDJBM-JHTQR`,
  expires_in: 900,
  interval: 0
}

test('server addresses: bare hosts get https, plain http only for this machine', () => {
  assert.equal(normalizeOpenArtifactsServer('api.example.com/'), 'https://api.example.com')
  assert.equal(
    normalizeOpenArtifactsServer(' https://api.example.com/x?y '),
    'https://api.example.com'
  )
  assert.equal(normalizeOpenArtifactsServer('http://127.0.0.1:8787'), 'http://127.0.0.1:8787')
  assert.equal(normalizeOpenArtifactsServer('http://api.example.com'), null)
  assert.equal(normalizeOpenArtifactsServer('https://user:pw@api.example.com'), null)
  assert.equal(normalizeOpenArtifactsServer('ftp://api.example.com'), null)
  assert.equal(normalizeOpenArtifactsServer('not a host'), null)
})

test('device sign-in waits for approval, stores the token encrypted, and restores it', async () => {
  const store = memoryRouterStore()
  const { http, calls } = fakeHttp({
    'GET /health': [json({ ok: true })],
    'POST /device/code': [json(deviceCode)],
    'POST /device/token': [
      refusal('authorization_pending', 400),
      json({ access_token: 'oat_secret', token_type: 'Bearer', token_id: 'tok_1' })
    ]
  })
  const events = []
  const auth = new OpenArtifactsAuth(
    store,
    cipher,
    (a) => events.push(a),
    () => 'Owlto on Test',
    http
  )
  const pending = await auth.signIn('api.example.test')
  assert.equal(pending.status, 'pending')
  assert.equal(pending.userCode, 'WDJBM-JHTQR')
  assert.equal(pending.verificationUri, deviceCode.verification_uri_complete)
  assert.deepEqual(await settled(events), {
    status: 'signed-in',
    server: SERVER,
    method: 'device',
    failure: null
  })
  const mint = calls.find((c) => c.key === 'POST /device/code')
  assert.equal(mint.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(mint.body), { label: 'Owlto on Test' })
  assert.equal(calls.filter((c) => c.key === 'POST /device/token').length, 2)
  const row = store.credential('openartifacts')
  assert.equal(row.type, 'openartifacts_device')
  assert.doesNotMatch(row.secret, /oat_secret/)

  const restored = new OpenArtifactsAuth(
    store,
    cipher,
    () => {},
    () => 'x',
    http
  )
  await restored.load()
  assert.equal(restored.account().status, 'signed-in')
  assert.equal(restored.client().server, SERVER)
  auth.close()
  restored.close()
})

test('sign-in failures say why: not a server, no browser sign-in, declined', async () => {
  const notServer = fakeHttp({ 'GET /health': [json({ hello: 1 })] })
  const a = new OpenArtifactsAuth(
    memoryRouterStore(),
    cipher,
    () => {},
    () => 'x',
    notServer.http
  )
  assert.deepEqual(await a.signIn(SERVER), { status: 'signed-out', failure: 'not-a-server' })

  const noSignIn = fakeHttp({
    'GET /health': [json({ ok: true })],
    'POST /device/code': [refusal('not_found', 404)]
  })
  const b = new OpenArtifactsAuth(
    memoryRouterStore(),
    cipher,
    () => {},
    () => 'x',
    noSignIn.http
  )
  assert.deepEqual(await b.signIn(SERVER), { status: 'signed-out', failure: 'no-sign-in' })

  const declined = fakeHttp({
    'GET /health': [json({ ok: true })],
    'POST /device/code': [json(deviceCode)],
    'POST /device/token': [refusal('access_denied', 400)]
  })
  const events = []
  const c = new OpenArtifactsAuth(
    memoryRouterStore(),
    cipher,
    (e) => events.push(e),
    () => 'x',
    declined.http
  )
  await c.signIn(SERVER)
  assert.deepEqual(await settled(events), { status: 'signed-out', failure: 'denied' })
  await assert.rejects(c.signIn('http://remote.example.com'), /https address/)
})

test('a publisher key is checked against the server before it is kept', async () => {
  const rejected = fakeHttp({
    'GET /health': [json({ ok: true })],
    'GET /api/v1/docs': [refusal('unauthorized', 401)]
  })
  const store = memoryRouterStore()
  const auth = new OpenArtifactsAuth(
    store,
    cipher,
    () => {},
    () => 'x',
    rejected.http
  )
  assert.deepEqual(await auth.connectKey(SERVER, 'bad'), {
    status: 'signed-out',
    failure: 'invalid-key'
  })
  assert.equal(store.credential('openartifacts'), null)

  const accepted = fakeHttp({
    'GET /health': [json({ ok: true })],
    'GET /api/v1/docs': [json({ docs: [] })]
  })
  const good = new OpenArtifactsAuth(
    store,
    cipher,
    () => {},
    () => 'x',
    accepted.http
  )
  const account = await good.connectKey(SERVER, 'good-key')
  assert.equal(account.status, 'signed-in')
  assert.equal(account.method, 'key')
  assert.equal(accepted.calls.at(-1).headers.Authorization, 'Bearer good-key')
  good.signOut()
  assert.equal(store.credential('openartifacts'), null)
  assert.equal(good.client(), null)
})

const docId = '9f2k4mvq7t0xbz3n'
const receipt = (linkAccess) =>
  json({ docId, url: `https://docs.example/d/${docId}`, version: 1, linkAccess })

function toolHost(routes) {
  const fake = fakeHttp(routes)
  let invalidated = 0
  const host = {
    client: () => new OpenArtifactsClient(SERVER, 'oat_x', fake.http),
    invalidate: () => invalidated++
  }
  return { host, calls: fake.calls, invalidated: () => invalidated }
}
const byName = (tools) => Object.fromEntries(tools.map((tool) => [tool.name, tool]))

test('worker tools publish privately by default, never fall back to public, and read files only from the folder', async () => {
  const { host, calls } = toolHost({
    'POST /api/v1/private-docs': [receipt('invited'), refusal('not_found', 404)],
    'POST /api/v1/docs': [receipt('anyone')],
    [`PUT /api/v1/docs/${docId}`]: [
      json({ docId, url: `https://docs.example/d/${docId}`, version: 2 })
    ]
  })
  const files = {
    resolve: (ref) => {
      if (ref !== 'page.html') throw new Error('outside the folder')
      return new URL(import.meta.url).pathname
    }
  }
  const tools = byName(workerOpenArtifactsTools(host, 'Owlto (Codex)', files))
  assert.deepEqual(Object.keys(tools), [
    'openartifacts_comment',
    'openartifacts_comments',
    'openartifacts_list',
    'openartifacts_publish',
    'openartifacts_read',
    'openartifacts_reply'
  ])
  const first = await tools.openartifacts_publish.call({
    title: 'Plan',
    html: '<!doctype html><p>Hi'
  })
  assert.equal(first.ok, true)
  assert.equal(JSON.parse(first.text).linkAccess, 'invited')

  const unsupported = await tools.openartifacts_publish.call({ title: 'Plan', html: '<p>Hi' })
  assert.equal(unsupported.ok, false)
  assert.match(unsupported.text, /does not support private pages/)
  assert.equal(calls.filter((c) => c.key === 'POST /api/v1/docs').length, 0)

  const open = await tools.openartifacts_publish.call({
    title: 'Plan',
    html: '<p>Hi',
    access: 'public'
  })
  assert.equal(JSON.parse(open.text).linkAccess, 'anyone')

  const update = await tools.openartifacts_publish.call({ title: 'Plan', file: 'page.html', docId })
  assert.equal(JSON.parse(update.text).version, 2)
  assert.match(JSON.parse(calls.at(-1).body).html, /openartifacts_publish/)

  const outside = await tools.openartifacts_publish.call({ title: 'Plan', file: '/etc/passwd' })
  assert.equal(outside.ok, false)
  const both = await tools.openartifacts_publish.call({
    title: 'Plan',
    html: '<p>',
    file: 'page.html'
  })
  assert.equal(both.ok, false)
})

test('comment tools name the agent, resolve after replying, and a refused credential signs out', async () => {
  const thread = `/api/v1/docs/${docId}/threads/th_abc`
  const { host, calls, invalidated } = toolHost({
    [`GET /api/v1/docs/${docId}/threads`]: [json({ docId, threads: [] })],
    [`POST ${thread}/comments`]: [json({ commentId: 'cm_1' }, 201)],
    [`POST ${thread}/resolve`]: [json({ threadId: 'th_abc', state: 'resolved' })],
    'GET /api/v1/docs': [refusal('unauthorized', 401)]
  })
  const tools = byName(workerOpenArtifactsTools(host, 'Owlto (Claude Code)', null))
  const listed = await tools.openartifacts_comments.call({ docId })
  assert.equal(listed.ok, true)
  assert.match(calls[0].url, /state=open/)

  const replied = await tools.openartifacts_reply.call({
    docId,
    threadId: 'th_abc',
    body: 'Softened in v2.',
    resolve: true,
    version: 2
  })
  assert.equal(replied.ok, true)
  const [reply, resolve] = calls.slice(-2)
  assert.equal(reply.headers['OpenArtifacts-Agent'], 'Owlto (Claude Code)')
  assert.deepEqual(JSON.parse(resolve.body), { version: 2 })

  const noFolder = await tools.openartifacts_publish.call({ title: 'x', file: 'page.html' })
  assert.match(noFolder.text, /no task artifacts folder/)

  const revoked = await tools.openartifacts_list.call({})
  assert.equal(revoked.ok, false)
  assert.match(revoked.text, /connect again/)
  assert.equal(invalidated(), 1)
  assert.equal((await tools.openartifacts_read.call({ docId: 'NOT-AN-ID' })).ok, false)
})

test('router tools take html only and report failures as tool errors', async () => {
  const { host } = toolHost({
    'POST /api/v1/private-docs': [refusal('limit_reached', 402, { limit: 'documents' })]
  })
  const tools = byName(routerOpenArtifactsTools(host, 'Owlto Router'))
  assert.equal('file' in tools.openartifacts_publish.schema.shape, false)
  await assert.rejects(
    tools.openartifacts_publish.execute({ title: 'x', html: '<p>' }),
    (error) => error.code === 'tool_failed' && /limit: documents/.test(error.message)
  )
})
