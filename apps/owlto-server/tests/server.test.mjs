import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'
import {
  answerText,
  conversationText,
  decodeWire,
  encodeWire,
  fileKeyCipher,
  listDirectory,
  OwltoStore,
  openNodeSqlite,
  privateListenHost,
  readCookie,
  resolveListen,
  say,
  secretKeyPath,
  tailscaleAddress,
  WebAuth
} from '../dist/testing.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const BIN = resolve(here, '../bin/owlto.mjs')
const MIGRATIONS = resolve(here, '../../../packages/owlto-sdk/migrations')

function tempRoot(t) {
  const root = mkdtempSync(join(tmpdir(), 'owlto-server-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('secrets are sealed under a private key file and refuse tampering', async (t) => {
  const root = tempRoot(t)
  const cipher = fileKeyCipher(root)
  assert.equal(await cipher.unavailable(), null)
  assert.equal(statSync(secretKeyPath(root)).mode & 0o777, 0o600)
  const sealed = await cipher.encrypt('gh_token_123')
  assert.notEqual(sealed, 'gh_token_123')
  assert.deepEqual(await fileKeyCipher(root).decrypt(sealed), {
    plain: 'gh_token_123',
    stale: false
  })
  const flipped = `${sealed.slice(0, -4)}${sealed.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA'}`
  await assert.rejects(() => cipher.decrypt(flipped))
  await assert.rejects(
    () => fileKeyCipher(tempRoot(t)).decrypt(sealed),
    'another key cannot open it'
  )
})

test('the Web UI listens only on loopback and Tailscale addresses', async () => {
  assert.equal(privateListenHost('127.0.0.1'), true)
  assert.equal(privateListenHost('::1'), true)
  assert.equal(privateListenHost('100.101.102.103'), true)
  assert.equal(tailscaleAddress('100.63.0.1'), false, 'below the CGNAT range')
  assert.equal(privateListenHost('0.0.0.0'), false)
  assert.equal(privateListenHost('192.168.1.10'), false)
  assert.equal(privateListenHost('localhost'), false, 'names could resolve anywhere')
  assert.deepEqual(await resolveListen(['127.0.0.1:7820']), [{ host: '127.0.0.1', port: 7820 }])
  await assert.rejects(() => resolveListen(['0.0.0.0:7820']), /SSH tunnel or Tailscale/)
  await assert.rejects(() => resolveListen(['127.0.0.1']), /host:port/)
})

test('sign-in links work once and sessions survive a restart', (t) => {
  const root = tempRoot(t)
  const auth = new WebAuth(root)
  const link = auth.mintLink()
  const granted = auth.redeem(link)
  assert.ok(granted)
  assert.equal(auth.redeem(link), null, 'a link is good once')
  assert.equal(auth.redeem('made-up'), null)
  assert.equal(new WebAuth(root).valid(granted.session), true, 'kept on disk as a hash')
  assert.equal(auth.valid('made-up'), false)
  assert.equal(auth.valid(null), false)
  assert.equal(auth.revokeAll(), 1)
  assert.equal(new WebAuth(root).valid(granted.session), false)
  assert.equal(readCookie('a=1; owlto_session=abc=; b=2', 'owlto_session'), 'abc=')
})

test('the wire keeps bytes, Buffers included', () => {
  const bytes = new Uint8Array([0, 1, 254, 255])
  const message = {
    t: 'call',
    id: 1,
    channel: 'owlto:attachment-stage',
    input: { data: bytes, copy: Buffer.from(bytes) }
  }
  const back = decodeWire(encodeWire(message))
  assert.ok(back.input.data instanceof Uint8Array)
  assert.deepEqual([...back.input.data], [...bytes])
  assert.deepEqual([...back.input.copy], [...bytes])
})

test('the store runs its migrations and queries on node:sqlite', (t) => {
  const root = tempRoot(t)
  const store = new OwltoStore(openNodeSqlite(join(root, 'owlto.db')), MIGRATIONS)
  t.after(() => store.close())
  store.saveSettings({ ...store.settings(), language: 'zh-CN' })
  assert.equal(store.settings().language, 'zh-CN')
  assert.match(store.deviceId, /^dv_/)
})

test('the folder picker lists folders first and can include files', (t) => {
  const root = tempRoot(t)
  mkdirSync(join(root, 'b-folder'))
  mkdirSync(join(root, '.hidden'))
  writeFileSync(join(root, 'a-file.txt'), '')
  const folders = listDirectory(root, false)
  assert.deepEqual(folders.entries, [{ name: 'b-folder', kind: 'folder' }])
  assert.equal(folders.parent, dirname(root))
  assert.deepEqual(
    listDirectory(root, true).entries.map((entry) => entry.name),
    ['b-folder', 'a-file.txt']
  )
})

function freePort() {
  return new Promise((resolvePort) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
  })
}

