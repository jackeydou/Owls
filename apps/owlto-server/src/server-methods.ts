import { readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import type { DirectoryListing } from '@owlto/sdk/client/wire.js'
import { OwltoError } from '@owlto/sdk/core/app/errors.js'
import type { OwltoHost } from '@owlto/sdk/core/app/host.js'
import type { IpcHandle } from '@owlto/sdk/core/app/rpc.js'
import type { BrowserSnapshot } from '@owlto/sdk/shared/browser-panel.js'
import type { SimulatorSnapshot } from '@owlto/sdk/shared/simulator.js'
import { z } from 'zod'

const LIST_LIMIT = 2000
const pathSchema = z.string().min(1).max(4096)

/** `~` and relative paths, from the person's home folder. */
export function serverPath(input: string): string {
  if (input === '~') return homedir()
  if (input.startsWith('~/')) return join(homedir(), input.slice(2))
  return isAbsolute(input) ? resolve(input) : resolve(homedir(), input)
}

/** The folders (and files, when asked) in one directory, for the Web UI's pickers. */
export function listDirectory(path: string, files: boolean): DirectoryListing {
  const folder = serverPath(path)
  let names: Array<{ name: string; kind: 'folder' | 'file' }>
  try {
    names = readdirSync(folder, { withFileTypes: true }).flatMap(
      (entry): DirectoryListing['entries'] => {
        if (entry.name.startsWith('.')) return []
        let isFolder = entry.isDirectory()
        if (entry.isSymbolicLink()) {
          try {
            isFolder = statSync(join(folder, entry.name)).isDirectory()
          } catch {
            return []
          }
        }
        if (isFolder) return [{ name: entry.name, kind: 'folder' as const }]
        return files && entry.isFile() ? [{ name: entry.name, kind: 'file' as const }] : []
      }
    )
  } catch (error) {
    throw new OwltoError('request_unavailable', (error as Error).message)
  }
  names.sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'folder' ? -1 : 1
  )
  const parent = dirname(folder)
  return {
    path: folder,
    parent: parent === folder ? null : parent,
    entries: names.slice(0, LIST_LIMIT)
  }
}

/** Methods only the server has: its file pickers read the server's disk. */
export function registerServerMethods(handle: IpcHandle, host: OwltoHost): void {
  handle('server-list-dir', (input) => {
    const { path, files } = z
      .object({ path: pathSchema, files: z.boolean().default(false) })
      .parse(input)
    return listDirectory(path, files)
  })
  handle('server-add-project', (input) => {
    const path = serverPath(z.object({ path: pathSchema }).parse(input).path)
    let folder = false
    try {
      folder = statSync(path).isDirectory()
    } catch {}
    if (!folder) throw new OwltoError('request_unavailable', `${path} is not a folder.`)
    return host.addProject(path)
  })
  // Opening a worker in a desktop editor needs a desktop.
  handle('open-in-apps', () => [])
  // The in-app browser and the iOS Simulator panel are Mac windows; the panels show empty.
  handle('browser-snapshot', (): BrowserSnapshot => ({ tabs: [], activeId: null }))
  handle(
    'simulator-snapshot',
    (): SimulatorSnapshot => ({
      availability: 'unsupported',
      devices: [],
      activeUdid: null,
      attached: [],
      leases: {},
      ask: null,
      inputBlocked: []
    })
  )
}
