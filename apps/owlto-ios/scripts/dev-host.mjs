#!/usr/bin/env node
/**
 * A development host for the iOS app: the desktop app's real Remote Router host
 * (`RemoteService` — pairing, handshake, encryption, RPC) with a scripted Router behind it, so
 * the phone can be built and tested without a real Mac setup, agents, or API keys.
 *
 * It loads the desktop app's built main-process code, so build that first:
 *
 *   pnpm --filter owlto-client build
 *   node apps/owlto-ios/scripts/dev-host.mjs [--port 47330] [--data <dir>]
 *
 * It prints a pairing code; in the simulator, pair with 127.0.0.1:<port>. Pairings persist in
 * the data directory (default: a folder in the system temp directory).
 *
 * To try several Macs, run one dev host per Mac, each with its own --port, --data, and
 * --name. --peer <deviceId>:<name> (repeatable) adds asks between this host and that
 * device: give two hosts each other's device id (printed at start) and the phone, paired
 * with both, sees both sides of the same asks. A peer the phone is not paired with shows
 * as a device it can pair.
 *
 * --single-thread runs the host in single-thread mode: an inbox that new messages go to, and
 * a #design channel with one thread and two goals (one running, one draft).
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const here = dirname(fileURLToPath(import.meta.url))
const client = resolve(here, '../../owlto-client')
const require = createRequire(import.meta.url)
const { values: args } = parseArgs({
  options: {
    port: { type: 'string', default: '47330' },
    data: { type: 'string', default: join(tmpdir(), 'owlto-ios-dev-host') },
    /** A relay to register with, e.g. ws://127.0.0.1:8790 from `pnpm --filter @owlto/relay serve`. */
    relay: { type: 'string' },
    /** The name the phone lists this Mac under. */
    name: { type: 'string', default: 'Owlto Dev Host' },
    /** Another device to have asks with, as <deviceId>:<name>; repeatable. */
    peer: { type: 'string', multiple: true, default: [] },
    /** Single-thread mode: an inbox that new messages go to, and one channel with a thread. */
    'single-thread': { type: 'boolean', default: false }
  }
})

let runtime
try {
  runtime = require(join(client, 'out/main/app/runtime.js'))
} catch (error) {
  console.error('Build the desktop app first: pnpm --filter owlto-client build\n', error.message)
  process.exit(1)
}
const {
  OwltoStore,
  RemoteService,
  RemoteStore,
  connectFrames,
  dialRelay,
  dropRelayItem,
  lookupRendezvous,
  tcpListen,
  toFailure
} = runtime
if (!RemoteService) {
  console.error('This build of the desktop app has no Remote Router. Build a branch that has it.')
  process.exit(1)
}
const { openSqlite } = await import(join(client, 'tests/fixtures/sqlite.mjs'))

mkdirSync(args.data, { recursive: true })
const migrations = resolve(here, '../../../packages/owlto-sdk/migrations')
const db = new OwltoStore(openSqlite(join(args.data, 'owlto.db')), migrations)

/** Dev only: keeps the host's identity key in the clear. A real Mac uses safeStorage. */
const cipher = {
  unavailable: async () => null,
  encrypt: async (plain) => `dev:${Buffer.from(plain).toString('base64')}`,
  decrypt: async (encoded) => ({
    plain: Buffer.from(encoded.slice(4), 'base64').toString(),
    stale: false
  })
}

// MARK: Sample state

const now = () => new Date().toISOString()
const minutesAgo = (m) => new Date(Date.now() - m * 60_000).toISOString()
const projects = [
  { id: 'project-owls', name: 'Owls', path: '/Users/dev/Owls' },
  { id: 'project-website', name: 'website', path: '/Users/dev/website' }
]
const routers = new Map()
const items = new Map()
const workers = new Map()
const sessions = new Map()
let rev = 1

