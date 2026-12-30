import assert from 'node:assert/strict'
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { loadRuntime, tempDir } from '../fixtures/helpers.mjs'

const updates = await import(
  `${new URL('../../../../packages/owlto-sdk/src/shared/agent-updates.ts', import.meta.url).href}?ts=${Date.now()}`
)
const { AgentVersionChecker, latestVersionSources, runAgentUpdate } = loadRuntime()

test('parses CLI release versions and compares dotted numbers without build commits', () => {
  for (const [input, expected] of [
    ['2.1.316 (Claude Code)', '2.1.316'],
    ['codex-cli 0.98.0', '0.98.0'],
    ['2026.12.14-471293b', '2026.12.14-471293b'],
    ['grok 2.0.7 (1a2b3c4)', '2.0.7'],
    ['1.1.10\n', '1.1.10'],
    ['no version', null],
    [null, null]
  ])
    assert.equal(updates.parseAgentVersion(input), expected)
  for (const [current, latest, expected] of [
    ['2.1.316', '2.1.354', true],
    ['2.1.354', '2.1.354', false],
    ['2.2.0', '2.1.999', false],
    ['0.98.0', '0.179.0', true],
    ['2026.12.14-aaaaaaa', '2026.12.14-bbbbbbb', false],
    ['2026.12.14-aaaaaaa', '2026.12.20-bbbbbbb', true],
    ['1.1', '1.1.1', true],
    ['2.0.7', '2.0.25', true],
    ['2026.12.14-471293b', '2.0.25', false]
  ])
    assert.equal(updates.isNewerVersion(current, latest), expected, `${current} -> ${latest}`)
})

test('lists only connected agents behind their latest release, skipping app-bundled CLIs', () => {
  const connections = {
    'claude-code': {
      status: 'ready',
      version: '2.1.316 (Claude Code)',
      executablePath: '/usr/local/bin/claude'
    },
    codex: {
      status: 'ready',
      version: 'codex-cli 0.98.0',
      executablePath: '/Applications/Codex.app/Contents/Resources/codex'
    },
    cursor: { status: 'error', version: '2026.12.01-abc', executablePath: '/x/agent' },
    antigravity: { status: 'ready', version: '1.6.1', executablePath: '/x/agy' }
  }
  const list = updates.availableAgentUpdates((provider) => connections[provider], {
    versions: {
      'claude-code': '2.1.354',
      codex: '0.179.0',
      cursor: '2026.12.14-x',
      antigravity: '1.6.1'
    },
    checkedAt: null
  })
  assert.deepEqual(list, [{ provider: 'claude-code', current: '2.1.316', latest: '2.1.354' }])
})

const reply = (body) => ({ ok: true, status: 200, text: async () => body })

test('each source reads its publisher and Grok Build falls back to the bucket on failure', async () => {
  const seen = []
  const fetcher = async (url) => {
    seen.push(url)
    if (url.includes('claude-code'))
      return reply('{"name":"@anthropic-ai/claude-code","version":"2.1.354"}')
    if (url.includes('@openai/codex')) return reply('{"version":"0.179.0"}')
    if (url.includes('/cli/unified/')) return reply('2.0.25\n')
    return reply('{"version":"1.6.1","url":"https://example.invalid/cli.tar.gz"}')
  }
  assert.equal(await latestVersionSources['claude-code'](fetcher), '2.1.354')
  assert.equal(await latestVersionSources.codex(fetcher), '0.179.0')
  assert.equal(await latestVersionSources.cursor(fetcher), '2.0.25')
  assert.ok(seen.includes('https://x.ai/cli/unified/latest'))
  const fallback = async (url) =>
    url.startsWith('https://x.ai/')
      ? { ok: false, status: 503, text: async () => '' }
      : reply('2.0.25')
  assert.equal(await latestVersionSources.cursor(fallback), '2.0.25')
  const agy = await latestVersionSources.antigravity(fetcher)
  if (process.platform === 'darwin' || process.platform === 'linux') {
    assert.equal(agy, '1.6.1')
    assert.match(seen.at(-1), /\/manifests\/(darwin|linux)_(arm64|amd64)\.json$/)
  }
})

test('the checker keeps its answer for hours and a failed source keeps its last version', async () => {
  let now = 1_000_000
  let calls = 0
  let codexFails = false
  const sources = {
    'claude-code': async () => {
      calls++
      return '2.1.354'
    },
    codex: async () => {
      if (codexFails) throw new Error('offline')
      return '0.179.0'
    },
    cursor: async () => null,
    antigravity: async () => null
  }
  const checker = new AgentVersionChecker(fetch, sources, () => now)
  const first = await checker.latest(false)
  assert.deepEqual(first.versions, { 'claude-code': '2.1.354', codex: '0.179.0' })
  now += 20 * 60_000
  await checker.latest(false)
  assert.equal(calls, 1, 'answered from its copy within the hours it keeps one')
  codexFails = true
  const refreshed = await checker.latest(true)
  assert.equal(calls, 2)
  assert.equal(refreshed.versions.codex, '0.179.0')
})

test('runs the CLI update command and reports its last output when it fails', async (t) => {
  const dir = tempDir(t, 'owlto-agent-update-')
  const ok = join(dir, 'ok')
  writeFileSync(ok, '#!/bin/sh\n[ "$1" = update ] || exit 3\necho updated\n')
  chmodSync(ok, 0o755)
  await runAgentUpdate(ok)
  const bad = join(dir, 'bad')
  writeFileSync(
    bad,
    '#!/bin/sh\necho "Checking for updates"\necho "permission denied" >&2\nexit 1\n'
  )
  chmodSync(bad, 0o755)
  await assert.rejects(runAgentUpdate(bad), (error) => {
    assert.equal(error.code, 'agent_update_failed')
    assert.match(error.message, /permission denied/)
    return true
  })
  await assert.rejects(runAgentUpdate(join(dir, 'missing')), { code: 'agent_update_failed' })
})
