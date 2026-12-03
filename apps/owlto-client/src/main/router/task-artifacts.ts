import { lstatSync, mkdirSync, realpathSync, statSync } from 'node:fs'
import { lstat, realpath, rm } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, sep } from 'node:path'
import type {
  PreviewArtifact,
  PreviewFormat,
  WorkerArtifact,
  WorkerReport
} from '../../shared/router.js'
import { insideResolved as within } from '../app/contained-file.js'
import { IMAGE_PREVIEW_BYTES } from '../app/file-preview.js'
import {
  PREVIEW_SCHEME,
  sandboxedCsp,
  sandboxedNotFound,
  sandboxedRequest,
  serveSandboxedFile
} from '../app/sandboxed-files.js'

/**
 * Task previews load from `owlto-preview://<workerId>/<path>`. Each worker is its own host,
 * so a preview's relative links stay inside its folder.
 */
export { PREVIEW_SCHEME }

/** Worker IDs that can name a folder and a URL host; others get no artifacts folder. */
const WORKER_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/

/** The entry file a preview of each format may point at. */
export const PREVIEW_EXTENSIONS: Record<PreviewFormat, readonly string[]> = {
  html: ['.htm', '.html'],
  image: ['.avif', '.gif', '.jpeg', '.jpg', '.png', '.svg', '.webp']
}

/** Largest file the preview protocol reads into memory. */
export const PREVIEW_FILE_BYTES = 32 * 1024 * 1024

/**
 * Largest entry file a preview of each format may be: an HTML page the protocol
 * serves, or an image the viewer inlines. The report tool and the viewer use the
 * same limits, so a preview Owlto accepted is one it can show.
 */
export const PREVIEW_ENTRY_BYTES: Record<PreviewFormat, number> = {
  html: PREVIEW_FILE_BYTES,
  image: IMAGE_PREVIEW_BYTES
}

