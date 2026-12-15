import { mkdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  type DownloadsReport,
  uniqueDownloadPath,
  workerDownloadsDir
} from '@owlto/sdk/core/browser/types.js'

type Started = { key: string | null; name: string }

/**
 * Downloads from Chromium's `allowAndName` behavior: each file lands in a staging folder
 * under its GUID, then moves to the worker's own folder (or the downloads root for the
 * user's tabs) under its real name once it completes.
 */
export class Downloads {
  private readonly started = new Map<string, Started>()
  private readonly done = new Map<string, string[]>()

  constructor(
    private readonly deps: {
      /** Where Chromium writes files by GUID. */
      staging: string
      /** The downloads folder: the user's choice, or Owlto's default. */
      root: () => string
    }
  ) {}

  begin(guid: string, key: string | null, suggestedName: string): void {
    this.started.set(guid, { key, name: suggestedName })
  }

  progress(guid: string, state: string): void {
    const entry = this.started.get(guid)
    if (!entry || state === 'inProgress') return
    this.started.delete(guid)
    const staged = join(this.deps.staging, guid)
    if (state !== 'completed') {
      rmSync(staged, { force: true })
      return
    }
    const root = this.deps.root()
    const dir = entry.key ? workerDownloadsDir(root, entry.key) : root
    mkdirSync(dir, { recursive: true })
    const path = uniqueDownloadPath(dir, entry.name)
    renameSync(staged, path)
    if (!entry.key) return
    const list = this.done.get(entry.key) ?? []
    list.push(path)
    this.done.set(entry.key, list)
  }

  /** The worker's downloads since the last call; finished ones are reported once. */
  take(key: string): DownloadsReport {
    const done = this.done.get(key) ?? []
    this.done.delete(key)
    const pending = [...this.started.values()]
      .filter((entry) => entry.key === key)
      .map((entry) => entry.name)
      .sort()
    return { done, pending }
  }

  forgetWorker(key: string): void {
    this.done.delete(key)
    // A download still running finishes into the downloads root instead.
    for (const entry of this.started.values()) if (entry.key === key) entry.key = null
  }
}
