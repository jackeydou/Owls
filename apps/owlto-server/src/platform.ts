import { cpSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { arch, release } from 'node:os'
import { basename, join } from 'node:path'
import type { CorePlatform } from '@owlto/sdk/core/app/compose.js'
import type { FaviconGet } from '@owlto/sdk/core/app/favicons.js'
import { DEFAULT_RELAY_URL } from '@owlto/sdk/shared/remote.js'
import { fileKeyCipher } from './cipher.js'
import { serverHomes } from './paths.js'
import { openNodeSqlite } from './sqlite.js'

export type ServerPlatformInput = {
  dataRoot: string
  migrationsFolder: string
  appVersion: string
  /** Sends an event to every signed-in Web UI tab. */
  send: (channel: string, payload?: unknown) => void
  /** Hands a link to whoever can open it: the Web UI tab that asked, or the log. */
  openUrl: (url: string) => Promise<void>
  /** The bundled `workflow-runner.mjs`. */
  workflowRunner: string
}

/** Fetches a site icon with Node's fetch; redirects come back for the caller to check. */
export const fetchFaviconGet: FaviconGet = async (url, { accept, maxBytes, timeoutMs }) => {
  const response = await fetch(url, {
    redirect: 'manual',
    headers: { accept },
    signal: AbortSignal.timeout(timeoutMs)
  })
  const chunks: Buffer[] = []
  let size = 0
  let truncated = false
  if (response.body) {
    const reader = response.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) {
        truncated = true
        await reader.cancel()
        break
      }
      chunks.push(Buffer.from(value))
    }
  }
  return {
    status: response.status,
    location: response.headers.get('location'),
    contentType: response.headers.get('content-type') ?? '',
    body: Buffer.concat(chunks),
    truncated
  }
}

/** A server has no Trash: deleted folders move under the data root, where they can be restored. */
export function trashInto(dataRoot: string) {
  return async (path: string): Promise<void> => {
    const bin = join(dataRoot, 'trash')
    mkdirSync(bin, { recursive: true })
    const target = join(bin, `${Date.now()}-${basename(path)}`)
    try {
      renameSync(path, target)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
      cpSync(path, target, { recursive: true })
      rmSync(path, { recursive: true, force: true })
    }
  }
}

/** Everything the core needs from the host, for a headless Linux server. */
export function serverPlatform(input: ServerPlatformInput): CorePlatform {
  const { dataRoot } = input
  mkdirSync(dataRoot, { recursive: true, mode: 0o700 })
  return {
    dataRoot,
    migrationsFolder: input.migrationsFolder,
    openDatabase: openNodeSqlite,
    homes: serverHomes(dataRoot),
    cipher: fileKeyCipher(dataRoot),
    appVersion: input.appVersion,
    system: {
      os: process.platform === 'linux' ? 'Linux' : process.platform,
      osVersion: release(),
      arch: arch(),
      runtime: `Node ${process.versions.node}`
    },
    relayUrl: DEFAULT_RELAY_URL,
    // A server is one person's own machine; Remote Router is the point of running it.
    remoteAvailable: () => true,
    send: input.send,
    // No sleep to hold off: the server stays up on its own.
    power: undefined,
    notify: ({ title, body }) => input.send('owlto:notify', { title, body }),
    trash: trashInto(dataRoot),
    openUrl: input.openUrl,
    faviconGet: fetchFaviconGet,
    workflows: { runnerEntry: input.workflowRunner },
    miniapps: {
      // Mini apps need their bundled esbuild and skill files; the server ships without them.
      resources: null,
      appearance: () => null,
      built: () => {}
    }
  }
}