function run(root, ...args) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(process.execPath, [
      '--disable-warning=ExperimentalWarning',
      BIN,
      '--data-root',
      root,
      ...args
    ])
    let out = ''
    child.stdout.on('data', (chunk) => {
      out += chunk
    })
    child.stderr.on('data', (chunk) => {
      out += chunk
    })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolveRun(out) : reject(new Error(out))))
  })
}

async function waitFor(check, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('timed out')
}

test('serve, sign in from a link, and call the core over the WebSocket', async (t) => {
  const root = tempRoot(t)
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const daemon = spawn(
    process.execPath,
    [
      '--disable-warning=ExperimentalWarning',
      BIN,
      '--data-root',
      root,
      'serve',
      '--listen',
      `127.0.0.1:${port}`
    ],
    { stdio: 'ignore' }
  )
  t.after(() => daemon.kill('SIGKILL'))
  await waitFor(() => existsSync(join(root, 'owlto.sock')))
  await waitFor(() =>
    fetch(base).then(
      () => true,
      () => false
    )
  )
  assert.equal(statSync(join(root, 'owlto.sock')).mode & 0o777, 0o600)

  assert.match(await run(root, 'status'), new RegExp(`Web UI: ${base}`))
  assert.equal((await fetch(base)).status, 401, 'signed out')

  const link = (await run(root, 'web', 'link')).split('\n')[0]
  assert.ok(link.startsWith(`${base}/login?token=`))
  const login = await fetch(link, { redirect: 'manual' })
  assert.equal(login.status, 302)
  const cookie = login.headers.get('set-cookie')
  assert.match(cookie, /HttpOnly/)
  assert.match(cookie, /SameSite=Strict/)
  const session = cookie.split(';')[0]
  assert.equal((await fetch(link, { redirect: 'manual' })).status, 401, 'the link is spent')

  const refused = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
    headers: { cookie: session, origin: 'https://evil.example' }
  })
  await new Promise((r) => refused.once('error', r))

  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
    headers: { cookie: session, origin: base }
  })
  await new Promise((r, reject) => {
    ws.once('open', r)
    ws.once('error', reject)
  })
  const reply = await new Promise((r) => {
    ws.on('message', (data) => {
      const message = decodeWire(String(data))
      if (message.t === 'reply' && message.id === 1) r(message.reply)
    })
    ws.send(encodeWire({ t: 'call', id: 1, channel: 'owlto:snapshot', input: undefined }))
  })
  assert.equal(reply.ok, true)
  assert.ok(Array.isArray(reply.value.projects))
  ws.close()

  const project = join(root, 'demo')
  mkdirSync(project)
  assert.match(await run(root, 'projects', 'add', project), /Added demo/)
  assert.match(await run(root, 'projects'), /demo/)
  await assert.rejects(() => run(root, 'projects', 'add', join(root, 'missing')), /not a folder/)

  await run(root, 'stop')
  await waitFor(() => daemon.exitCode !== null)
})

function thread(id, extra = {}) {
  return {
    id,
    deviceId: 'dev-1',
    title: `Thread ${id}`,
    inbox: false,
    itemCount: 1,
    archivedAt: null,
    error: null,
    createdAt: '2026-12-16T08:00:00.000Z',
    updatedAt: '2026-12-16T08:00:00.000Z',
    ...extra
  }
}
const entry = (position, item) => ({
  position,
  rev: 1,
  item: { status: 'completed', detail: '', turnId: null, ...item }
})

