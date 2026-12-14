// Downloads the Electron binary once, before the unit tests run.
//
// The `electron` package downloads its binary the first time it is required when install
// scripts were skipped (`pnpm install --ignore-scripts`). The tests load the built main
// bundle, which requires `electron`, and `node --test` runs every test file in its own
// process at once: without this step each process starts the same download, they extract
// over each other ("File exists"), and one GitHub hiccup (a 504) fails every test file.
//
//   node scripts/ensure-electron.mjs
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const ATTEMPTS = 4
const BACKOFF_MS = [0, 5_000, 15_000, 30_000]

const require = createRequire(import.meta.url)
const electronDir = dirname(require.resolve('electron/package.json'))
const pathFile = join(electronDir, 'path.txt')

/** The binary `require('electron')` points at, when a finished install is on disk. */
function installedBinary() {
  if (!existsSync(pathFile)) return null
  const binary = join(electronDir, 'dist', readFileSync(pathFile, 'utf8'))
  return existsSync(binary) ? binary : null
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
  if (installedBinary()) break
  sleep(BACKOFF_MS[attempt - 1] ?? 30_000)
  // A failed try can leave a half-extracted dist behind, which the next extract trips over.
  rmSync(join(electronDir, 'dist'), { recursive: true, force: true })
  rmSync(pathFile, { force: true })
  console.log(`Downloading Electron (attempt ${attempt} of ${ATTEMPTS})...`)
  spawnSync(process.execPath, [join(electronDir, 'install.js')], { stdio: 'inherit' })
}

const binary = installedBinary()
if (!binary) {
  console.error(`Electron is still not installed after ${ATTEMPTS} attempts.`)
  process.exit(1)
}
console.log(`Electron is ready: ${binary}`)
