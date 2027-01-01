import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { ClaudeService, claudeNormalize } = require('../../out/main/app/runtime.js')
const fixture = fileURLToPath(new URL('../fixtures/claude/mock-claude.cjs', import.meta.url))
chmodSync(fixture, 0o755)

function memoryStore(project, { chrome = true } = {}) {
  const sessions = new Map()
  const commands = new Map()
  return {
    settings: () => ({
      executablePath: null,
      theme: 'system',
      language: 'en',
      claudeExecutablePath: fixture,
      agents: {
        'claude-code': { model: null, effort: null, permission: 'workspace-write', chrome }
      }
    }),
    sessionHeads: (provider) =>
      [...sessions.values()]
        .filter((s) => s.provider === provider)
        .map(({ items: _items, diff: _diff, ...head }) => structuredClone(head)),
    session: (id) => structuredClone(sessions.get(id) ?? null),
    saveSession: (session) => sessions.set(session.id, structuredClone(session)),
    removeSession: (id) => sessions.delete(id),
    projects: () => [{ id: 'p', name: 'project', path: project }],
    acceptCommand: (id, sessionId, text) => {
      const key = `${sessionId}\0${text}`
      if (commands.has(id)) {
        if (commands.get(id) !== key) throw new Error('Command ID reused')
        return false
      }
      commands.set(id, key)
      return true
    }
  }
}

const init = { type: 'system', subtype: 'init', session_id: 'claude-session-1' }
const success = {
  type: 'result',
  subtype: 'success',
  is_error: false,
  result: 'done',
  usage: { input_tokens: 10, output_tokens: 5 }
}
const assistant = (id, content) => ({
  type: 'assistant',
  parent_tool_use_id: null,
  message: { id, content }
})
const stream = (event) => ({ type: 'stream_event', parent_tool_use_id: null, event })
const toolResult = (id, content, isError) => ({
  type: 'user',
  parent_tool_use_id: null,
  message: {
    role: 'user',
    content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }]
  }
})

