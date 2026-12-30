import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import {
  executableFixture,
  loadRuntime,
  memoryAgentStore,
  readJsonl,
  tempDir,
  until
} from '../fixtures/helpers.mjs'

const { AcpAgentService, acpNormalize, cursorAgent, cursorNormalize, parseReport } = loadRuntime()
const fixture = executableFixture('cursor/mock-cursor-agent.cjs')

const frames = (project) => readJsonl(join(project, '.mock-acp-log.jsonl'))

function setup(t, { executable = fixture, profile = null } = {}) {
  const project = tempDir(t, 'owlto-cursor-')
  const settled = []
  const service = new AcpAgentService(
    memoryAgentStore(project, { cursorExecutablePath: executable }),
    () => {},
    cursorAgent
  )
  service.setTurnProfiles({
    profile: () => profile,
    prepare: async () => {},
    settled: (sessionId, outcome) => settled.push({ sessionId, ...outcome })
  })
  t.after(() => service.close())
  return { project, service, profiles: { settled } }
}

const session = (service, id) => service.sessionList().find((s) => s.id === id)

test('Cursor normalization reads accounts, models, tools, and approvals', () => {
  const n = { ...acpNormalize, ...cursorNormalize }
  assert.deepEqual(n.parseCursorStatus('{"isAuthenticated":false,"message":"Not logged in"}'), {
    kind: 'signed-out'
  })
  assert.deepEqual(n.parseCursorStatus('{"isAuthenticated":true,"user":{"email":"a@b.co"}}'), {
    kind: 'signed-in',
    email: 'a@b.co'
  })
  assert.deepEqual(n.parseCursorStatus('Logged in as owl@example.com'), {
    kind: 'signed-in',
    email: 'owl@example.com'
  })
  assert.deepEqual(n.parseCursorStatus('Not logged in'), { kind: 'signed-out' })
  const models = n.parseCursorModels(
    'Available models\n\nauto - Auto (default)\ngpt-5 - GPT-5 (current)\n'
  )
  assert.deepEqual(
    models.map((m) => [m.id, m.name, m.isDefault]),
    [
      ['auto', 'Auto', true],
      ['gpt-5', 'GPT-5', false]
    ]
  )
  assert.deepEqual(n.parseCursorModels('Error: Authentication required.'), [])
  // Shortened output of a signed-in Grok Build 2.0.25: bulleted ids without names.
  const grokBuild = n.parseCursorModels(
    [
      'You are logged in with cursor.com.',
      '',
      'Default model: grok-4.7',
      '',
      'Available models:',
      '  - auto-smart',
      '  * grok-4.7 (default)',
      '  - grok-4.6',
      '  - glm-5p3-flash',
      ''
    ].join('\n')
  )
  assert.deepEqual(
    grokBuild.map((m) => [m.id, m.name, m.isDefault]),
    [
      ['auto-smart', 'auto-smart', false],
      ['grok-4.7', 'grok-4.7', true],
      ['grok-4.6', 'grok-4.6', false],
      ['glm-5p3-flash', 'glm-5p3-flash', false]
    ]
  )

  const cwd = '/work/project'
  const command = n.mergeToolCall(undefined, {
    toolCallId: 'c',
    title: 'Run tests',
    kind: 'execute',
    status: 'in_progress',
    rawInput: { command: ['pnpm', 'test'] }
  })
  const done = n.mergeToolCall(command, {
    toolCallId: 'c',
    status: 'completed',
    content: [{ type: 'content', content: { type: 'text', text: 'ok' } }]
  })
  assert.deepEqual(n.toolCallItem(done, 'turn'), {
    id: 'c',
    turnId: 'turn',
    status: 'completed',
    kind: 'command',
    text: 'pnpm test',
    detail: 'ok'
  })
  const edit = n.mergeToolCall(undefined, {
    toolCallId: 'e',
    kind: 'edit',
    content: [{ type: 'diff', path: 'src/a.ts', oldText: 'a', newText: 'b' }]
  })
  assert.equal(n.toolCallItem(edit, 't').kind, 'files')
  assert.match(n.toolCallItem(edit, 't').detail, /-a\n\+b/)
  assert.equal(n.approvalPolicy('workspace-write', edit, cwd), 'allow')
  assert.equal(n.approvalPolicy('read-only', edit, cwd), 'reject')
  const outside = n.mergeToolCall(undefined, {
    toolCallId: 'o',
    kind: 'edit',
    locations: [{ path: '/etc/hosts' }]
  })
  assert.equal(n.approvalPolicy('workspace-write', outside, cwd), 'ask')
  assert.equal(n.approvalPolicy('workspace-write', command, cwd), 'ask')
  assert.equal(n.approvalPolicy('full-access', outside, cwd), 'allow')
  // Reads in the notes folder are accepted; edits there still ask.
  const note = n.mergeToolCall(undefined, {
    toolCallId: 'n',
    kind: 'read',
    locations: [{ path: '/notes/Plan.md' }]
  })
  assert.equal(n.approvalPolicy('read-only', note, cwd), 'ask')
  assert.equal(n.approvalPolicy('read-only', note, cwd, ['/notes']), 'allow')
  const noteEdit = n.mergeToolCall(undefined, {
    toolCallId: 'ne',
    kind: 'edit',
    locations: [{ path: '/notes/Plan.md' }]
  })
  assert.equal(n.approvalPolicy('workspace-write', noteEdit, cwd, ['/notes']), 'ask')
  assert.equal(n.mergeToolCall(undefined, { title: 'no id' }), null)

  const options = [
    { optionId: 'always', name: '', kind: 'allow_always' },
    { optionId: 'once', name: '', kind: 'allow_once' },
    { optionId: 'no', name: '', kind: 'reject_once' }
  ]
  assert.equal(n.chooseOption(options, 'allow'), 'once')
  assert.equal(n.chooseOption(options, 'reject'), 'no')
  assert.equal(n.chooseOption([], 'allow'), null)

  const question = n.askQuestionSchema.parse({
    questions: [{ id: 'q', prompt: 'Pick', options: [{ id: 'x', label: 'X' }] }]
  })
  assert.deepEqual(n.questionResponse(question, { q: ['X'] }), {
    outcome: { outcome: 'answered', answers: [{ questionId: 'q', selectedOptionIds: ['x'] }] }
  })
  assert.deepEqual(n.questionResponse(question, { q: ['something else'] }), {
    outcome: { outcome: 'skipped', reason: 'The user answered: something else' }
  })
  assert.match(
    n.workerPrompt({ instructions: 'Be a worker.', reportSchema: { type: 'object' } }),
    /Be a worker\.[\s\S]*\{"type":"object"\}/
  )
})

