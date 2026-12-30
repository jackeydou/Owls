import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openSqlite } from './sqlite.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

export const MIGRATIONS = resolve(here, '../../../../packages/owlto-sdk/migrations')

let cachedRuntime = null
export function loadRuntime() {
  cachedRuntime ??= require('../../out/main/app/runtime.js')
  return cachedRuntime
}

export function executableFixture(relPath) {
  const path = resolve(here, relPath)
  chmodSync(path, 0o755)
  return path
}

/** Creates a canonical temporary directory removed automatically when the test finishes. */
export function tempDir(t, prefix = 'owlto-test-') {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** Opens a real SQLite-backed OwltoStore in a temp directory with automatic cleanup. */
export function openTestStore(t, prefix = 'owlto-store-') {
  const dir = tempDir(t, prefix)
  const client = openSqlite(join(dir, 'owlto.db'))
  const { OwltoStore } = loadRuntime()
  const store = new OwltoStore(client, MIGRATIONS)
  t.after(() => client.close())
  return { dir, client, store }
}

/** Polls `check` until it returns a truthy value or times out. */
export async function until(check, label, timeoutMs = 10_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = check()
    if (value) return value
    await new Promise((r) => setTimeout(r, 20))
  }
  throw new Error(`Timed out waiting for ${label}`)
}

export const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** In-memory session/command store for agent runtime tests (Claude, ACP). */
export function memoryAgentStore(project, settings = {}) {
  const sessions = new Map()
  const commands = new Set()
  return {
    settings: () => settings,
    sessions: () => [...sessions.values()].map((s) => structuredClone(s)),
    saveSession: (session) => sessions.set(session.id, structuredClone(session)),
    removeSession: (id) => sessions.delete(id),
    projects: () => [{ id: 'p', name: 'project', path: project }],
    acceptCommand: (id) => {
      if (commands.has(id)) return false
      commands.add(id)
      return true
    }
  }
}

export function readJsonl(path) {
  return readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
}
