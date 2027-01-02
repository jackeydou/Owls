import assert from 'node:assert/strict'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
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
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  const client = openSqlite(join(dir, 'owlto.db'))
  const { OwltoStore } = loadRuntime()
  const store = new OwltoStore(client, MIGRATIONS)
  const beforeClose = []
  t.after(() => {
    for (const fn of beforeClose) fn()
    client.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return { dir, client, store, beforeClose: (fn) => beforeClose.push(fn) }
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
    sessionHeads: (provider) =>
      [...sessions.values()]
        .filter((s) => s.provider === provider)
        .map(({ items: _items, diff: _diff, ...head }) => structuredClone(head)),
    session: (id) => structuredClone(sessions.get(id) ?? null),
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

/** Opens a SQLite-backed CardStore + CardService with a fake Trash folder for notes tests. */
export function openCardsHarness(
  t,
  {
    prefix = 'owlto-cards-',
    folder,
    projects = [],
    content = () => assert.fail('no capture expected'),
    now = new Date('2026-11-12T12:00:00.000Z')
  } = {}
) {
  const { dir, client, store: owlto } = openTestStore(t, prefix)
  const notes = folder ? folder(dir) : join(dir, 'notes')
  const { CardService, CardStore } = loadRuntime()
  const store = new CardStore(owlto, notes, () => now)
  const trash = { folder: join(dir, 'Trash'), moved: [], before: null }
  let changes = 0
  const service = new CardService({
    store,
    projects: () => projects,
    content,
    changed: () => changes++,
    trash: async (path) => {
      if (trash.before) await trash.before(path)
      mkdirSync(trash.folder, { recursive: true })
      const to = join(trash.folder, `${trash.moved.length} ${basename(path)}`)
      renameSync(path, to)
      trash.moved.push(to)
    },
    now: () => now
  })
  return { dir, client, owlto, store, notes, service, trash, changes: () => changes }
}

export function readJsonl(path) {
  return readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
}
