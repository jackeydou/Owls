import { realpathSync } from 'node:fs'
import type { AppSnapshot } from '@owlto/sdk/shared/app.js'
import { isNewerRelease, type UpdateChannel } from '@owlto/sdk/shared/updates.js'
import { controlAlive, type ServerStatus } from './control.js'
import { ControlClient } from './control-client.js'
import { controlSocketPath } from './paths.js'
import {
  channelVersion,
  download,
  installRelease,
  isSourceCheckout,
  ownInstallRoot,
  previousInstall,
  probeVersion,
  serverArch,
  serverRelease,
  versionChannel
} from './update.js'
import { SERVER_VERSION } from './version.js'

export const UPDATE_USAGE =
  'Usage: owlto update [--check] [--beta|--stable] [--version <version>] [--no-restart]'

type UpdateFlags = {
  check: boolean
  channel: UpdateChannel | null
  version: string | null
  restart: boolean
}

function parseFlags(words: string[]): UpdateFlags {
  const flags: UpdateFlags = { check: false, channel: null, version: null, restart: true }
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if (word === '--check') flags.check = true
    else if (word === '--beta') flags.channel = 'beta'
    else if (word === '--stable') flags.channel = 'stable'
    else if (word === '--no-restart') flags.restart = false
    else if (word === '--version') {
      const value = words[++i]
      if (!value) throw new Error(UPDATE_USAGE)
      flags.version = value
    } else throw new Error(UPDATE_USAGE)
  }
  return flags
}

type Running = {
  status: ServerStatus
  /** Null for a server from before `owlto update`, which cannot restart in place. */
  installRoot: string | null
  channel: UpdateChannel | null
}

/** The running server's status and update channel, or null when none answers. */
async function running(dataRoot: string): Promise<Running | null> {
  const socket = controlSocketPath(dataRoot)
  if (!(await controlAlive(socket))) return null
  const client = await ControlClient.open(socket)
  try {
    const reply = await client.request({ op: 'status' })
    if (!reply.ok) return null
    const snapshot = await client.call<AppSnapshot>('snapshot').catch(() => null)
    const status = reply.value as ServerStatus
    return {
      status,
      installRoot: typeof status.installRoot === 'string' ? status.installRoot : null,
      channel: snapshot?.settings.updateChannel ?? null
    }
  } finally {
    client.close()
  }
}

const samePath = (a: string, b: string) => {
  try {
    return realpathSync(a) === realpathSync(b)
  } catch {
    return a === b
  }
}

/** Restarts the server in place and waits until it answers with `version`. */
async function restart(dataRoot: string, version: string): Promise<void> {
  const client = await ControlClient.open(controlSocketPath(dataRoot))
  try {
    const reply = await client.request({ op: 'restart' })
    if (!reply.ok) throw new Error(reply.error.message)
  } finally {
    client.close()
  }
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    const now = await running(dataRoot).catch(() => null)
    if (now?.status.version === version) {
      console.log(`The server runs Owlto ${version} again (pid ${now.status.pid}).`)
      return
    }
  }
  throw new Error('The server did not come back within 90 seconds. Check its log.')
}

/**
 * `owlto update`: replaces the release folder this CLI runs from with the newest release
 * on the update channel, then restarts the server in place when it runs from that folder.
 */
export async function runUpdate(dataRoot: string, words: string[]): Promise<void> {
  const flags = parseFlags(words)
  const installRoot = ownInstallRoot()
  if (isSourceCheckout(installRoot))
    throw new Error(
      `${installRoot} is a source checkout. Update it with git pull, then pnpm --filter owlto-server build.`
    )
  const server = await running(dataRoot)
  const channel = flags.channel ?? server?.channel ?? versionChannel(SERVER_VERSION)
  const release = serverRelease(flags.version ?? (await channelVersion(channel)), serverArch())

  const ours = server?.installRoot != null && samePath(server.installRoot, installRoot)
  if (flags.version === null && !isNewerRelease(release.version, SERVER_VERSION)) {
    console.log(`Owlto ${SERVER_VERSION} is up to date (${channel}).`)
    // An update that ran with --no-restart leaves the old server running.
    if (ours && flags.restart && !flags.check && server.status.version !== SERVER_VERSION) {
      console.log(`The server still runs ${server.status.version}; restarting it.`)
      await restart(dataRoot, SERVER_VERSION)
    }
    return
  }
  if (flags.check) {
    console.log(`Owlto ${release.version} is available (${channel}); this is ${SERVER_VERSION}.`)
    console.log('Run `owlto update` to install it.')
    return
  }

  console.log(`Downloading Owlto ${release.version} (${release.tarball.name})…`)
  await installRelease({ installRoot, release, download, probe: probeVersion })
  console.log(`Installed Owlto ${release.version} in ${installRoot}.`)
  console.log(`The previous version is kept in ${previousInstall(installRoot)}.`)

  if (!server) {
    console.log('No server is running. Start it with `owlto serve`.')
    return
  }
  if (server.installRoot === null) {
    console.log(
      `The running server (${server.status.version}) cannot restart itself. Restart it once: owlto stop, then owlto serve (or systemctl restart for a systemd unit).`
    )
    return
  }
  if (!ours) {
    console.log(
      `The running server is from ${server.installRoot}, not this folder; restart it yourself.`
    )
    return
  }
  if (!flags.restart) {
    console.log('Run `owlto update` again, or restart the server, to switch to it.')
    return
  }
  console.log('Restarting the server…')
  await restart(dataRoot, release.version)
}