/** A scripted stand-in for the Agent SDK's query(). */
function fakeSdk() {
  const calls = []
  const answers = []
  const received = []
  const scripts = {
    async *hello() {
      const id = `m1-${calls.length}`
      yield init
      yield stream({ type: 'message_start', message: { id } })
      yield stream({ type: 'content_block_start', index: 0, content_block: { type: 'text' } })
      yield stream({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'hello ' }
      })
      yield stream({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'world' }
      })
      yield assistant(id, [{ type: 'text', text: 'hello world' }])
      yield success
    },
    async *approval(options, signal) {
      yield init
      const input = { command: 'rm -rf build', description: 'Remove build output' }
      yield assistant('m2', [{ type: 'tool_use', id: 't1', name: 'Bash', input }])
      const decision = await options.canUseTool('Bash', input, { signal })
      yield toolResult(
        't1',
        decision.behavior === 'allow' ? 'removed' : decision.message,
        decision.behavior !== 'allow'
      )
      yield success
    },
    async *question(options, signal) {
      yield init
      const input = {
        questions: [
          {
            question: 'Which database?',
            header: 'Database',
            multiSelect: false,
            options: [
              { label: 'SQLite', description: 'Local file' },
              { label: 'Postgres', description: 'Server' }
            ]
          }
        ]
      }
      const decision = await options.canUseTool('AskUserQuestion', input, { signal })
      answers.push(decision)
      yield success
    },
    async *linger() {
      yield init
      yield assistant('m4', [{ type: 'text', text: 'first' }])
      yield success
      // The CLI may emit trailing events and exit after the result.
      await new Promise((resolve) => setTimeout(resolve, 100))
      yield { type: 'rate_limit_event' }
    },
    async *attached() {
      yield init
      yield success
    },
    // On resume the CLI first reports a background task the previous process left
    // behind, with an empty result of its own, then answers the message (CLI 2.1.316).
    async *resumed(_options, _signal, _control, prompt) {
      yield init
      yield {
        type: 'system',
        subtype: 'task_notification',
        task_id: 'b1',
        status: 'stopped',
        summary: "Background shell command didn't finish before the previous session ended"
      }
      yield { ...success, result: '', num_turns: 0, origin: { kind: 'task-notification' } }
      yield assistant('m6', [{ type: 'text', text: 'pong' }])
      yield {
        ...success,
        result: 'pong',
        user_message_uuid: prompt.uuid,
        user_message_uuids: [prompt.uuid]
      }
    },
    async *steered(_options, _signal, control) {
      yield init
      const next = await control.next()
      yield assistant('m5', [{ type: 'text', text: `heard: ${next.value.message.content}` }])
      yield success
    },
    async *long(_options, _signal, control) {
      yield init
      yield assistant('m3', [{ type: 'text', text: 'working' }])
      await control.interrupted
      yield {
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        errors: ['aborted'],
        usage: {}
      }
    }
  }
  return {
    calls,
    answers,
    received,
    query({ prompt, options }) {
      calls.push(options)
      let interrupt
      const iterator = prompt[Symbol.asyncIterator]()
      const control = {
        interrupted: new Promise((resolve) => (interrupt = resolve)),
        next: () => iterator.next()
      }
      const signal = new AbortController().signal
      const generator = (async function* () {
        const first = await iterator.next()
        if (first.done) return
        received.push(first.value.message)
        const { content } = first.value.message
        yield* scripts[typeof content === 'string' ? content : 'attached'](
          options,
          signal,
          control,
          first.value
        )
      })()
      return Object.assign(generator, {
        initializationResult: async () => ({
          models: [
            { value: 'default', displayName: 'Default', description: '', supportsAutoMode: true },
            {
              value: 'opus',
              displayName: 'Opus',
              description: 'Most capable',
              supportedEffortLevels: ['low', 'high', 'max']
            }
          ],
          account: { email: 'fixture@example.com', subscriptionType: 'max' }
        }),
        interrupt: async () => interrupt(),
        close: () => {}
      })
    }
  }
}