function item(kind, text, extra = {}) {
  return { id: randomUUID(), kind, status: 'completed', text, detail: '', turnId: null, ...extra }
}
function newRouter(title, projectId, updatedAt = now()) {
  const router = {
    id: randomUUID(),
    deviceId: db.deviceId,
    title,
    projectId,
    cwd: '/Users/dev',
    status: 'idle',
    rev: rev++,
    itemCount: 0,
    preview: null,
    projectsShown: null,
    error: null,
    tokens: null,
    native: null,
    unknownBatches: [],
    archivedAt: null,
    createdAt: updatedAt,
    updatedAt
  }
  routers.set(router.id, router)
  items.set(router.id, [])
  return router
}
function newWorker(router, provider, goal, status, extra = {}) {
  const session = {
    id: randomUUID(),
    provider,
    threadId: null,
    title: goal,
    cwd: '/Users/dev/Owls',
    projectPath: '/Users/dev/Owls',
    model: null,
    effort: null,
    permission: 'workspace-write',
    status: status === 'running' ? 'running' : 'idle',
    turnId: null,
    error: null,
    items: [item('user', goal)],
    requests: [],
    diff: '',
    tokens: null,
    createdAt: now(),
    updatedAt: now()
  }
  sessions.set(session.id, session)
  const worker = {
    id: `wk_${randomUUID().slice(0, 8)}`,
    routerId: router.id,
    projectId: router.projectId,
    sessionId: session.id,
    provider,
    goal,
    title: null,
    parentId: null,
    context: null,
    permission: 'workspace-write',
    next: null,
    pending: [],
    status,
    workspace: {
      kind: 'worktree',
      path: '/tmp/wt',
      cwd: '/tmp/wt',
      branch: `${provider === 'codex' ? 'codex' : 'claude'}/${goal.slice(0, 12).replace(/\W+/g, '-').toLowerCase()}`,
      base: 'head',
      baseBranch: null,
      baseCommit: null,
      state: 'active'
    },
    pullRequest: null,
    report: null,
    degraded: false,
    createdAt: now(),
    updatedAt: now(),
    ...extra
  }
  workers.set(worker.id, worker)
  return { worker, session }
}

// The pending request a phone can approve; ids are UUIDs, as the host's schemas require.
function commandRequest(session, command) {
  const request = {
    id: randomUUID(),
    kind: 'command',
    title: 'Run a command',
    detail: command,
    questions: [],
    status: 'pending',
    turnId: randomUUID()
  }
  session.requests.push(request)
  session.status = 'waiting'
  return request
}

const SAMPLE_DIFF = `diff --git a/apps/owlto-client/src/main/remote/rpc.ts b/apps/owlto-client/src/main/remote/rpc.ts
index 1111111..2222222 100644
--- a/apps/owlto-client/src/main/remote/rpc.ts
+++ b/apps/owlto-client/src/main/remote/rpc.ts
@@ -58,6 +58,10 @@ export class RpcConnection {
   async function handle(frame: Frame) {
-    const { method, params } = frame
+    const parsed = remoteCallSchema.safeParse(frame)
+    if (!parsed.success) {
+      return reply(frame.id, fail('invalid'))
+    }
+    const { method, params } = parsed.data
     reply(frame.id, ok(result))
   }
diff --git a/apps/owlto-client/tests/admin/remote-router.test.mjs b/apps/owlto-client/tests/admin/remote-router.test.mjs
new file mode 100644
--- /dev/null
+++ b/apps/owlto-client/tests/admin/remote-router.test.mjs
@@ -0,0 +1,3 @@
+import assert from 'node:assert/strict'
+import test from 'node:test'
+test('pairs with a code', async () => {})
`