test('Cursor service connects and runs a turn over ACP with approvals and streaming', async (t) => {
  const { project, service, profiles } = setup(t, {
    profile: {
      instructions: 'You are an Owlto worker.',
      reportSchema: { type: 'object' },
      toolkit: async () => ({ mcp: [], plugin: null, skillsRoot: null })
    }
  })
  const connection = await service.connect()
  assert.equal(connection.status, 'ready')
  assert.equal(connection.version, '2026.11.10-fixture')
  assert.deepEqual(connection.account, { kind: 'signed-in', email: 'owl@example.com' })
  assert.deepEqual(
    connection.models.map((m) => m.id),
    ['auto', 'gpt-5', 'sonnet-4.5']
  )

  const created = service.createSession({
    provider: 'cursor',
    cwd: project,
    model: 'gpt-5',
    effort: 'high',
    permission: 'workspace-write'
  })
  assert.equal(created.effort, null)
  assert.throws(
    () =>
      service.createSession({
        provider: 'cursor',
        cwd: project,
        model: 'unknown-model',
        effort: null,
        permission: 'workspace-write'
      }),
    /not available/
  )

  await service.send({ sessionId: created.id, commandId: crypto.randomUUID(), text: 'hello' })
  const waiting = await until(() => {
    const s = session(service, created.id)
    return s.status === 'waiting' && s
  }, 'the command approval')
  const request = waiting.requests.find((r) => r.status === 'pending')
  assert.equal(request.kind, 'command')
  assert.equal(request.title, 'pnpm test')
  assert.equal(service.steer(created.id, { text: 'more' }), 'not_running')
  service.respond({ sessionId: created.id, requestId: request.id, decision: 'accept' })

  const settled = await until(() => profiles.settled[0], 'the turn to settle')
  assert.equal(settled.status, 'completed')
  assert.match(settled.text, /"summary":"Fixed it\."/)
  assert.equal(parseReport(settled.structured, settled.text).degraded, false)

  const done = session(service, created.id)
  assert.equal(done.status, 'idle')
  assert.equal(done.threadId, 'cursor-session-1')
  assert.deepEqual(
    done.items.map((i) => [i.kind, i.status]),
    [
      ['user', 'completed'],
      ['reasoning', 'completed'],
      ['assistant', 'completed'],
      ['command', 'completed'],
      ['files', 'completed'],
      ['plan', 'completed'],
      ['assistant', 'completed']
    ]
  )
  assert.equal(done.items[2].text, 'Hello')
  assert.equal(done.items[3].detail, 'tests passed')
  assert.equal(done.items[5].text, '✓ Run tests\n• Fix app')
  assert.match(done.diff, /--- app\.ts\n\+\+\+ app\.ts\n-broken\n\+fixed/)

  const log = frames(project)
  assert.deepEqual(log[0].argv, ['--trust', '--model', 'gpt-5', 'acp'])
  const methods = log.flatMap((e) => (e.frame?.method ? [e.frame.method] : []))
  assert.deepEqual(methods, ['initialize', 'authenticate', 'session/new', 'session/prompt'])
  const promptFrame = log.find((e) => e.frame?.method === 'session/prompt').frame
  assert.match(promptFrame.params.prompt[0].text, /^You are an Owlto worker\.[\s\S]*\n\nhello$/)
  // The edit inside the task folder was approved without asking the user.
  const answers = log.filter((e) => e.frame && !e.frame.method && e.frame.id >= 1000)
  assert.deepEqual(
    answers.map((e) => e.frame.result.outcome.optionId),
    ['allow-once', 'allow-once']
  )

  // The next turn loads the same Cursor session and ignores its replay.
  await service.send({ sessionId: created.id, commandId: crypto.randomUUID(), text: 'question' })
  const asked = await until(() => {
    const s = session(service, created.id)
    return s.requests.find((r) => r.kind === 'question' && r.status === 'pending')
  }, 'the question')
  assert.equal(asked.questions[0].question, 'Which mode?')
  assert.deepEqual(
    asked.questions[0].options.map((o) => o.label),
    ['Agent', 'Plan']
  )
  assert.throws(
    () => service.respond({ sessionId: created.id, requestId: asked.id, decision: 'accept' }),
    /Answer each question/
  )
  service.respond({
    sessionId: created.id,
    requestId: asked.id,
    decision: 'accept',
    answers: { q1: ['Plan'] }
  })
  await until(() => profiles.settled[1], 'the second turn')
  const second = session(service, created.id)
  assert.equal(
    second.items.some((i) => i.text === 'replayed'),
    false
  )
  assert.match(second.items.at(-1).text, /"selectedOptionIds":\["plan"\]/)
  const methods2 = frames(project).flatMap((e) => (e.frame?.method ? [e.frame.method] : []))
  assert.deepEqual(methods2.slice(4), [
    'initialize',
    'authenticate',
    'session/load',
    'session/prompt'
  ])
})

