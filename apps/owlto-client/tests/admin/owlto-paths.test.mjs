import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const GLOBAL_KEYS = [
  '__owltoPathsUserData',
  '__owltoPathsDefaultDataRoot',
  '__owltoPathsDebugDataRoot',
  '__owltoPathsDefaultWorktreesRoot',
  '__owltoPathsDebugPackage'
]

async function withPathsEnv(t, globals = {}, argv = ['electron']) {
  const root = mkdtempSync(join(process.cwd(), '.owlto-paths-test-'))
  const moduleDir = mkdtempSync(join(tmpdir(), 'owlto-paths-module-'))
  const mainDir = join(moduleDir, 'main')
  const sharedDir = join(moduleDir, 'shared')
  mkdirSync(mainDir, { recursive: true })
  mkdirSync(sharedDir, { recursive: true })

  const source = readFileSync(new URL('../../src/main/owlto-paths.ts', import.meta.url), 'utf8')
    .replace(
      "import { app } from 'electron'\n",
      `const app = { getPath(name) { if (name !== 'userData') throw new Error('unexpected app path'); return globalThis.__owltoPathsUserData } }\n`
    )
    .replace('@owlto/sdk/shared/startup-args.js', '../shared/startup-args.ts')
    .replace(
      "import { isDebugPackage } from './build-flavor.js'\n",
      'const isDebugPackage = () => globalThis.__owltoPathsDebugPackage === true\n'
    )
    .replace("join(homedir(), '.owlto-debug')", 'globalThis.__owltoPathsDebugDataRoot')
    .replace("return join(homedir(), '.owlto')", 'return globalThis.__owltoPathsDefaultDataRoot')
    .replace(
      "return join(homedir(), 'Owlto', 'worktrees')",
      'return globalThis.__owltoPathsDefaultWorktreesRoot'
    )
  writeFileSync(join(mainDir, 'owlto-paths.ts'), source, 'utf8')
  writeFileSync(
    join(sharedDir, 'startup-args.ts'),
    readFileSync(
      new URL('../../../../packages/owlto-sdk/src/shared/startup-args.ts', import.meta.url),
      'utf8'
    ),
    'utf8'
  )

  const previousArgv = process.argv
  process.argv = argv
  Object.assign(globalThis, globals)
  t.after(() => {
    process.argv = previousArgv
    for (const key of GLOBAL_KEYS) delete globalThis[key]
    rmSync(moduleDir, { recursive: true, force: true })
    rmSync(root, { recursive: true, force: true })
  })
  const mod = await import(
    `${pathToFileURL(join(mainDir, 'owlto-paths.ts')).href}?ts=${Date.now()}-${Math.random()}`
  )
  return { root, mod }
}

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

test('getDataRoot prefers startup arg, profile bootstrap, mirror, and ignores temp targets', async (t) => {
  const { root, mod } = await withPathsEnv(t)
  const userData = join(root, 'profile')
  const defaultRoot = join(root, 'default-data')
  globalThis.__owltoPathsUserData = userData
  globalThis.__owltoPathsDefaultDataRoot = defaultRoot
  assert.equal(mod.getDataRoot(), defaultRoot)

  // A bootstrap pointing into a temporary folder is ignored.
  writeJson(join(userData, 'owlto-bootstrap.json'), {
    dataRoot: join(realpathSync(tmpdir()), 'owlto-temp-root')
  })
  assert.equal(mod.getDataRoot(), defaultRoot)

  writeJson(join(defaultRoot, 'owlto-bootstrap.json'), { dataRoot: join(root, 'mirror') })
  assert.equal(mod.getDataRoot(), join(root, 'mirror'))

  writeJson(join(userData, 'owlto-bootstrap.json'), { dataRoot: join(root, 'profile-data') })
  assert.equal(mod.getDataRoot(), join(root, 'profile-data'))

  process.argv = ['electron', '--owlto-data-root', join(root, 'arg-data')]
  assert.equal(mod.getDataRoot(), join(root, 'arg-data'))
})

test('worktrees and workspace use ~/Owlto only for the default data root', async (t) => {
  const { root, mod } = await withPathsEnv(t)
  const defaultRoot = join(root, '.owlto')
  const visibleRoot = join(root, 'Owlto', 'worktrees')
  globalThis.__owltoPathsDefaultDataRoot = defaultRoot
  globalThis.__owltoPathsDefaultWorktreesRoot = visibleRoot
  const isolated = join(root, 'isolated')

  assert.equal(mod.workerWorktreesRoot(defaultRoot), visibleRoot)
  assert.equal(mod.workerWorktreesRoot(`${defaultRoot}/`), visibleRoot)
  assert.equal(mod.workerWorktreesRoot(isolated), join(isolated, 'worktrees'))
  assert.equal(mod.workspaceHome(defaultRoot), join(homedir(), 'Owlto', 'Workspace'))
  assert.equal(mod.workspaceHome(isolated), join(isolated, 'workspace'))
})

test('a debug package keeps its data, worktrees, workspace, and notes in its own root', async (t) => {
  const { root, mod } = await withPathsEnv(t)
  const mainRoot = join(root, '.owlto')
  const debugRoot = join(root, '.owlto-debug')
  Object.assign(globalThis, {
    __owltoPathsUserData: join(root, 'debug-profile'),
    __owltoPathsDefaultDataRoot: mainRoot,
    __owltoPathsDebugDataRoot: debugRoot,
    __owltoPathsDefaultWorktreesRoot: join(root, 'Owlto', 'worktrees'),
    __owltoPathsDebugPackage: true
  })
  // The released app's bootstrap mirror is not the debug package's.
  writeJson(join(mainRoot, 'owlto-bootstrap.json'), { dataRoot: join(root, 'main-moved') })
  assert.equal(mod.getDataRoot(), debugRoot)
  assert.equal(mod.workerWorktreesRoot(debugRoot), join(debugRoot, 'worktrees'))
  assert.equal(mod.workspaceHome(debugRoot), join(debugRoot, 'workspace'))
  assert.equal(mod.notesHome(debugRoot), join(debugRoot, 'notes'))
})
