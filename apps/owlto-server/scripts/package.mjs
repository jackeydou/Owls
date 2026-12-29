// Packs a built server (dist/) with its production node_modules into one tarball for this
// machine's Linux architecture: release/owlto-server-<version>-linux-<arch>.tar.gz.
// Run `pnpm build` first. Optional packages with native parts (such as libsql) are picked
// for the machine that runs this, so build each architecture on its own runner.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const { version } = JSON.parse(readFileSync(resolve(root, '../owlto-client/package.json'), 'utf8'))

if (process.platform !== 'linux') throw new Error('Package the server on Linux.')
const arch = { x64: 'x64', arm64: 'arm64' }[process.arch]
if (!arch) throw new Error(`No server package for ${process.arch}.`)
for (const file of [
  'owlto.mjs',
  'browser-host.mjs',
  'workflow-runner.mjs',
  'migrations',
  'web/index.html'
])
  if (!existsSync(join(dist, file)))
    throw new Error(`dist/${file} is missing; run pnpm build first.`)

const work = mkdtempSync(join(tmpdir(), 'owlto-server-package-'))
try {
  // Production dependencies only. Install scripts stay off: the one native addon in the tree,
  // better-sqlite3, is never loaded on the server (it uses node:sqlite).
  const deployed = join(work, 'deploy')
  execFileSync(
    'pnpm',
    ['--filter', 'owlto-server', 'deploy', '--prod', '--legacy', '--ignore-scripts', deployed],
    { cwd: root, stdio: 'inherit' }
  )

  const name = 'owlto-server'
  const out = join(work, name)
  mkdirSync(join(out, 'dist'), { recursive: true })
  for (const entry of ['bin', 'node_modules', 'package.json', 'README.md'])
    cpSync(join(deployed, entry), join(out, entry), { recursive: true, verbatimSymlinks: true })
  for (const entry of ['owlto.mjs', 'browser-host.mjs', 'workflow-runner.mjs', 'migrations', 'web'])
    cpSync(join(dist, entry), join(out, 'dist', entry), { recursive: true })
  // deploy links the package to its own source folder; that link would point off the archive.
  rmSync(join(out, 'node_modules', name), { recursive: true, force: true })

  const release = join(root, 'release')
  mkdirSync(release, { recursive: true })
  const tarball = join(release, `owlto-server-${version}-linux-${arch}.tar.gz`)
  execFileSync('tar', ['-czf', tarball, '-C', work, name], { stdio: 'inherit' })
  console.log(`Packed ${tarball}`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