async function until(predicate) {
  const deadline = Date.now() + 3000
  while (!predicate()) {
    assert.ok(Date.now() < deadline, 'Timed out waiting for task state')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

test('Claude normalization maps native tools, permissions, accounts, and answers', () => {
  const {
    toolItem,
    permissionOptions,
    supportsAutoMode,
    folderAccess,
    parseClaudeAccount,
    permissionRequest,
    questionAnswers
  } = claudeNormalize
  assert.equal(toolItem('a', 'Bash', { command: 'ls' }, 't').kind, 'command')
  const edit = toolItem('b', 'Edit', { file_path: 'a.ts', old_string: 'x', new_string: 'y' }, 't')
  assert.equal(edit.kind, 'files')
  assert.match(edit.detail, /^--- a\.ts\n\+\+\+ a\.ts\n-x\n\+y$/)
  assert.equal(
    toolItem('c', 'TodoWrite', { todos: [{ content: 'Ship', status: 'completed' }] }, 't').text,
    '✓ Ship'
  )
  assert.equal(toolItem('d', 'mcp__github__create_issue', {}, 't').text, 'github / create_issue')
  assert.deepEqual(permissionOptions('read-only', true), {
    permissionMode: 'default',
    disallowedTools: ['Edit', 'NotebookEdit', 'Write']
  })
  // Workspace access lets the auto mode classifier approve low-risk actions when the model has it.
  assert.deepEqual(permissionOptions('workspace-write', true), { permissionMode: 'auto' })
  assert.deepEqual(permissionOptions('workspace-write', false), { permissionMode: 'acceptEdits' })
  assert.deepEqual(permissionOptions('full-access', true), {
    permissionMode: 'bypassPermissions',
    allowDangerouslySkipPermissions: true
  })
  const models = [
    { id: 'default', isDefault: true, autoMode: true },
    { id: 'haiku', isDefault: false, autoMode: false }
  ]
  assert.equal(supportsAutoMode(models, null), true)
  assert.equal(supportsAutoMode(models, 'haiku'), false)
  assert.equal(supportsAutoMode(models, 'missing'), false)
  const projects = ['/code/b', '/code/a', '/ws/c']
  // A project task in its worktree reads its project and the workspace, and edits only its worktree.
  assert.deepEqual(
    folderAccess({ cwd: '/trees/a/w1', projectPath: '/code/a', workspace: '/ws', projects }),
    { additionalDirectories: ['/code/a', '/ws'], editDenied: ['Edit(//code/a/**)'] }
  )
  // A workspace task reads every project and may edit those registered inside the workspace.
  assert.deepEqual(folderAccess({ cwd: '/ws', projectPath: null, workspace: '/ws', projects }), {
    additionalDirectories: ['/code/a', '/code/b', '/ws/c'],
    editDenied: ['Edit(//code/a/**)', 'Edit(//code/b/**)']
  })
  // A session in its project's own folder may edit it.
  assert.deepEqual(
    folderAccess({ cwd: '/code/a', projectPath: '/code/a', workspace: '/ws', projects }),
    { additionalDirectories: ['/ws'], editDenied: [] }
  )
  // The notes folder is readable everywhere and never edited with file tools.
  assert.deepEqual(
    folderAccess({
      cwd: '/code/a',
      projectPath: '/code/a',
      workspace: '/ws',
      projects,
      readOnly: ['/notes']
    }),
    { additionalDirectories: ['/notes', '/ws'], editDenied: ['Edit(//notes/**)'] }
  )
  assert.deepEqual(parseClaudeAccount({ apiProvider: 'bedrock' }), { kind: 'external' })
  assert.deepEqual(parseClaudeAccount({ apiKeySource: 'ANTHROPIC_API_KEY' }), { kind: 'api-key' })
  assert.deepEqual(parseClaudeAccount({}), { kind: 'unknown' })
  const input = { questions: [{ question: 'Pick one?', header: 'H', options: [] }] }
  const request = permissionRequest('AskUserQuestion', input, {}, 't')
  assert.equal(request.kind, 'question')
  assert.equal(request.questions[0].options, null)
  assert.deepEqual(questionAnswers(input, request, { q0: [' A ', 'B'] }), { 'Pick one?': 'A, B' })
})

test('Claude service runs local turns through the SDK contract', async () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-claude-test-')))
  const sdk = fakeSdk()
  const service = new ClaudeService(memoryStore(project), () => {}, sdk)
  service.setWorkspaceFolder(() => '/fixture/workspace')
  try {
    const connection = await service.connect()
    assert.equal(connection.status, 'ready')
    assert.equal(connection.version, '2.1.316 (Claude Code)')
    assert.deepEqual(connection.account, {
      kind: 'claude',
      email: 'fixture@example.com',
      plan: 'max'
    })
    assert.deepEqual(connection.models.find((m) => m.id === 'opus').efforts, ['low', 'high', 'max'])
    assert.equal(sdk.calls[0].pathToClaudeCodeExecutable, fixture)
    assert.equal(sdk.calls[0].persistSession, false)

    const session = service.createSession({
      provider: 'claude-code',
      cwd: project,
      model: null,
      effort: null,
      permission: 'full-access'
    })
    const state = () => service.session(session.id)
    const commandId = crypto.randomUUID()
    await service.send({ sessionId: session.id, commandId, text: 'hello' })
    await until(() => state().status === 'idle')
    assert.deepEqual(
      state()
        .items.filter((i) => i.kind === 'assistant')
        .map((i) => i.text),
      ['hello world']
    )
    assert.equal(state().threadId, 'claude-session-1')
    assert.equal(state().tokens, 15)
    const first = sdk.calls[1]
    assert.equal(first.permissionMode, 'bypassPermissions')
    assert.equal(first.allowDangerouslySkipPermissions, true)
    assert.deepEqual(first.additionalDirectories, ['/fixture/workspace'])
    assert.equal(first.disallowedTools, undefined)
    assert.deepEqual(first.settingSources, ['user', 'project', 'local'])
    assert.deepEqual(first.systemPrompt, { type: 'preset', preset: 'claude_code' })
    assert.deepEqual(first.extraArgs, { chrome: null }, 'Claude in Chrome turned on adds --chrome')
    assert.equal(first.resume, undefined)

    await service.send({ sessionId: session.id, commandId, text: 'hello' })
    assert.equal(state().items.filter((i) => i.kind === 'user').length, 1)

    await service.send({ sessionId: session.id, commandId: crypto.randomUUID(), text: 'approval' })
    assert.equal(sdk.calls[2].resume, 'claude-session-1')
    await until(() => state().status === 'waiting')
    const request = state().requests.find((r) => r.status === 'pending')
    assert.equal(request.kind, 'command')
    assert.equal(request.title, 'rm -rf build')
    service.respond({ sessionId: session.id, requestId: request.id, decision: 'decline' })
    await until(() => state().status === 'idle')
    assert.equal(state().items.find((i) => i.id === 't1').status, 'failed')
    assert.throws(
      () => service.respond({ sessionId: session.id, requestId: request.id, decision: 'accept' }),
      (error) => error.code === 'request_unavailable'
    )

    await service.send({ sessionId: session.id, commandId: crypto.randomUUID(), text: 'question' })
    await until(() => state().status === 'waiting')
    const question = state().requests.find((r) => r.status === 'pending')
    assert.throws(
      () =>
        service.respond({
          sessionId: session.id,
          requestId: question.id,
          decision: 'accept',
          answers: {}
        }),
      (error) => error.code === 'answer_required'
    )
    service.respond({
      sessionId: session.id,
      requestId: question.id,
      decision: 'accept',
      answers: { q0: ['SQLite'] }
    })
    await until(() => state().status === 'idle')
    assert.deepEqual(sdk.answers[0].updatedInput.answers, { 'Which database?': 'SQLite' })

    await service.send({ sessionId: session.id, commandId: crypto.randomUUID(), text: 'long' })
    await until(() => state().items.some((i) => i.text === 'working'))
    await service.interrupt(session.id)
    await until(() => state().status === 'interrupted')
    assert.equal(state().error, null)

    // A follow-up sent right after a result must not be failed by the previous turn's cleanup.
    await service.send({ sessionId: session.id, commandId: crypto.randomUUID(), text: 'linger' })
    await until(() => state().status === 'idle')
    await service.send({ sessionId: session.id, commandId: crypto.randomUUID(), text: 'hello' })
    await new Promise((resolve) => setTimeout(resolve, 200))
    await until(() => state().status === 'idle')
    assert.equal(state().error, null)
    assert.equal(state().items.filter((i) => i.text === 'hello world').length, 2)
  } finally {
    service.close()
    rmSync(project, { recursive: true, force: true })
  }
})

test('Claude service reports a missing executable without falling back', async () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-claude-test-')))
  const store = memoryStore(project)
  store.settings = () => ({
    ...memoryStore(project).settings(),
    claudeExecutablePath: join(project, 'missing')
  })
  const sdk = fakeSdk()
  const service = new ClaudeService(store, () => {}, sdk)
  try {
    const connection = await service.connect()
    assert.equal(connection.status, 'error')
    assert.equal(connection.error.code, 'claude_not_installed')
    assert.equal(sdk.calls.length, 0)
  } finally {
    service.close()
    rmSync(project, { recursive: true, force: true })
  }
})

