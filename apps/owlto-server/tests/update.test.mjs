import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  checksumFor,
  installRelease,
  isSourceCheckout,
  previousInstall,
  serverRelease,
  versionChannel
} from '../dist/testing.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const PACKAGE = resolve(here, '..')

function tempRoot(t) {
  const root = mkdtempSync(join(tmpdir(), 'owlto-update-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('a release version names its server tarball and checksums on GitHub', () => {
  const release = serverRelease('2026.12.2700-beta.1', 'arm64')
  const base = 'https://github.com/jackeydou/Owls/releases/download/2026.12.2700-beta.1'
  assert.equal(release.tarball.name, 'owlto-server-2026.12.2700-beta.1-linux-arm64.tar.gz')
  assert.equal(release.tarball.url, `${base}/${release.tarball.name}`)
  assert.equal(release.sums.url, `${base}/SHA256SUMS-server.txt`)
  assert.throws(() => serverRelease('latest', 'x64'), /not an Owlto release version/)
  assert.equal(versionChannel('2026.12.2700-beta.1'), 'beta')
  assert.equal(versionChannel('2026.12.2200'), 'stable')
})

test('checksums are read from sha256sum output', () => {
  const sum = 'a'.repeat(64)
  const sums = `${'b'.repeat(64)}  owlto-server-1-linux-arm64.tar.gz\n${sum}  owlto-server-1-linux-x64.tar.gz\n`
  assert.equal(checksumFor(sums, 'owlto-server-1-linux-x64.tar.gz'), sum)
  assert.equal(checksumFor(sums, 'other.tar.gz'), null)
})

/** A tarball laid out like a release: owlto-server/bin/owlto.mjs prints `version`. */
function fakeTarball(root, version) {
  const work = join(root, `pack-${version}`)
  mkdirSync(join(work, 'owlto-server', 'bin'), { recursive: true })
  writeFileSync(
    join(work, 'owlto-server', 'bin', 'owlto.mjs'),
    `console.log(${JSON.stringify(version)})\n`
  )
  const name = `owlto-server-${version}-linux-x64.tar.gz`
  execFileSync('tar', ['-czf', join(root, name), '-C', work, 'owlto-server'])
  const bytes = readFileSync(join(root, name))
  const sums = `${createHash('sha256').update(bytes).digest('hex')}  ${name}\n`
  return {
    release: {
      version,
      tarball: { name, url: `file:${name}` },
      sums: { name: 'SHA256SUMS-server.txt', url: 'file:sums' }
    },
    download: async (url) => (url === 'file:sums' ? Buffer.from(sums) : bytes)
  }
}

const probe = (bin) => execFileSync(process.execPath, [bin, 'version'], { encoding: 'utf8' })

test('an update swaps the release folder and keeps the old one', async (t) => {
  const root = tempRoot(t)
  const installRoot = join(root, 'share', 'owlto-server')
  mkdirSync(join(installRoot, 'bin'), { recursive: true })
  writeFileSync(join(installRoot, 'bin', 'owlto.mjs'), 'console.log("old")\n')
  assert.equal(isSourceCheckout(installRoot), false)
  assert.equal(isSourceCheckout(PACKAGE), true)

  const { release: next, download } = fakeTarball(root, '2026.12.2800')
  await installRelease({ installRoot, release: next, download, probe })
  assert.equal(probe(join(installRoot, 'bin', 'owlto.mjs')).trim(), '2026.12.2800')
  assert.equal(probe(join(previousInstall(installRoot), 'bin', 'owlto.mjs')).trim(), 'old')

  const again = fakeTarball(root, '2026.12.2900')
  await installRelease({ installRoot, release: again.release, download: again.download, probe })
  assert.equal(
    probe(join(previousInstall(installRoot), 'bin', 'owlto.mjs')).trim(),
    '2026.12.2800',
    'only the latest previous version is kept'
  )
  assert.deepEqual(
    execFileSync('ls', ['-A', join(root, 'share')], { encoding: 'utf8' })
      .trim()
      .split('\n'),
    ['owlto-server', 'owlto-server.old'],
    'no staging folder is left behind'
  )
})

test('a bad checksum or a build that reports another version changes nothing', async (t) => {
  const root = tempRoot(t)
  const installRoot = join(root, 'owlto-server')
  mkdirSync(join(installRoot, 'bin'), { recursive: true })
  writeFileSync(join(installRoot, 'bin', 'owlto.mjs'), 'console.log("old")\n')
  const { release: next, download } = fakeTarball(root, '2026.12.2800')

  const tampered = async (url) => (url === 'file:sums' ? download(url) : Buffer.from('nope'))
  await assert.rejects(
    () => installRelease({ installRoot, release: next, download: tampered, probe }),
    /does not match its checksum/
  )
  await assert.rejects(
    () =>
      installRelease({
        installRoot,
        release: { ...next, version: '2026.12.2900' },
        download,
        probe
      }),
    /reports 2026.12.2800, not 2026.12.2900/
  )
  assert.equal(probe(join(installRoot, 'bin', 'owlto.mjs')).trim(), 'old')
  assert.equal(existsSync(previousInstall(installRoot)), false)
})

function control(socketPath, op) {
  return new Promise((resolveReply, reject) => {
    const socket = connect(socketPath)
    let buffer = ''
    socket.setEncoding('utf8')
    socket.on('data', (chunk) => {
      buffer += chunk
      const end = buffer.indexOf('\n')
      if (end < 0) return
      socket.end()
      resolveReply(JSON.parse(buffer.slice(0, end)).reply)
    })
    socket.on('error', reject)
    socket.on('connect', () => socket.write(`${JSON.stringify({ id: 1, op })}\n`))
  })
}

function freePort() {
  return new Promise((resolvePort) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
  })
}