test('Cursor service stops a running turn and uses ask mode for read-only work', async (t) => {
  const { project, service, profiles } = setup(t)
  await service.connect()
  const created = service.createSession({
    provider: 'cursor',
    cwd: project,
    model: null,
    effort: null,
    permission: 'read-only'
  })
  await service.send({ sessionId: created.id, commandId: crypto.randomUUID(), text: 'wait' })
  await until(
    () => session(service, created.id).items.some((i) => i.text === 'Working'),
    'the turn to start'
  )
  await service.interrupt(created.id)
  const settled = await until(() => profiles.settled[0], 'the stopped turn')
  assert.equal(settled.status, 'interrupted')
  const stopped = session(service, created.id)
  assert.equal(stopped.status, 'interrupted')
  assert.equal(stopped.error, null)
  const log = frames(project)
  assert.deepEqual(log[0].argv, ['--trust', 'acp'])
  const methods = log.flatMap((e) => (e.frame?.method ? [e.frame.method] : []))
  assert.deepEqual(methods, [
    'initialize',
    'authenticate',
    'session/new',
    'session/set_mode',
    'session/prompt',
    'session/cancel'
  ])
  assert.equal(log.find((e) => e.frame?.method === 'session/set_mode').frame.params.modeId, 'ask')
})

test('Cursor service reports a missing executable and refuses turns until connected', async (t) => {
  const { project, service } = setup(t, {
    executable: join(tempDir(t, 'owlto-cursor-miss-'), 'missing-agent')
  })
  const connection = await service.connect()
  assert.equal(connection.status, 'error')
  assert.equal(connection.error.code, 'cursor_not_installed')
  const created = service.createSession({
    provider: 'cursor',
    cwd: project,
    model: null,
    effort: null,
    permission: 'workspace-write'
  })
  await assert.rejects(
    service.send({ sessionId: created.id, commandId: crypto.randomUUID(), text: 'hello' }),
    /Connect your local Grok Build CLI/
  )
})