test('Claude service turns Claude in Chrome off when the setting is off', async () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-claude-test-')))
  const sdk = fakeSdk()
  const service = new ClaudeService(memoryStore(project, { chrome: false }), () => {}, sdk)
  try {
    await service.connect()
    const session = service.createSession({
      provider: 'claude-code',
      cwd: project,
      model: null,
      effort: null,
      permission: 'full-access'
    })
    await service.send({ sessionId: session.id, commandId: crypto.randomUUID(), text: 'hello' })
    await until(() => service.session(session.id).status === 'idle')
    assert.deepEqual(sdk.calls[1].extraArgs, { 'no-chrome': null })
  } finally {
    service.close()
    rmSync(project, { recursive: true, force: true })
  }
})

test('Claude service starts sessions only in a project, its worktree, or the workspace', () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-claude-test-')))
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-claude-workspace-')))
  const service = new ClaudeService(memoryStore(project), () => {}, fakeSdk())
  const create = (cwd, place) =>
    service.createSession(
      { provider: 'claude-code', cwd, model: null, effort: null, permission: 'read-only' },
      place
    )
  try {
    assert.equal(create(project).cwd, project)
    assert.equal(
      create(join(project, 'not-yet'), { kind: 'worktree', projectPath: project }).cwd,
      join(project, 'not-yet'),
      'a worktree may not exist yet'
    )
    assert.equal(create(workspace, { kind: 'workspace' }).cwd, workspace)
    assert.throws(() => create(workspace), { code: 'project_required' })
    assert.throws(() => create(workspace, { kind: 'worktree', projectPath: workspace }), {
      code: 'project_required'
    })
  } finally {
    service.close()
    rmSync(project, { recursive: true, force: true })
    rmSync(workspace, { recursive: true, force: true })
  }
})

