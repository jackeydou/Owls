import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { harness, send, waitFor } from '../fixtures/router-harness.mjs'

const require = createRequire(import.meta.url)
const {
  ThreadTitler,
  cleanThreadTitle,
  parseTitleReply,
  threadTitleSettingsSchema,
  titleAgents
} = require('../../out/main/app/runtime.js')

const on = { summarize: true, provider: null, claudeModel: null, codexModel: null }

/** A titler whose answers the test releases one by one. */
function pendingTitles() {
  const calls = []
  return {
    calls,
    titles: {
      summarize: (text, engine) => new Promise((resolve) => calls.push({ text, engine, resolve }))
    }
  }
}

test('a new thread shows its first line, then the summary, and never summarizes again', async () => {
  const { service, router, current } = harness(['ok', 'ok'], { manual: true })
  const { calls, titles } = pendingTitles()
  service.attachTitles(titles)
  await send(service, router, 'Please look at why the export button\ndoes nothing on Safari')
  assert.equal(current().title, 'Please look at why the export button')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].engine, router.engine)
  calls[0].resolve('Fix Safari export button')
  await waitFor(() => current().title === 'Fix Safari export button', 'summarized title')
  await send(service, router, 'And the PDF one too')
  assert.equal(calls.length, 1, 'later messages keep the title')
  assert.equal(current().title, 'Fix Safari export button')
  service.close()
})

test("a summary that arrives after the user's rename is dropped", async () => {
  const { service, router, current } = harness(['ok'], { manual: true })
  const { calls, titles } = pendingTitles()
  service.attachTitles(titles)
  await send(service, router, 'first message')
  service.rename({ routerId: router.id, title: 'My name' })
  calls[0].resolve('Summarized')
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(current().title, 'My name')
  service.close()
})

test('a failed summary keeps the first line', async () => {
  const { service, router, current } = harness(['ok'], { manual: true })
  const { calls, titles } = pendingTitles()
  service.attachTitles(titles)
  await send(service, router, 'keep me')
  calls[0].resolve(null)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(current().title, 'keep me')
  service.close()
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

test('titles follow the thread agent unless the user picked one, then try the other', () => {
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
})

test('the titler moves on to the other agent when the first is not connected', async () => {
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

test("with no summary, an ACP thread takes the title its agent named, after the turn's start", async () => {
  const { service, router, current } = harness([], {
    factory: namingEngine('Cursor named it'),
    manual: true
  })
  router.engine = 'cursor'
  const { calls, titles } = pendingTitles()
  service.attachTitles(titles)
  await send(service, router, 'first message')
  await waitFor(() => current().status === 'idle', 'turn')
  assert.equal(current().title, 'first message', 'the summary goes first')
  calls[0].resolve(null)
  await waitFor(() => current().title === 'Cursor named it', 'agent title')
  service.close()
})

test("a summary wins over the agent's own title, and other threads ignore agent titles", async () => {
  const acp = harness([], { factory: namingEngine('Cursor named it'), manual: true })
  acp.router.engine = 'cursor'
  const first = pendingTitles()
  acp.service.attachTitles(first.titles)
  await send(acp.service, acp.router, 'first message')
  await waitFor(() => acp.current().status === 'idle', 'turn')
  first.calls[0].resolve('Summarized')
  await waitFor(() => acp.current().title === 'Summarized', 'summary')
  acp.service.close()

  const claude = harness([], { factory: namingEngine('Not used'), manual: true })
  const second = pendingTitles()
  claude.service.attachTitles(second.titles)
  await send(claude.service, claude.router, 'first message')
  await waitFor(() => claude.current().status === 'idle', 'turn')
  second.calls[0].resolve(null)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(claude.current().title, 'first message')
  claude.service.close()
})

test('cleanThreadTitle keeps one short line without decoration', () => {
  assert.equal(cleanThreadTitle('**修复 Safari 导出按钮**'), '修复 Safari 导出按钮')
  assert.equal(cleanThreadTitle('标题：「总结线程标题」'), '总结线程标题')
  assert.equal(cleanThreadTitle('\n\n# Plan the launch.\nmore'), 'Plan the launch')
  assert.equal(cleanThreadTitle('   '), null)
  assert.equal(Array.from(cleanThreadTitle('长'.repeat(100))).length, 60)
  assert.deepEqual(threadTitleSettingsSchema.parse({}), on)
})

test('only a JSON reply with a title becomes a title', () => {
  assert.equal(parseTitleReply('{"title":"修复 Safari 导出按钮"}'), '修复 Safari 导出按钮')
  assert.equal(parseTitleReply(' ```\n{"title": "Plan the launch"}\n``` '), 'Plan the launch')
  assert.equal(parseTitleReply('Sure! Here is a title: Plan the launch'), null)
  assert.equal(parseTitleReply('{"title":"Plan"} and some more text'), null)
  assert.equal(parseTitleReply('{"name":"Plan"}'), null)
  assert.equal(parseTitleReply('{"title":"   "}'), null)
})
