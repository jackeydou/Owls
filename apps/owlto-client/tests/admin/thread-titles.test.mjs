import assert from 'node:assert/strict'
import test from 'node:test'
import { loadRuntime } from '../fixtures/helpers.mjs'
import { harness, send, waitFor } from '../fixtures/router-harness.mjs'

const { ThreadTitler, cleanThreadTitle, parseTitleReply, threadTitleSettingsSchema, titleAgents } =
  loadRuntime()

const on = { summarize: true, provider: null, claudeModel: null, codexModel: null }

function openTitled(t, replies = ['ok'], options = {}) {
  const calls = []
  const h = harness(replies, { manual: true, ...options })
  h.service.attachTitles({
    summarize: (text, engine) => new Promise((resolve) => calls.push({ text, engine, resolve }))
  })
  t.after(() => h.service.close())
  return { ...h, calls }
}

test('a new thread shows its first line, then the summary, and never summarizes again', async (t) => {
  const { service, router, current, calls } = openTitled(t, ['ok', 'ok'])
  await send(service, router, 'Please look at why the export button\ndoes nothing on Safari')
  assert.equal(current().title, 'Please look at why the export button')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].engine, router.engine)
  calls[0].resolve('Fix Safari export button')
  await waitFor(() => current().title === 'Fix Safari export button', 'summarized title')
  await send(service, router, 'And the PDF one too')
  assert.equal(calls.length, 1, 'later messages keep the title')
  assert.equal(current().title, 'Fix Safari export button')
})

test('a manual rename wins over a late summary, and a failed summary keeps the first line', async (t) => {
  const renamed = openTitled(t)
  await send(renamed.service, renamed.router, 'first message')
  renamed.service.rename({ routerId: renamed.router.id, title: 'My name' })
  renamed.calls[0].resolve('Summarized')
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(renamed.current().title, 'My name')

  const failed = openTitled(t)
  await send(failed.service, failed.router, 'keep me')
  failed.calls[0].resolve(null)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(failed.current().title, 'keep me')
})

test('the titler runs one turn on the chosen agent and cleans its reply', async () => {
  const requests = []
  const usage = []
  const titler = new ThreadTitler({
    engine: (request) => {
      requests.push(request)
      return {
        async run(input, sink) {
          assert.equal(input.text, 'hello there')
          sink.item({ id: 'a', kind: 'assistant', text: '```json\n{"title": "Say hello."}\n```' })
          sink.usage({
            input: 3,
            output: 2,
            cacheRead: 0,
            cacheWrite: 0,
            costUsd: null,
            model: 'm'
          })
          return { status: 'completed', error: null, native: null }
        },
        async steer() {
          return 'not_running'
        },
        abort() {}
      }
    },
    settings: () => ({ ...on, provider: 'codex', codexModel: 'gpt-5.5' }),
    recordUsage: (entry) => usage.push(entry)
  })
  assert.equal(await titler.summarize('  hello there ', 'claude-code'), 'Say hello')
  assert.deepEqual(requests, [{ provider: 'codex', model: 'gpt-5.5', tools: [] }])
  assert.equal(usage[0].role, 'title')
  assert.equal(usage[0].agent, 'codex')
})

test('the titler stays quiet when off, disconnected, or the agent fails', async () => {
  let built = 0
  const off = new ThreadTitler({
    engine: () => {
      built++
      return { code: 'claude_not_connected', message: '' }
    },
    settings: () => ({ ...on, summarize: false })
  })
  assert.equal(await off.summarize('hi', 'claude-code'), null)
  assert.equal(built, 0)
  const missing = new ThreadTitler({
    engine: () => ({ code: 'claude_not_connected', message: '' }),
    settings: () => on
  })
  assert.equal(await missing.summarize('hi', 'claude-code'), null)
  const broken = new ThreadTitler({
    engine: () => ({
      run: async () => {
        throw new Error('boom')
      },
      steer: async () => 'not_running',
      abort() {}
    }),
    settings: () => on
  })
  assert.equal(await broken.summarize('hi', 'claude-code'), null)
})