test('the CLI prints the conversation in time order with a line at each thread change', () => {
  const inbox = thread('inbox', { inbox: true, title: null })
  const a = thread('a', { updatedAt: '2026-12-16T08:05:00.000Z' })
  const b = thread('b', {
    updatedAt: '2026-12-16T08:04:00.000Z',
    error: { code: 'not_connected', message: 'No agent' }
  })
  const items = {
    inbox: [
      entry(0, {
        id: 'm1',
        kind: 'user',
        text: 'fix login',
        mirror: true,
        at: '2026-12-16T08:01:00.000Z'
      }),
      entry(1, {
        id: 'q',
        kind: 'assistant',
        text: 'Which one?',
        choices: ['Login', 'Docs'],
        at: '2026-12-16T08:06:00.000Z'
      })
    ],
    a: [
      entry(0, { id: 'm1', kind: 'user', text: 'fix login', at: '2026-12-16T08:01:00.000Z' }),
      entry(1, { id: 'r1', kind: 'assistant', text: 'On it.', at: '2026-12-16T08:02:00.000Z' }),
      entry(2, { id: 'm3', kind: 'user', text: 'and the test', at: '2026-12-16T08:05:00.000Z' })
    ],
    b: [entry(0, { id: 'm2', kind: 'user', text: 'write docs', at: '2026-12-16T08:03:00.000Z' })]
  }
  const text = conversationText(inbox, [inbox, a, b], items, 10)
  const order = ['fix login', 'On it.', 'write docs', 'and the test', 'Which one?', '1. Login']
  const at = order.map((line) => text.indexOf(line))
  assert.ok(
    at.every((i, n) => i >= 0 && (n === 0 || i > at[n - 1])),
    text
  )
  assert.equal(text.split('fix login').length, 2, 'the inbox copy is left out')
  assert.equal(text.match(/~~~~~~/g)?.length, 3, 'a line opens the list and marks each switch')
  assert.match(text, /\(failed\) No agent/)
})

test('a number answers the message router with that choice', () => {
  const items = [
    entry(0, { id: 'q', kind: 'assistant', text: 'Which one?', choices: ['Login', 'Docs'] })
  ]
  assert.equal(answerText('2', items), 'Docs')
  assert.equal(answerText('3', items), '3')
  assert.equal(answerText('Docs please', items), 'Docs please')
  assert.equal(answerText('1', []), '1')
})

test('the CLI reports where the message router put a message, or its question', async () => {
  const inbox = thread('inbox', { inbox: true })
  const sent = []
  let listener = null
  const call = async (method, input) => {
    if (method === 'snapshot')
      return { settings: { features: { hideThreads: false } }, routers: [inbox] }
    if (method === 'router-create') return inbox
    if (method === 'router-items') return [entry(0, { id: 'old', kind: 'user', text: 'old' })]
    if (method === 'router-send') {
      sent.push(input)
      queueMicrotask(() => listener(script.shift()(input)))
      return undefined
    }
    throw new Error(method)
  }
  const listen = (fn) => {
    listener = fn
    return () => {
      listener = () => {}
    }
  }
  let script = [
    (input) => ({
      type: 'thread-items',
      routerId: 'a',
      items: [entry(3, { id: input.commandId, kind: 'user', text: input.text })]
    })
  ]
  assert.deepEqual(await say(call, listen, 'fix login'), { kind: 'thread', routerId: 'a' })
  script = [
    () => ({
      type: 'thread-items',
      routerId: 'inbox',
      items: [entry(1, { id: 'q', kind: 'assistant', text: 'Which one?', choices: ['A', 'B'] })]
    })
  ]
  assert.deepEqual(await say(call, listen, 'do it'), {
    kind: 'question',
    question: 'Which one?',
    choices: ['A', 'B']
  })
  assert.equal(sent[1].routerId, 'inbox')
})

test('General from the CLI: one conversation, messages placed in threads', async (t) => {
  const root = tempRoot(t)
  const port = await freePort()
  const daemon = spawn(
    process.execPath,
    [
      '--disable-warning=ExperimentalWarning',
      BIN,
      '--data-root',
      root,
      'serve',
      '--listen',
      `127.0.0.1:${port}`
    ],
    { stdio: 'ignore' }
  )
  t.after(() => daemon.kill('SIGKILL'))
  await waitFor(() => existsSync(join(root, 'owlto.sock')))

  // With Threads hidden, `new` without a project writes in General too.
  assert.match(await run(root, 'threads', 'hide'), /hidden/)

  // No agent is connected, so the router's fallback starts a thread, then stays in it.
  const first = await run(root, 'say', 'fix the login bug')
  const id = first.match(/→ (\S+)/)?.[1]
  assert.ok(id, first)
  assert.match(await run(root, 'new', 'and add a test'), new RegExp(`→ ${id}`))
  const threads = await run(root, 'threads')
  assert.match(threads, /\(conversation inbox\)/)
  assert.equal(threads.trim().split('\n').length, 2, 'the inbox and one thread')
  const conversation = await run(root, 'conversation')
  assert.ok(conversation.indexOf('> fix the login bug') < conversation.indexOf('> and add a test'))
  assert.match(conversation, new RegExp(id))

  // Shown again, `new` starts a thread of the user's own, outside General.
  assert.match(await run(root, 'threads', 'show'), /shown/)
  const own = (await run(root, 'new', 'a thread of my own')).trim()
  assert.notEqual(own, id)
  assert.doesNotMatch(await run(root, 'conversation'), /a thread of my own/)
  await run(root, 'stop')
  await waitFor(() => daemon.exitCode !== null)
})