function seed() {
  const busy = newRouter('移动端配对后的消息转发', 'project-owls', minutesAgo(2))
  const done = newWorker(busy, 'codex', '梳理 remote RPC 方法和 schema 校验', 'reported', {
    report: {
      status: 'done',
      summary:
        '12 个方法在 host 端都用本地 IPC 的同一套 schema 再校验一次。`sendRouter` 会拒绝笔记和附件。',
      artifacts: [{ kind: 'file', ref: 'src/main/remote/rpc.ts' }]
    }
  })
  done.session.items.push(item('assistant', '梳理完了：12 个方法都在 host 端再校验。'))
  done.session.diff = SAMPLE_DIFF
  const testing = newWorker(busy, 'claude-code', '为 remote-router 补集成测试', 'running', {
    pending: [{ id: 'pm_1', text: '顺便覆盖一下配对码过期的情况', createdAt: now() }],
    pullRequest: { owner: 'jackeydou', name: 'Owls', branch: 'claude/remote-tests', number: 192 }
  })
  testing.session.items.push(
    item('command', 'pnpm --filter owlto-client build'),
    item('files', 'tests/admin/remote-router.test.mjs'),
    item('assistant', '18 个用例写好了，跑一遍 test:admin。')
  )
  testing.session.diff = SAMPLE_DIFF
  commandRequest(testing.session, 'pnpm --filter owlto-client test:admin')
  pushItems(
    busy,
    [
      item(
        'user',
        '手机配对之后，要能在手机上给 Router 发消息、看到 Worker 的结果。先梳理 remote 的 RPC 方法，再补集成测试。'
      ),
      item('tool', 'list_projects'),
      item('reasoning', '先看 remote 的方法表，再决定怎么拆。'),
      item('command', 'rg remoteMethodSchemas apps/owlto-client/src'),
      item('assistant', '好的，拆成两件事并行做：'),
      item('worker', 'dispatch', { workerId: done.worker.id }),
      item('worker', 'dispatch', { workerId: testing.worker.id }),
      item('assistant', '第一个 Worker 完成了：12 个方法在 host 端都用同一套 schema 再校验一次。')
    ],
    false
  )

  const release = newRouter('Release 2026.11.1800 发布检查', 'project-owls', minutesAgo(18))
  release.unknownBatches = [{ id: 'batch_1', events: 2, createdAt: minutesAgo(20) }]
  const notes = newWorker(release, 'cursor', '发布说明补 Highlights', 'reported', {
    report: {
      status: 'needs_input',
      summary: '要不要在 Highlights 里写 Remote Router？',
      artifacts: []
    }
  })
  notes.session.requests.push({
    id: randomUUID(),
    kind: 'question',
    title: 'Highlights',
    detail: '',
    status: 'pending',
    turnId: randomUUID(),
    questions: [
      {
        id: 'q1',
        header: 'Highlights',
        question: '这次发布的 Highlights 要不要写 Remote Router？',
        isSecret: false,
        options: [
          { label: '写，放第一条', description: '它是这次最大的变化' },
          { label: '先不写', description: '等手机端一起发' }
        ]
      }
    ]
  })
  pushItems(
    release,
    [
      item('user', '检查 2026.11.1800 能不能发布'),
      item('worker', 'dispatch', { workerId: notes.worker.id }),
      item('assistant', 'release:check 通过，DMG 已上传。发布说明等你确认。')
    ],
    false
  )

  const hover = newRouter('侧边栏 hover 颜色统一', 'project-owls', minutesAgo(65))
  const hoverWorker = newWorker(hover, 'claude-code', '统一侧边栏 hover 颜色', 'reported', {
    report: { status: 'done', summary: '改好了，PR 检查已通过。', artifacts: [] }
  })
  pushItems(
    hover,
    [
      item('user', '侧边栏 hover 颜色统一成一种', {
        attachments: [
          { id: randomUUID(), name: 'sidebar-hover.png', mimeType: 'image/png', size: 182044 }
        ]
      }),
      item('worker', 'dispatch', { workerId: hoverWorker.worker.id }),
      item('assistant', '改好了，PR 检查已通过，可以合并。'),
      item('user', '> 改好了，PR 检查已通过，可以合并。\n\n合并前再截一张深色模式的图。'),
      item('forward', '深色模式下 hover 用 --color-sidebar-hover。', {
        detail: '参考这条结论',
        forward: {
          routerId: busy.id,
          title: busy.title,
          workerId: null,
          branch: 'claude/sidebar-hover'
        }
      })
    ],
    false
  )
  hover.error = { code: 'router_unavailable', message: 'The Router agent stopped responding.' }

  for (const spec of args.peer) seedPeer(spec)
}