async function waitFor(check, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('timed out')
}

test('restart runs the serve command again in the same process', async (t) => {
  const root = tempRoot(t)
  // A release-like folder: bin and dist copied, node_modules linked from this package.
  const installRoot = join(root, 'owlto-server')
  mkdirSync(installRoot)
  for (const entry of ['bin', 'dist'])
    execFileSync('cp', ['-R', join(PACKAGE, entry), join(installRoot, entry)])
  symlinkSync(join(PACKAGE, 'node_modules'), join(installRoot, 'node_modules'))
  const dataRoot = join(root, 'data')
  const port = await freePort()
  const daemon = spawn(
    process.execPath,
    [
      '--disable-warning=ExperimentalWarning',
      join(installRoot, 'bin', 'owlto.mjs'),
      '--data-root',
      dataRoot,
      'serve',
      '--listen',
      `127.0.0.1:${port}`
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  )
  let log = ''
  daemon.stdout.on('data', (chunk) => {
    log += chunk
  })
  daemon.stderr.on('data', (chunk) => {
    log += chunk
  })
  t.after(() => daemon.kill('SIGKILL'))
  const socketPath = join(dataRoot, 'owlto.sock')
  const status = () => control(socketPath, 'status').catch(() => null)
  await waitFor(async () => (await status())?.ok === true)
  const before = (await status()).value
  assert.equal(before.installRoot, installRoot)
  assert.equal(before.pid, daemon.pid)

  assert.equal((await control(socketPath, 'restart')).ok, true)
  await waitFor(() => log.includes('[owlto] restarting'))
  await waitFor(async () => (await status())?.ok === true)
  const after = (await status()).value
  assert.equal(after.pid, daemon.pid, 'the same process, so systemd and tmux keep it')
  assert.equal(daemon.exitCode, null)
  assert.equal(log.match(/is running/g)?.length, 2, log)

  await control(socketPath, 'stop')
  await waitFor(() => daemon.exitCode !== null)
  assert.equal(daemon.exitCode, 0)
})
