import assert from 'node:assert/strict'
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { loadRuntime, tempDir } from '../fixtures/helpers.mjs'

const { detectAgents, migrateConnectedAgents, settingsSchema } = loadRuntime()

test('connectedAgents migrates legacy rows, preserves explicit lists, and defaults empty', () => {
  assert.deepEqual(migrateConnectedAgents({ theme: 'dark', disconnectedAgents: ['cursor'] }), {
    theme: 'dark',
    connectedAgents: ['claude-code', 'codex']
  })
  assert.deepEqual(migrateConnectedAgents({ theme: 'dark' }).connectedAgents, [
    'claude-code',
    'codex',
    'cursor'
  ])
  const explicit = { theme: 'dark', connectedAgents: [] }
  assert.equal(migrateConnectedAgents(explicit), explicit)
  assert.deepEqual(settingsSchema.shape.connectedAgents.parse(undefined), [])
})

test('detection reports a picked executable and a missing one without connecting', (t) => {
  const dir = tempDir(t, 'owlto-detect-')
  const claude = join(dir, 'claude')
  writeFileSync(claude, '#!/bin/sh\nexit 1\n')
  chmodSync(claude, 0o755)
  const detection = detectAgents({
    claudeExecutablePath: claude,
    executablePath: join(dir, 'missing-codex'),
    cursorExecutablePath: join(dir, 'missing-cursor')
  })
  assert.equal(detection['claude-code'].path, claude)
  assert.equal(detection.codex.path, null)
  assert.equal(detection.cursor.path, null)
})