test('Claude service steers a message into the running turn', async () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-claude-steer-')))
  const service = new ClaudeService(memoryStore(project), () => {}, fakeSdk())
  try {
    await service.connect()
    const session = service.createSession({
      provider: 'claude-code',
      cwd: project,
      model: null,
      effort: null,
      permission: 'workspace-write'
    })
    const state = () => service.session(session.id)
    await service.send({ sessionId: session.id, commandId: crypto.randomUUID(), text: 'steered' })
    assert.equal(await service.steer(session.id, { text: 'also this' }), 'steered')
    await until(() => state().status === 'idle')
    assert.deepEqual(
      state().items.map((i) => [i.kind, i.text]),
      [
        ['user', 'steered'],
        ['user', 'also this'],
        ['assistant', 'heard: also this']
      ]
    )
    assert.equal(await service.steer(session.id, { text: 'too late' }), 'not_running')
  } finally {
    service.close()
    rmSync(project, { recursive: true, force: true })
  }
})

test('Claude service ends a turn at its own result, not one the CLI emits for a task notice', async () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-claude-resumed-')))
  const service = new ClaudeService(memoryStore(project), () => {}, fakeSdk())
  const settled = []
  service.setTurnProfiles({
    prepare: async () => {},
    profile: () => null,
    settled: (_sessionId, outcome) => settled.push(outcome)
  })
  try {
    await service.connect()
    const session = service.createSession({
      provider: 'claude-code',
      cwd: project,
      model: null,
      effort: null,
      permission: 'workspace-write'
    })
    const state = () => service.session(session.id)
    await service.send({ sessionId: session.id, commandId: crypto.randomUUID(), text: 'resumed' })
    await until(() => settled.length > 0)
    assert.deepEqual(settled, [
      { status: 'completed', structured: null, text: 'pong', lastItemId: 'm6:final:0' }
    ])
    assert.equal(state().status, 'idle')
    assert.deepEqual(
      state()
        .items.filter((i) => i.kind === 'assistant')
        .map((i) => i.text),
      ['pong']
    )
  } finally {
    service.close()
    rmSync(project, { recursive: true, force: true })
  }
})

test('Claude service disconnects until connected again', async () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-claude-disconnect-')))
  const events = []
  const service = new ClaudeService(memoryStore(project), (event) => events.push(event), fakeSdk())
  try {
    assert.equal((await service.connect()).status, 'ready')
    const connection = service.disconnect()
    assert.equal(connection.status, 'disconnected')
    assert.deepEqual(connection.account, { kind: 'unknown' })
    assert.deepEqual(connection.models, [])
    assert.equal(connection.error, null)
    assert.equal(events.at(-1).connection.status, 'disconnected')
    assert.equal((await service.connect()).status, 'ready')
  } finally {
    service.close()
    rmSync(project, { recursive: true, force: true })
  }
})