// MARK: Asks between devices

/** Asks this host holds a side of, by id: the shape `peerAsks` summarizes. */
const asks = new Map()

/** The same id on both hosts for the same ask, so the phone can put the two sides together. */
function askId(from, to, n) {
  const hex = createHash('sha256').update(`${from}->${to}#${n}`).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

/**
 * Two asks with each peer, the same on both hosts: the device with the lower id asks the
 * other to build and upload the iOS app (at work), and the other asks back to restart the
 * relay and capture traffic (waiting for approval on the lower one).
 */
function seedPeer(spec) {
  const [deviceId, ...rest] = spec.split(':')
  const name = rest.join(':') || deviceId
  const me = db.deviceId
  const low = me < deviceId ? me : deviceId
  const high = me < deviceId ? deviceId : me
  const scripted = [
    { id: askId(low, high, 1), from: low, status: 'running', text: '打包 iOS 并上传 TestFlight' },
    {
      id: askId(high, low, 1),
      from: high,
      status: 'approval',
      text: '重启 relay 并抓包：抓 5 分钟 47320 端口的包，把 pcap 发回来。'
    }
  ]
  for (const ask of scripted) {
    const direction = ask.from === me ? 'out' : 'in'
    const title =
      direction === 'out' ? `请 ${name} 帮忙：${ask.text.split('：')[0]}` : `来自 ${name} 的请求`
    const router = newRouter(title, 'project-owls', minutesAgo(direction === 'out' ? 25 : 5))
    const peerItem = item('peer', ask.text, {
      peer: { deviceId, name, direction, kind: 'ask', askId: ask.id, status: ask.status }
    })
    pushItems(
      router,
      direction === 'out'
        ? [
            item('user', `${ask.text}，这台没有签名证书。`),
            item('assistant', `这台做不了，我请 ${name} 来。`),
            peerItem
          ]
        : [peerItem],
      false
    )
    asks.set(ask.id, {
      id: ask.id,
      direction,
      deviceId,
      routerId: router.id,
      status: ask.status,
      text: ask.text,
      projectId: 'project-owls',
      workers: [],
      createdAt: router.createdAt,
      updatedAt: router.updatedAt,
      itemId: peerItem.id
    })
  }
}

function peerAskSummaries() {
  return [...asks.values()]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map(({ text, itemId, ...ask }) => ({ ...ask, title: text.split('\n')[0].slice(0, 80) }))
}

function setAskStatus(ask, status) {
  ask.status = status
  ask.updatedAt = now()
  const entries = items.get(ask.routerId) ?? []
  const entry = entries.find((e) => e.item.id === ask.itemId)
  if (!entry) return
  entry.item = { ...entry.item, peer: { ...entry.item.peer, status } }
  entry.rev = rev++
  emit({ type: 'thread-items', routerId: ask.routerId, items: [entry] })
}

function pushItems(router, added, notify = true) {
  const list = items.get(router.id)
  const entries = added.map((it) => ({
    item: it,
    position: list.length + added.indexOf(it),
    rev: rev++
  }))
  list.push(...entries)
  router.itemCount = list.length
  const last = [...added].reverse().find((it) => it.kind === 'assistant')
  if (last) router.preview = last.text
  router.updatedAt = now()
  router.rev = rev++
  if (notify) {
    emit({ type: 'thread-items', routerId: router.id, items: entries })
    emit({ type: 'router', router })
  }
}

function emit(event) {
  service.observe(event)
}
function touchWorker(worker) {
  worker.updatedAt = now()
  emit({ type: 'worker', worker })
}
function touchSession(session) {
  session.updatedAt = now()
  emit({ type: 'session', session })
}
const later = (ms, fn) => setTimeout(fn, ms)

// MARK: Scripted Router

function routerReply(router, text) {
  router.status = 'running'
  emit({ type: 'router', router })
  later(1500, () => {
    const { worker, session } = newWorker(router, 'claude-code', text.slice(0, 40), 'running')
    touchWorker(worker)
    touchSession(session)
    pushItems(router, [
      item('assistant', `收到：「${text}」。派一个 Worker 去做。`),
      item('worker', 'dispatch', { workerId: worker.id })
    ])
    router.status = 'idle'
    emit({ type: 'router', router })
    later(2500, () => {
      session.items.push(item('assistant', '先跑一下测试。'))
      commandRequest(session, 'pnpm test')
      touchSession(session)
    })
  })
}

function finishWorker(worker, session) {
  worker.status = 'reported'
  worker.report = {
    status: 'done',
    summary: '做完了，测试全部通过。',
    artifacts: [{ kind: 'file', ref: 'src/main/remote/rpc.ts' }]
  }
  session.status = 'idle'
  session.items.push(item('assistant', '做完了，测试全部通过。'))
  session.diff = SAMPLE_DIFF
  touchSession(session)
  touchWorker(worker)
  const router = routers.get(worker.routerId)
  pushItems(router, [item('assistant', `「${worker.goal}」完成了。`)])
}

function findRequest(requestId) {
  for (const session of sessions.values()) {
    const request = session.requests.find((r) => r.id === requestId)
    if (request) return { session, request }
  }
  return null
}

/** The single-thread inbox, with --single-thread. */
let inbox = null
function seedSingleThread() {
  inbox = newRouter('Inbox', null, minutesAgo(1))
  inbox.inbox = true
  pushItems(inbox, [item('assistant', '有什么要做的，直接发给我。')], false)
  const design = newRouter('design', null, minutesAgo(40))
  design.inbox = true
  design.channel = { name: 'design', instructions: null }
  pushItems(design, [item('assistant', '这个频道要做什么？')], false)
  const inside = newRouter('Dock 间距调整', 'project-owls', minutesAgo(30))
  inside.channelId = design.id
  pushItems(
    inside,
    [item('user', 'Dock 间距再紧一点'), item('assistant', '好的，改成 8pt。')],
    false
  )
  seedGoals(design, inside)
}

/** Channel goals by id, as `GoalService` keeps them; seeded in #design with --single-thread. */
const goals = new Map()
function goalTask(id, title, fields = {}) {
  return {
    id,
    title,
    assignee: 'agent',
    state: 'todo',
    dependsOn: [],
    workerId: null,
    proposal: null,
    ...fields
  }
}
function seedGoals(channel, thread) {
  const base = { channelId: channel.id, threadId: thread.id, question: null, deleteProposed: false }
  const at = minutesAgo(20)
  goals.set('g1', {
    ...base,
    id: 'g1',
    title: '把 Dock 改成更紧凑的布局',
    criteria: [
      { text: 'iPhone 和 iPad 上间距一致', met: true },
      { text: '截图给你确认过', met: false }
    ],
    status: 'active',
    question: '要不要把图标也缩小到 20pt？',
    nextCheckAt: now(),
    tasks: [
      goalTask('t1', '量出现在的间距', { state: 'done' }),
      goalTask('t2', '改成 8pt 并提交 PR', { state: 'running', dependsOn: ['t1'] }),
      goalTask('t3', '在真机上看一眼', { assignee: 'user', dependsOn: ['t2'] }),
      goalTask('t4', '补一张暗色截图', { proposal: 'add' })
    ],
    createdAt: at,
    updatedAt: at,
    doneAt: null
  })
  goals.set('g2', {
    ...base,
    id: 'g2',
    title: '整理设计稿里的颜色',
    criteria: [{ text: '所有颜色都来自 Theme', met: false }],
    status: 'draft',
    nextCheckAt: null,
    tasks: [
      goalTask('t1', '列出设计稿里的颜色'),
      goalTask('t2', '对照 Theme.swift 找出不一致的', { dependsOn: ['t1'] })
    ],
    createdAt: minutesAgo(10),
    updatedAt: minutesAgo(10),
    doneAt: null
  })
}
/** The user's goal actions, much simplified from `GoalService.act`. */
function actOnGoal(action) {
  const goal = goals.get(action.goalId)
  if (!goal) throw new Error('That goal is gone.')
  const task = action.taskId ? goal.tasks.find((t) => t.id === action.taskId) : null
  switch (action.kind) {
    case 'start':
    case 'resume':
    case 'reopen':
      goal.status = 'active'
      goal.doneAt = null
      break
    case 'pause':
      goal.status = 'paused'
      break
    case 'complete':
      goal.status = 'done'
      goal.doneAt = now()
      break
    case 'remove':
      goals.delete(goal.id)
      emit({ type: 'goals', channelId: goal.channelId })
      return null
    case 'task-done':
      if (task) task.state = 'done'
      break
    case 'proposal':
      if (!task) {
        goal.deleteProposed = false
        if (action.accept) {
          goals.delete(goal.id)
          emit({ type: 'goals', channelId: goal.channelId })
          return null
        }
      } else if (task.proposal === 'add') {
        if (action.accept) task.proposal = null
        else goal.tasks = goal.tasks.filter((t) => t.id !== task.id)
      } else if (action.accept) {
        goal.tasks = goal.tasks.filter((t) => t.id !== task.id)
      } else task.proposal = null
      break
  }
  goal.updatedAt = now()
  emit({ type: 'goals', channelId: goal.channelId })
  return goal
}
function removeThread(router) {
  const workerIds = [...workers.values()].filter((w) => w.routerId === router.id).map((w) => w.id)
  routers.delete(router.id)
  items.delete(router.id)
  emit({ type: 'thread-removed', routerId: router.id, workerIds })
}

const api = {
  snapshot: () => ({
    singleThread: args['single-thread'],
    sessions: [...sessions.values()],
    projects,
    connection: {
      status: 'ready',
      executablePath: null,
      version: null,
      account: { kind: 'external' },
      models: [],
      error: null
    },
    claude: {},
    cursor: {},
    routers: [...routers.values()],
    workers: [...workers.values()]
  }),
  threadItems: ({ routerId, after }) =>
    (items.get(routerId) ?? []).filter((entry) => (entry.rev ?? 0) > after),
  createThread: ({ projectId }) => {
    if (inbox && !projectId) return inbox
    const router = newRouter(null, projectId)
    emit({ type: 'router', router })
    return router
  },
  stageAttachment: ({ name, mimeType, data }) => {
    const attachment = { id: randomUUID(), name, mimeType, size: data.byteLength }
    console.log(`staged ${name} (${mimeType}, ${data.byteLength} bytes)`)
    return attachment
  },
  sendRouter: ({ routerId, text, workerId, attachments }) => {
    if (attachments?.length)
      console.log(`message carries ${attachments.map((a) => a.name).join(', ')}`)
    const router = routers.get(routerId)
    if (!router) throw new Error('No such thread.')
    if (!router.title) router.title = text.slice(0, 30)
    if (workerId) {
      const worker = workers.get(workerId)
      const session = sessions.get(worker.sessionId)
      pushItems(router, [item('user', text, { workerId })])
      if (worker.status === 'running') {
        worker.pending = [
          ...(worker.pending ?? []),
          { id: `pm_${randomUUID().slice(0, 6)}`, text, createdAt: now() }
        ]
        touchWorker(worker)
      } else {
        session.items.push(item('user', text, { author: 'user' }))
        worker.status = 'running'
        touchSession(session)
        touchWorker(worker)
        later(3000, () => finishWorker(worker, session))
      }
      return
    }
    pushItems(router, [item('user', text, attachments?.length ? { attachments } : {})])
    routerReply(router, text)
  },
  interruptRouter: (routerId) => {
    const router = routers.get(routerId)
    router.status = 'interrupted'
    pushItems(router, [item('notice', '你打断了 Router。')])
  },
  renameThread: ({ routerId, title }) => {
    const router = routers.get(routerId)
    router.title = title
    emit({ type: 'router', router })
  },
  archiveThread: ({ routerId, archived }) => {
    const router = routers.get(routerId)
    router.archivedAt = archived ? now() : null
    emit({ type: 'router', router })
  },
  resolveBatch: ({ routerId, batchId }) => {
    const router = routers.get(routerId)
    router.unknownBatches = router.unknownBatches.filter((b) => b.id !== batchId)
    emit({ type: 'router', router })
  },
  stopWorker: ({ workerId }) => {
    const worker = workers.get(workerId)
    worker.status = 'stopped'
    touchWorker(worker)
  },
  steerPendingMessage: ({ workerId, messageId }) => {
    const worker = workers.get(workerId)
    const message = worker.pending.find((m) => m.id === messageId)
    worker.pending = worker.pending.filter((m) => m.id !== messageId)
    const session = sessions.get(worker.sessionId)
    if (message) session.items.push(item('user', message.text, { author: 'user' }))
    touchSession(session)
    touchWorker(worker)
  },
  dropPendingMessage: ({ workerId, messageId }) => {
    const worker = workers.get(workerId)
    worker.pending = worker.pending.filter((m) => m.id !== messageId)
    touchWorker(worker)
  },
  respond: ({ requestId, decision, answers }) => {
    const found = findRequest(requestId)
    if (!found) throw new Error('That request is gone.')
    found.request.status = 'resolved'
    const worker = [...workers.values()].find((w) => w.sessionId === found.session.id)
    found.session.items.push(
      item(
        'notice',
        decision === 'accept'
          ? `已批准${answers ? `：${Object.values(answers).flat().join('、')}` : ''}`
          : decision === 'decline'
            ? '已拒绝'
            : '已取消这一轮'
      )
    )
    found.session.status = 'running'
    touchSession(found.session)
    if (worker && decision === 'accept') later(2500, () => finishWorker(worker, found.session))
  },
  peerAsks: () => peerAskSummaries(),
  // Channels, as RouterService on the desktop. The phone reaches them only through a host
  // whose remote protocol carries createChannel, updateChannel, and deleteChannel.
  createChannel: ({ name, greeting }) => {
    const channel = newRouter(name, null)
    channel.inbox = true
    channel.channel = { name, instructions: null }
    pushItems(channel, [item('assistant', greeting)])
    return channel
  },
  updateChannel: ({ routerId, name, instructions }) => {
    const channel = routers.get(routerId)
    if (!channel?.channel) throw new Error('This is not a channel.')
    if (name !== undefined) {
      channel.channel = { ...channel.channel, name }
      channel.title = name
    }
    if (instructions !== undefined)
      channel.channel = { ...channel.channel, instructions: instructions || null }
    channel.rev = rev++
    emit({ type: 'router', router: channel })
    return channel
  },
  deleteChannel: (routerId) => {
    const channel = routers.get(routerId)
    if (!channel?.channel) throw new Error('This is not a channel.')
    const members = [...routers.values()].filter((router) => router.channelId === routerId)
    const ids = new Set([routerId, ...members.map((router) => router.id)])
    const busy = [...workers.values()].some(
      (worker) => ids.has(worker.routerId) && ['queued', 'running'].includes(worker.status)
    )
    if (busy) throw new Error('A thread in this channel is still working.')
    for (const router of members) removeThread(router)
    removeThread(channel)
  },
  goals: ({ channelId }) => [...goals.values()].filter((goal) => goal.channelId === channelId),
  goalAct: (action) => actOnGoal(action),
  resolvePeerAsk: ({ askId, allow }) => {
    const ask = asks.get(askId)
    if (!ask || ask.direction !== 'in' || ask.status !== 'approval')
      throw new Error('That request is no longer waiting.')
    setAskStatus(ask, allow ? 'running' : 'declined')
    if (allow) later(4000, () => setAskStatus(ask, 'done'))
    return null
  },
  previewFile: ({ ref }) => ({
    status: 'ok',
    preview: {
      path: `/Users/dev/Owls/apps/owlto-client/${ref}`,
      name: ref.split('/').pop(),
      label: `Owls/${ref}`,
      size: 512,
      line: null,
      body: {
        kind: 'text',
        text: 'export class RpcConnection {\n  private nextId = 1\n  request(method: string, params: unknown) {\n    return this.send({ t: "req", id: this.nextId++, method, params })\n  }\n}\n',
        truncated: false
      }
    }
  })
}

// Log each call the phone makes, so a run can be checked from the host side too.
for (const [method, run] of Object.entries(api)) {
  api[method] = (input) => {
    if (method !== 'snapshot' && method !== 'threadItems')
      console.log(`← ${method} ${JSON.stringify(input)}`)
    return run(input)
  }
}

// MARK: Host

const port = Number(args.port)
let access = true
const service = new RemoteService({
  port,
  store: new RemoteStore(db.db),
  cipher,
  deviceId: db.deviceId,
  appVersion: 'dev-host',
  api,
  accessEnabled: () => access,
  saveAccess: (enabled) => {
    access = enabled
  },
  // Without --relay the dev host stays direct only.
  relayEnabled: () => Boolean(args.relay),
  saveRelay: () => {},
  relayUrl: args.relay,
  keepAwakeEnabled: () => false,
  saveKeepAwake: () => {},
  listen: tcpListen,
  dial: connectFrames,
  dialRelay,
  lookupRendezvous,
  dropItem: dropRelayItem,
  readAttachment: () => Promise.reject(new Error('The dev host drives no other device.')),
  // A local relay runs without accounts, so the dev host never signs in.
  credentials: { credential: () => null, saveCredential: () => {}, removeCredential: () => {} },
  relaySignInRequired: false,
  toFailure,
  changed: (overview) => report(overview),
  remoteEvent: () => {},
  deviceName: () => args.name,
  addresses: () => ['127.0.0.1']
})

let lastLine = ''
function report(overview) {
  const clients =
    overview.clients.map((c) => `${c.name}${c.connected ? ' (connected)' : ''}`).join(', ') ||
    'none'
  const relay = overview.pairing?.relayCode ? ` · relay code ${overview.pairing.relayCode}` : ''
  const line = `paired phones: ${clients}${overview.pairing ? ` · pairing code ${overview.pairing.code.replace(/(....)/, '$1-')}${relay}` : ''}`
  if (line !== lastLine) console.log(line)
  lastLine = line
}

seed()
if (args['single-thread']) seedSingleThread()
console.log(`${args.name} · device id ${db.deviceId}`)
const started = await service.setAccess(true)
if (!started.listening) {
  console.error(started.listenError ?? `Could not listen on port ${port}.`)
  process.exit(1)
}

function pairingLoop() {
  const overview = service.startPairing()
  report(overview)
  console.log(
    `\nPair the phone with 127.0.0.1:${port} and code ${overview.pairing.code.replace(/(....)/, '$1-')}\n`
  )
  if (overview.pairing.invite)
    console.log(`Or scan / paste this invite:\n${overview.pairing.invite}\n`)
  setTimeout(pairingLoop, 4.5 * 60_000).unref()
}
pairingLoop()
process.on('SIGINT', () => {
  service.close()
  process.exit(0)
})
