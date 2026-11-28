import { mkdirSync, realpathSync, statSync } from 'node:fs'
import { readFile, realpath, rm, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, sep } from 'node:path'
import type {
  PreviewArtifact,
  PreviewFormat,
  WorkerArtifact,
  WorkerReport
} from '../../shared/router.js'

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
  | { ok: false; reason: 'no_folder' | 'missing' | 'outside' | 'format' }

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

  /** Creates a worker's folder before its turn and returns it; null when it cannot have one. */
  ensure(workerId: string): string | null {
    const folder = this.folder(workerId)
    if (!folder) return null
    mkdirSync(folder, { recursive: true })
    return folder
  }

  /**
   * Checks that a preview names a file of its format inside the worker's folder, once
   * symlinks are followed. A relative `ref` is taken under the folder. Synchronous
   * because the report tool answers synchronously; it touches one file.
   */
  check(workerId: string, ref: string, format: PreviewFormat): PreviewCheck {
    const folder = this.folder(workerId)
    if (!folder) return { ok: false, reason: 'no_folder' }
    const written = ref.trim().replace(/^file:\/\//, '')
    const path = isAbsolute(written) ? written : join(folder, written)
    let real: string
    let base: string
    try {
      real = realpathSync(path)
      base = realpathSync(folder)
    } catch {
      return { ok: false, reason: 'missing' }
    }
    if (real === base || !within(real, base)) return { ok: false, reason: 'outside' }
    try {
      if (!statSync(real).isFile()) return { ok: false, reason: 'missing' }
    } catch {
      return { ok: false, reason: 'missing' }
    }
    if (!PREVIEW_EXTENSIONS[format].includes(extname(real).toLowerCase()))
      return { ok: false, reason: 'format' }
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
    const folder = this.folder(workerId)
    if (reason === 'no_folder')
      return `${at}: this task has no artifacts folder, so it cannot report previews. Report the file as a file artifact instead.`
    if (reason === 'format')
      return `${at}: a ${artifact.format} preview must be a ${PREVIEW_EXTENSIONS[artifact.format].join(', ')} file. Fix the format or the file and call report again.`
    if (reason === 'outside')
      return `${at}: a preview must be a file inside your task artifacts folder, ${folder}. Save it there and call report again.`
    return `${at}: ${artifact.ref} does not exist. Save the preview in ${folder} and call report again.`
  }

  /** The URL a checked preview file loads from. */
  url(workerId: string, path: string): string | null {
    const folder = this.folder(workerId)
    if (!folder) return null
    let base: string
    try {
      base = realpathSync(folder)
    } catch {
      return null
    }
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
    const folder = this.folder(workerId)
    if (url.protocol !== `${PREVIEW_SCHEME}:` || !folder || !known(workerId)) return notFound()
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
    const base = await realpath(folder).catch(() => null)
    const real = base ? await realpath(join(base, ...parts)).catch(() => null) : null
    if (!base || !real || !within(real, base) || real === base) return notFound()
    const info = await stat(real).catch(() => null)
    if (!info?.isFile() || info.size > PREVIEW_FILE_BYTES) return notFound()
    const headers = {
      ...COMMON_HEADERS,
      'Content-Type': type,
      'Content-Security-Policy': previewCsp(),
      // Module scripts load with CORS from the sandboxed (opaque) origin.
      'Access-Control-Allow-Origin': '*'
    }
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers })
    const body = await readFile(real).catch(() => null)
    if (!body) return notFound()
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