test('Claude service lets a worker task stop, not be removed, while its worktree is prepared', async () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-claude-prepare-')))
  const sdk = fakeSdk()
  const service = new ClaudeService(memoryStore(project), () => {}, sdk)
  const settled = []
  let release
  let prepareError = null
  service.setTurnProfiles({
    prepare: () =>
      new Promise((resolve, reject) => {
        release = () => (prepareError ? reject(prepareError) : resolve())
      }),
    profile: () => null,
    settled: (sessionId, outcome) => settled.push([sessionId, outcome.status])
  })
  try {
    await service.connect()
    const session = service.createSession({
      provider: 'claude-code',
      cwd: project,
      model: null,
      effort: null,
      permission: 'workspace-write'
    })
    const state = () => service.session(session.id)
    const queries = sdk.calls.length
    const stopped = service.send({
      sessionId: session.id,
      commandId: crypto.randomUUID(),
      text: 'hello'
    })
    assert.equal(state().status, 'starting')
    assert.throws(
      () => service.archive(session.id),
      (error) => error.code === 'busy'
    )
    await service.interrupt(session.id)
    release()
    await stopped
    assert.equal(state().status, 'interrupted')
    assert.deepEqual(state().items, [])
    assert.equal(sdk.calls.length, queries)
    assert.deepEqual(settled, [[session.id, 'interrupted']])

    prepareError = Object.assign(new Error('no worktree'), { code: 'worktree_failed' })
    const failed = service.send({
      sessionId: session.id,
      commandId: crypto.randomUUID(),
      text: 'hello'
    })
    release()
    await assert.rejects(failed, (error) => error.code === 'worktree_failed')
    assert.equal(state().status, 'interrupted')
    assert.equal(sdk.calls.length, queries)

    prepareError = null
    const started = service.send({
      sessionId: session.id,
      commandId: crypto.randomUUID(),
      text: 'hello'
    })
    release()
    await started
    await until(() => state().status === 'idle')
    assert.equal(state().items.at(-1).text, 'hello world')
    service.archive(session.id)
  } finally {
    service.close()
    rmSync(project, { recursive: true, force: true })
  }
})

test('Claude service sends images inline and other files as paths', async () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-claude-files-')))
  const sdk = fakeSdk()
  const service = new ClaudeService(memoryStore(project), () => {}, sdk)
  try {
    await service.connect()
    const session = service.createSession({
      provider: 'claude-code',
      cwd: project,
      model: null,
      effort: null,
      permission: 'workspace-write'
    })
    const image = Buffer.from([0x89, 0x50, 0x4e, 0x47])
    const shot = join(project, 'shot.png')
    const notes = join(project, 'notes.txt')
    writeFileSync(shot, image)
    writeFileSync(notes, 'hello')
    const attachments = [
      { id: crypto.randomUUID(), name: 'shot.png', mimeType: 'image/png', size: 4, path: shot },
      { id: crypto.randomUUID(), name: 'notes.txt', mimeType: 'text/plain', size: 5, path: notes }
    ]
    const state = () => service.session(session.id)
    await service.send({
      sessionId: session.id,
      commandId: crypto.randomUUID(),
      text: 'Look at these',
      author: 'user',
      attachments
    })
    await until(() => state().status === 'idle')
    const [message] = sdk.received
    assert.deepEqual(message.content[0], {
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: image.toString('base64') }
    })
    assert.equal(
      message.content[1].text,
      `Look at these\n\nAttached files (open them from these paths):\n- ${notes}`
    )
    const item = state().items[0]
    assert.equal(item.author, 'user')
    assert.equal(item.text, 'Look at these')
    assert.deepEqual(
      item.attachments,
      attachments.map(({ path: _path, ...rest }) => rest)
    )
  } finally {
    service.close()
    rmSync(project, { recursive: true, force: true })
  }
})
