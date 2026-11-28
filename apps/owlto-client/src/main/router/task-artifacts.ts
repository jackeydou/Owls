import { lstatSync, mkdirSync, realpathSync, statSync } from 'node:fs'
import { lstat, open, realpath, rm, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, sep } from 'node:path'
import type {
  PreviewArtifact,
  PreviewFormat,
  WorkerArtifact,
  WorkerReport
} from '../../shared/router.js'
import { IMAGE_PREVIEW_BYTES } from '../app/file-preview.js'

/**
 * The scheme the renderer loads task previews from: `owlto-preview://<workerId>/<path>`.
 * Each worker is its own host, so a preview's relative links stay inside its folder.
 */
export const PREVIEW_SCHEME = 'owlto-preview'

/** Worker IDs that can name a folder and a URL host; others get no artifacts folder. */
const WORKER_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/

/** The entry file a preview of each format may point at. */
export const PREVIEW_EXTENSIONS: Record<PreviewFormat, readonly string[]> = {
  html: ['.htm', '.html'],
  image: ['.avif', '.gif', '.jpeg', '.jpg', '.png', '.svg', '.webp']
}

/** What the preview protocol serves, by extension; anything else is refused. */
const CONTENT_TYPES: Record<string, string> = {
  '.avif': 'image/avif',
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.htm': 'text/html; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.otf': 'font/otf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.wav': 'audio/wav',
  '.webm': 'video/webm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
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

/**
 * The policy every preview response carries. It loads only the preview's own files,
 * inline code, and data/blob URLs; it cannot fetch, submit forms, frame other pages,
 * or run with the page's origin (the `sandbox` directive, matching the iframe's).
 *
 * `'self'` is the worker's own `owlto-preview://<workerId>` origin, which Chromium keeps
 * for a sandboxed document. A host source naming that URL does not work: Chromium 156
 * (Electron 45) matches no host source on a custom scheme, so every subresource failed.
 */
export function previewCsp(): string {
  const self = "'self'"
  return [
    "default-src 'none'",
    `script-src ${self} 'unsafe-inline'`,
    `style-src ${self} 'unsafe-inline'`,
    `img-src ${self} data: blob:`,
    `font-src ${self} data:`,
    `media-src ${self} data: blob:`,
    "connect-src 'none'",
    "frame-src 'none'",
    "worker-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    'sandbox allow-scripts'
  ].join('; ')
}

export type PreviewCheck =
  | { ok: true; path: string }
  | { ok: false; reason: 'no_folder' | 'missing' | 'outside' | 'format' | 'too_large' }

const within = (path: string, folder: string) =>
  path === folder || path.startsWith(folder.endsWith(sep) ? folder : `${folder}${sep}`)

/**
 * The task artifacts folder: `<root>/<workerId>/`, one per worker, outside every
 * project and worktree. Workers write previews there, the file viewer reads them,
 * and the preview protocol serves them. Nothing outside a worker's own folder is
 * ever read through it, whatever a link or symlink inside points at.
 */
export class TaskArtifacts {
  constructor(readonly root: string) {}

  /** A worker's folder; null for an ID that cannot name one. */
  folder(workerId: string): string | null {
    return WORKER_ID.test(workerId) ? join(this.root, workerId) : null
  }

  /**
   * A worker's folder as it really is: a directory, not a symlink, directly inside the
   * root once the root's own path is resolved. Everything Owlto trusts about a preview is
   * measured against this path, never against what the folder or a report says it is.
   * Null when the folder is missing, a symlink, or not a directory.
   */
  trustedFolder(workerId: string): string | null {
    if (!WORKER_ID.test(workerId)) return null
    try {
      const folder = join(realpathSync(this.root), workerId)
      const info = lstatSync(folder)
      return info.isDirectory() && !info.isSymbolicLink() ? folder : null
    } catch {
      return null
    }
  }

  private async trustedFolderAsync(workerId: string): Promise<string | null> {
    if (!WORKER_ID.test(workerId)) return null
    const root = await realpath(this.root).catch(() => null)
    if (!root) return null
    const folder = join(root, workerId)
    const info = await lstat(folder).catch(() => null)
    return info?.isDirectory() && !info.isSymbolicLink() ? folder : null
  }

  /**
   * Creates a worker's folder before its turn and returns its trusted path; null when it
   * cannot have one, including when something put a symlink where the folder belongs.
   */
  ensure(workerId: string): string | null {
    const folder = this.folder(workerId)
    if (!folder) return null
    mkdirSync(folder, { recursive: true })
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
    const notFound = () => new Response('Not found', { status: 404, headers: COMMON_HEADERS })
    if (request.method !== 'GET' && request.method !== 'HEAD') return notFound()
    let url: URL
    try {
      url = new URL(request.url)
    } catch {
      return notFound()
    }
    const workerId = url.hostname
    if (url.protocol !== `${PREVIEW_SCHEME}:` || !known(workerId)) return notFound()
    let parts: string[]
    try {
      parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
    } catch {
      return notFound()
    }
    if (!parts.length || parts.some((p) => p === '.' || p === '..' || /[\\/\0]/.test(p)))
      return notFound()
    const type = CONTENT_TYPES[extname(parts.at(-1) ?? '').toLowerCase()]
    if (!type) return notFound()
    const base = await this.trustedFolderAsync(workerId)
    if (!base) return notFound()
    const body = await readContained(join(base, ...parts), base, PREVIEW_FILE_BYTES)
    if (!body) return notFound()
    const headers = {
      ...COMMON_HEADERS,
      'Content-Type': type,
      'Content-Security-Policy': previewCsp(),
      // Module scripts load with CORS from the sandboxed (opaque) origin.
      'Access-Control-Allow-Origin': '*'
    }
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers })
    return new Response(new Uint8Array(body), { status: 200, headers })
  }

  /** Deletes the folders of workers that are gone for good, such as a deleted thread's. */
  async remove(workerIds: readonly string[]): Promise<void> {
    await Promise.all(
      workerIds.map((id) => {
        const folder = this.folder(id)
        return folder ? rm(folder, { recursive: true, force: true }).catch(() => {}) : null
      })
    )
  }
}