test('title agent selection follows the thread agent, skips ACP, and falls back when disconnected', async () => {
  const first = (settings, engine) => titleAgents(settings, engine)[0]
  assert.deepEqual(first({ ...on, claudeModel: 'haiku' }, 'claude-code'), {
    provider: 'claude-code',
    model: 'haiku'
  })
  assert.deepEqual(titleAgents({ ...on, codexModel: 'mini' }, 'codex'), [
    { provider: 'codex', model: 'mini' },
    { provider: 'claude-code', model: null }
  ])
  // Cursor and Antigravity never write titles: ACP keeps every session and their prompt.
  assert.equal(first(on, 'cursor').provider, 'claude-code')
  assert.equal(first({ ...on, provider: 'codex' }, 'claude-code').provider, 'codex')

  const tried = []
  const titler = new ThreadTitler({
    engine: (request) => {
      tried.push(request.provider)
      if (request.provider === 'claude-code') return { code: 'claude_not_connected', message: '' }
      return {
        async run(_input, sink) {
          sink.item({ id: 'a', kind: 'assistant', text: '{"title":"From Codex"}' })
          return { status: 'completed', error: null, native: null }
        },
        steer: async () => 'not_running',
        abort() {}
      }
    },
    settings: () => on
  })
  assert.equal(await titler.summarize('hi', 'cursor'), 'From Codex')
  assert.deepEqual(tried, ['claude-code', 'codex'])
})

/** A Router engine that names its session the way Cursor's ACP agent does. */
function namingEngine(name) {
  return () => ({
    async run(input, sink) {
      sink.title?.(name)
      sink.item({
        id: `reply-${input.batchId}`,
        kind: 'assistant',
        status: 'completed',
        text: 'ok',
        detail: '',
        turnId: input.batchId
      })
      return { status: 'completed', error: null, native: { engine: 'owlto' } }
    },
    steer: async () => 'not_running',
    abort() {}
  })
}

test('ACP agent titles apply only when summary fails and are ignored on other engines', async (t) => {
  const fallback = openTitled(t, [], { factory: namingEngine('Cursor named it') })
  fallback.router.engine = 'cursor'
  await send(fallback.service, fallback.router, 'first message')
  await waitFor(() => fallback.current().status === 'idle', 'turn')
  assert.equal(fallback.current().title, 'first message', 'the summary goes first')
  fallback.calls[0].resolve(null)
  await waitFor(() => fallback.current().title === 'Cursor named it', 'agent title')

  const acp = openTitled(t, [], { factory: namingEngine('Cursor named it') })
  acp.router.engine = 'cursor'
  await send(acp.service, acp.router, 'first message')
  await waitFor(() => acp.current().status === 'idle', 'turn')
  acp.calls[0].resolve('Summarized')
  await waitFor(() => acp.current().title === 'Summarized', 'summary')

  const claude = openTitled(t, [], { factory: namingEngine('Not used') })
  await send(claude.service, claude.router, 'first message')
  await waitFor(() => claude.current().status === 'idle', 'turn')
  claude.calls[0].resolve(null)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(claude.current().title, 'first message')
})

test('cleanThreadTitle and parseTitleReply sanitize and validate JSON title replies', () => {
  assert.equal(cleanThreadTitle('**修复 Safari 导出按钮**'), '修复 Safari 导出按钮')
  assert.equal(cleanThreadTitle('标题：「总结线程标题」'), '总结线程标题')
  assert.equal(cleanThreadTitle('\n\n# Plan the launch.\nmore'), 'Plan the launch')
  assert.equal(cleanThreadTitle('   '), null)
  assert.equal(Array.from(cleanThreadTitle('长'.repeat(100))).length, 60)
  assert.deepEqual(threadTitleSettingsSchema.parse({}), on)
  assert.equal(parseTitleReply('{"title":"修复 Safari 导出按钮"}'), '修复 Safari 导出按钮')
  assert.equal(parseTitleReply(' ```\n{"title": "Plan the launch"}\n``` '), 'Plan the launch')
  for (const invalid of [
    'Sure! Here is a title: Plan the launch',
    '{"title":"Plan"} and some more text',
    '{"name":"Plan"}',
    '{"title":"   "}'
  ])
    assert.equal(parseTitleReply(invalid), null, invalid)
})