const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`
const FORMAT_NAMES: Record<PreviewFormat, string> = { html: 'an HTML', image: 'an image' }

/** The policy every preview response carries; see `sandboxedCsp`. */
export const previewCsp = (): string => sandboxedCsp()

export type PreviewCheck =
  | { ok: true; path: string }
  | { ok: false; reason: 'no_folder' | 'missing' | 'outside' | 'format' | 'too_large' }

/**
 * The task artifacts folders: `<dataRoot>/task-artifacts/<workerId>/`, one per worker,
 * outside every project and worktree. Workers write previews there, the file viewer reads
 * them, and the preview protocol serves them.
 *
 * Trust is anchored on the data root, never on a path a folder or a report names: the
 * artifacts root is the data root's resolved path plus one plain folder name, and counts
 * only while that entry is a real directory; a worker's folder is that root plus its ID,
 * likewise a real directory. A symlink at either level, or anything a symlink inside
 * points at, is outside.
 */
export class TaskArtifacts {
  /** The artifacts root's folder name inside the data root. */
  private readonly name: string

  constructor(
    private readonly dataRoot: string,
    /** Where the artifacts root is, as `taskArtifactsHome()` names it: a folder directly in the data root. */
    home: string
  ) {
    const name = relative(dataRoot, home)
    if (!name || name.includes(sep) || name === '..' || isAbsolute(name))
      throw new Error('The task artifacts folder must be directly inside the data root.')
    this.name = name
  }

  /** A worker's folder as written, for messages; null for an ID that cannot name one. */
  folder(workerId: string): string | null {
    return WORKER_ID.test(workerId) ? join(this.dataRoot, this.name, workerId) : null
  }

  /**
   * Where the artifacts root belongs: the data root's resolved path plus the folder name,
   * whether or not that entry is a trusted directory right now. Viewers keep user roots
   * and reads out of this place unless they go through `trustedRoot()`.
   */
  location(): string {
    let data = this.dataRoot
    try {
      data = realpathSync(this.dataRoot)
    } catch {
      // A data root that cannot be resolved keeps its written path; nothing under it is trusted then.
    }
    return join(data, this.name)
  }

  /** The artifacts root, resolved from the data root; null while it is missing or not a real directory. */
  trustedRoot(): string | null {
    try {
      const root = join(realpathSync(this.dataRoot), this.name)
      const info = lstatSync(root)
      return info.isDirectory() && !info.isSymbolicLink() ? root : null
    } catch {
      return null
    }
  }

  /**
   * A worker's folder as Owlto trusts it: the trusted root plus the worker ID, while that
   * is a real directory. Everything Owlto checks about a preview is measured against this.
   */
  trustedFolder(workerId: string): string | null {
    const root = WORKER_ID.test(workerId) ? this.trustedRoot() : null
    if (!root) return null
    const folder = join(root, workerId)
    try {
      const info = lstatSync(folder)
      return info.isDirectory() && !info.isSymbolicLink() ? folder : null
    } catch {
      return null
    }
  }

  private async trustedFolderAsync(workerId: string): Promise<string | null> {
    if (!WORKER_ID.test(workerId)) return null
    const data = await realpath(this.dataRoot).catch(() => null)
    if (!data) return null
    const root = join(data, this.name)
    const folder = join(root, workerId)
    const [rootInfo, info] = await Promise.all([
      lstat(root).catch(() => null),
      lstat(folder).catch(() => null)
    ])
    const real = (i: typeof info) => Boolean(i?.isDirectory() && !i.isSymbolicLink())
    return real(rootInfo) && real(info) ? folder : null
  }

  /**
   * Creates a worker's folder before its turn and returns its trusted path; null when it
   * cannot have one, including when a symlink sits where the root or the folder belongs.
   */
  ensure(workerId: string): string | null {
    if (!WORKER_ID.test(workerId)) return null
    mkdirSync(join(this.dataRoot, this.name), { recursive: true })
    const root = this.trustedRoot()
    if (!root) return null
    mkdirSync(join(root, workerId), { recursive: true })
    return this.trustedFolder(workerId)
  }

  /**
   * Checks that a preview names a file of its format inside the worker's folder, once
   * symlinks are followed. A relative `ref` is taken under the folder. Synchronous
   * because the report tool answers synchronously; it touches one file.
   */
  check(workerId: string, ref: string, format: PreviewFormat): PreviewCheck {
    const base = this.trustedFolder(workerId)
    if (!base) return { ok: false, reason: 'no_folder' }
    const written = ref.trim().replace(/^file:\/\//, '')
    const path = isAbsolute(written) ? written : join(base, written)
    let real: string
    try {
      real = realpathSync(path)
    } catch {
      return { ok: false, reason: 'missing' }
    }
    if (real === base || !within(real, base)) return { ok: false, reason: 'outside' }
    let size: number
    try {
      const info = statSync(real)
      if (!info.isFile()) return { ok: false, reason: 'missing' }
      size = info.size
    } catch {
      return { ok: false, reason: 'missing' }
    }
    if (!PREVIEW_EXTENSIONS[format].includes(extname(real).toLowerCase()))
      return { ok: false, reason: 'format' }
    if (size > PREVIEW_ENTRY_BYTES[format]) return { ok: false, reason: 'too_large' }
    return { ok: true, path: real }
  }

  /**
   * A report with its previews checked. `strict` (the report tool) fails on the first
   * bad preview so the agent can fix it; otherwise (a final message, which cannot be
   * sent back) a bad preview stays as a plain file artifact. Good previews keep their
   * file's real path, which the viewer matches later.
   */
  checkReport(
    workerId: string,
    report: WorkerReport,
    strict: true
  ): { ok: true; report: WorkerReport } | { ok: false; text: string }
  checkReport(
    workerId: string,
    report: WorkerReport,
    strict: false
  ): { ok: true; report: WorkerReport }
  checkReport(
    workerId: string,
    report: WorkerReport,
    strict: boolean
  ): { ok: true; report: WorkerReport } | { ok: false; text: string } {
    const artifacts: WorkerArtifact[] = []
    for (const [index, artifact] of report.artifacts.entries()) {
      if (artifact.kind !== 'preview') {
        artifacts.push(artifact)
        continue
      }
      const checked = this.check(workerId, artifact.ref, artifact.format)
      if (checked.ok) {
        artifacts.push({ ...artifact, ref: checked.path })
        continue
      }
      if (strict)
        return { ok: false, text: this.problem(workerId, index, artifact, checked.reason) }
      artifacts.push({ kind: 'file', ref: artifact.ref })
    }
    return { ok: true, report: { ...report, artifacts } }
  }

  private problem(
    workerId: string,
    index: number,
    artifact: PreviewArtifact,
    reason: Exclude<PreviewCheck, { ok: true }>['reason']
  ): string {
    const at = `Invalid report. artifacts.${index}`
    const folder = this.trustedFolder(workerId) ?? this.folder(workerId)
    if (reason === 'too_large')
      return `${at}: ${FORMAT_NAMES[artifact.format]} preview can be at most ${megabytes(PREVIEW_ENTRY_BYTES[artifact.format])}. Make the file smaller, for example by moving large assets into separate files, and call report again.`
    if (reason === 'no_folder')
      return `${at}: this task has no artifacts folder, so it cannot report previews. Report the file as a file artifact instead.`
    if (reason === 'format')
      return `${at}: ${FORMAT_NAMES[artifact.format]} preview must be a ${PREVIEW_EXTENSIONS[artifact.format].join(', ')} file. Fix the format or the file and call report again.`
    if (reason === 'outside')
      return `${at}: a preview must be a file inside your task artifacts folder, ${folder}. Save it there and call report again.`
    return `${at}: ${artifact.ref} does not exist. Save the preview in ${folder} and call report again.`
  }

  /** The URL a checked preview file loads from. */
  url(workerId: string, path: string): string | null {
    const base = this.trustedFolder(workerId)
    if (!base) return null
    const inside = relative(base, path)
    if (!inside || inside.startsWith('..') || isAbsolute(inside)) return null
    const parts = inside.split(sep).map(encodeURIComponent)
    return `${PREVIEW_SCHEME}://${workerId}/${parts.join('/')}`
  }

  /**
   * Answers a preview protocol request. Only GET for a known worker's own files, by
   * extension; everything else is a 404 that names nothing on disk.
   */
  async respond(
    request: { url: string; method: string },
    known: (workerId: string) => boolean
  ): Promise<Response> {
    const parsed = sandboxedRequest(request, PREVIEW_SCHEME)
    if (!parsed || !known(parsed.host)) return sandboxedNotFound()
    const base = await this.trustedFolderAsync(parsed.host)
    if (!base) return sandboxedNotFound()
    // The same limits as the report tool and the viewer: an image past its limit is never shown.
    const limit = servedLimit(parsed.parts.at(-1) ?? '')
    return serveSandboxedFile({ base, ...parsed, method: request.method, limit })
  }

  /**
   * Deletes the folders of workers that are gone for good, such as a deleted thread's.
   * Only under the trusted root: a redirected root deletes nothing, and a worker entry
   * that is a symlink loses only the link (`rm` does not follow a symlink it removes).
   */
  async remove(workerIds: readonly string[]): Promise<void> {
    const root = this.trustedRoot()
    if (!root) return
    await Promise.all(
      workerIds
        .filter((id) => WORKER_ID.test(id))
        .map((id) => rm(join(root, id), { recursive: true, force: true }).catch(() => {}))
    )
  }
}

/** The most the protocol serves of a file: an image's limit for images, the page limit otherwise. */
const servedLimit = (name: string) =>
  PREVIEW_EXTENSIONS.image.includes(extname(name).toLowerCase())
    ? PREVIEW_ENTRY_BYTES.image
    : PREVIEW_FILE_BYTES
