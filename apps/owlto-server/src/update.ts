import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  parseReleaseVersion,
  releaseChannel,
  UPDATE_FEED_REPOSITORY,
  type UpdateChannel,
  updateFeedEntrySchema,
  updateFeedUrl
} from '@owlto/sdk/shared/updates.js'

const SUMS_ASSET = 'SHA256SUMS-server.txt'

export type ServerArch = 'x64' | 'arm64'

export type ReleaseAsset = { name: string; url: string }
export type ServerRelease = { version: string; tarball: ReleaseAsset; sums: ReleaseAsset }

export function serverArch(arch: string = process.arch): ServerArch {
  if (arch === 'x64' || arch === 'arm64') return arch
  throw new Error(`No Owlto server release for ${arch}.`)
}

/** A version with a pre-release part (`-beta.1`) belongs to the beta channel. */
export function versionChannel(version: string): UpdateChannel {
  return releaseChannel(version) === 'beta' ? 'beta' : 'stable'
}

/**
 * The channel's current version, read from the Mac app's update feed. Release server builds
 * the same commit and attaches its tarballs to that release, so the feed names the server's
 * version too, without GitHub's rate-limited API.
 */
export async function channelVersion(channel: UpdateChannel): Promise<string> {
  const response = await fetch(updateFeedUrl(channel, 'arm64'), {
    headers: { 'user-agent': 'owlto-server' }
  })
  if (!response.ok) throw new Error(`The ${channel} update feed answered ${response.status}.`)
  const entry = updateFeedEntrySchema.safeParse(await response.json())
  if (!entry.success) throw new Error(`The ${channel} update feed is not readable.`)
  return entry.data.version
}

/** The tarball and checksums that Release server attaches to `version`'s GitHub Release. */
export function serverRelease(version: string, arch: ServerArch): ServerRelease {
  if (parseReleaseVersion(version) === null)
    throw new Error(`"${version}" is not an Owlto release version.`)
  const asset = (name: string): ReleaseAsset => ({
    name,
    url: `https://github.com/${UPDATE_FEED_REPOSITORY}/releases/download/${version}/${name}`
  })
  return {
    version,
    tarball: asset(`owlto-server-${version}-linux-${arch}.tar.gz`),
    sums: asset(SUMS_ASSET)
  }
}

/** The SHA-256 that `sha256sum` wrote for `name`, or null. */
export function checksumFor(sums: string, name: string): string | null {
  for (const line of sums.split('\n')) {
    const match = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line.trim())
    if (match?.[2] === name) return match[1]?.toLowerCase() ?? null
  }
  return null
}

export type Download = (url: string) => Promise<Buffer>

export const download: Download = async (url) => {
  const response = await fetch(url, { headers: { 'user-agent': 'owlto-server' } })
  // Release server attaches the tarballs a few minutes after the Mac release is published.
  if (response.status === 404)
    throw new Error(
      `${url} is not there yet. A new release gets it within the hour; try again later.`
    )
  if (!response.ok) throw new Error(`The download failed: ${response.status} for ${url}`)
  return Buffer.from(await response.arrayBuffer())
}

/** The folder this CLI runs from: the unpacked `owlto-server` that holds `bin` and `dist`. */
export function ownInstallRoot(): string {
  return resolve(dirname(realpathSync(fileURLToPath(import.meta.url))), '..')
}

/** Built from a checkout (`pnpm build`), not unpacked from a release tarball. */
export function isSourceCheckout(installRoot: string): boolean {
  return existsSync(join(installRoot, 'src')) || existsSync(join(installRoot, 'scripts'))
}

/** Where the folder that was replaced is kept until the next update. */
export function previousInstall(installRoot: string): string {
  return `${installRoot}.old`
}

/**
 * Downloads and checks `release`, then swaps it in for `installRoot`. The old folder stays
 * next to it as `<installRoot>.old`. The data root is never touched.
 */
export async function installRelease(options: {
  installRoot: string
  release: ServerRelease
  download: Download
  /** Runs the unpacked `bin/owlto.mjs` and returns what `version` printed. */
  probe: (bin: string) => string
}): Promise<void> {
  const { installRoot, release } = options
  const [tarball, sums] = await Promise.all([
    options.download(release.tarball.url),
    options.download(release.sums.url)
  ])
  const expected = checksumFor(sums.toString('utf8'), release.tarball.name)
  if (!expected) throw new Error(`${SUMS_ASSET} has no checksum for ${release.tarball.name}.`)
  const actual = createHash('sha256').update(tarball).digest('hex')
  if (actual !== expected)
    throw new Error(`${release.tarball.name} does not match its checksum; nothing was changed.`)

  // Unpack next to the install, so the swap is a rename on the same file system.
  const staging = mkdtempSync(join(dirname(installRoot), `.${basename(installRoot)}-update-`))
  try {
    const archive = join(staging, release.tarball.name)
    writeFileSync(archive, tarball)
    execFileSync('tar', ['-xzf', archive, '-C', staging], { stdio: 'ignore' })
    const unpacked = join(staging, 'owlto-server')
    const bin = join(unpacked, 'bin', 'owlto.mjs')
    if (!existsSync(bin)) throw new Error(`${release.tarball.name} has no owlto-server/bin.`)
    const printed = options.probe(bin).trim()
    if (printed !== release.version)
      throw new Error(`The new build reports ${printed || 'nothing'}, not ${release.version}.`)

    const previous = previousInstall(installRoot)
    rmSync(previous, { recursive: true, force: true })
    renameSync(installRoot, previous)
    try {
      renameSync(unpacked, installRoot)
    } catch (error) {
      renameSync(previous, installRoot)
      throw error
    }
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
}

/** Runs `bin version` with this Node and its flags. */
export function probeVersion(bin: string): string {
  return execFileSync(process.execPath, [...process.execArgv, bin, 'version'], {
    encoding: 'utf8',
    timeout: 30_000
  })
}