/**
 * Reads a file only if the file actually opened is inside `base`. The file is opened
 * first, then its path is resolved and checked, and the resolved file must be the very
 * file that is open (same device and inode). A symlink swapped in between the check and
 * the read cannot redirect it: the bytes come from the open handle, not the path.
 */
async function readContained(path: string, base: string, limit: number): Promise<Buffer | null> {
  const handle = await open(path, 'r').catch(() => null)
  if (!handle) return null
  try {
    const opened = await handle.stat()
    if (!opened.isFile() || opened.size > limit) return null
    const real = await realpath(path).catch(() => null)
    if (!real || real === base || !within(real, base)) return null
    const named = await stat(real).catch(() => null)
    if (!named || named.ino !== opened.ino || named.dev !== opened.dev) return null
    const buffer = Buffer.alloc(opened.size)
    const { bytesRead } = await handle.read(buffer, 0, opened.size, 0)
    return buffer.subarray(0, bytesRead)
  } catch {
    return null
  } finally {
    await handle.close().catch(() => {})
  }
}

const COMMON_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
}

const previewHost = (url: string): string | null => {
  try {
    const parsed = new URL(url)
    return parsed.protocol === `${PREVIEW_SCHEME}:` ? parsed.hostname : null
  } catch {
    return null
  }
}

/**
 * Whether a subframe may go from `current` to `target`. Frames that never show a preview
 * are left alone. The app's own page may point a frame at any preview; a preview may
 * only move within its own worker's files, never to the web, `file:`, or another preview.
 */
export function previewNavigationAllowed(input: {
  current: string
  target: string
  fromApp: boolean
}): boolean {
  const from = previewHost(input.current)
  const to = previewHost(input.target)
  if (from === null && to === null) return true
  if (to === null) return false
  if (input.fromApp) return true
  return from === to
}
