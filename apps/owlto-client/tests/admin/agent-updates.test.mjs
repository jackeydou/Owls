import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const updates = await import(
  `${new URL('../../../../packages/owlto-sdk/src/shared/agent-updates.ts', import.meta.url).href}?ts=${Date.now()}`
)
const { AgentVersionChecker, latestVersionSources, runAgentUpdate } = createRequire(
  import.meta.url
)('../../out/main/app/runtime.js')

test('reads the version out of each CLI and release format', () => {
  assert.equal(updates.parseAgentVersion('2.1.316 (Claude Code)'), '2.1.316')
  assert.equal(updates.parseAgentVersion('codex-cli 0.98.0'), '0.98.0')
  assert.equal(updates.parseAgentVersion('2026.12.14-471293b'), '2026.12.14-471293b')
  assert.equal(updates.parseAgentVersion('1.1.10\n'), '1.1.10')
  assert.equal(updates.parseAgentVersion('no version'), null)
  assert.equal(updates.parseAgentVersion(null), null)
})

test('compares only the dotted numbers, so a build commit never counts as newer', () => {
  assert.equal(updates.isNewerVersion('2.1.316', '2.1.354'), true)
  assert.equal(updates.isNewerVersion('2.1.354', '2.1.354'), false)
  assert.equal(updates.isNewerVersion('2.2.0', '2.1.999'), false)
  assert.equal(updates.isNewerVersion('0.98.0', '0.179.0'), true)
  assert.equal(updates.isNewerVersion('2026.12.14-aaaaaaa', '2026.12.14-bbbbbbb'), false)
  assert.equal(updates.isNewerVersion('2026.12.14-aaaaaaa', '2026.12.20-bbbbbbb'), true)
  assert.equal(updates.isNewerVersion('1.1', '1.1.1'), true)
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

test('Grok Build falls back to the bucket when x.ai fails', async () => {
  const fetcher = async (url) =>
    url.startsWith('https://x.ai/')
      ? { ok: false, status: 503, text: async () => '' }
      : reply('2.0.25')
  assert.equal(await latestVersionSources.cursor(fetcher), '2.0.25')
})

test('Grok Build versions compare against the CLI version text', () => {
  assert.equal(updates.parseAgentVersion('grok 2.0.7 (1a2b3c4)'), '2.0.7')
  assert.equal(updates.isNewerVersion('2.0.7', '2.0.25'), true)
  // A CLI still on the old Cursor channel reports a date and gets no reminder.
  assert.equal(updates.isNewerVersion('2026.12.14-471293b', '2.0.25'), false)
})

test('each source reads its publisher', async () => {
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

test('runs the CLI update command and reports its last output when it fails', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'owlto-agent-update-'))
  try {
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
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
