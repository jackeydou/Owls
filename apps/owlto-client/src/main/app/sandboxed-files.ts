import { extname, join } from 'node:path'
import { MINIAPP_SCHEME } from '../../shared/miniapps.js'
import { NOTE_ASSET_SCHEME } from '../../shared/note-directives.js'
import { openContained, readOpened } from './contained-file.js'

/**
 * Serving files into sandboxed frames: task previews (`owlto-preview://`), note assets
 * (`owlto-note-asset://`), and mini apps (`owlto-miniapp://`). All answer only GET/HEAD for
 * files inside one trusted folder, by known extension, under the same policy. See
 * docs/TASK_PREVIEWS.md.
 */

/** The custom schemes whose pages run in sandboxed frames. */
export const PREVIEW_SCHEME = 'owlto-preview'
export const SANDBOXED_SCHEMES = [PREVIEW_SCHEME, NOTE_ASSET_SCHEME, MINIAPP_SCHEME] as const

/** What the sandboxed schemes serve, by extension; anything else is refused. */
export const SANDBOXED_CONTENT_TYPES: Readonly<Record<string, string>> = {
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

const COMMON_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
}

/**
 * The policy a sandboxed response carries. Offline (task previews) it loads only the page's
 * own files, inline code, and data/blob URLs. With `network` (note pages) it may also load
 * and fetch https/wss URLs; the main process still refuses this machine and the local
 * network (`sandboxed-network.ts`). Either way it cannot submit forms, frame other pages,
 * start workers, or run with the page's origin (the `sandbox` directive, matching the
 * iframe's).
 *
 * `'self'` is the page's own `<scheme>://<host>` origin, which Chromium keeps for a
 * sandboxed document. A host source naming that URL does not work: Chromium 156
 * (Electron 45) matches no host source on a custom scheme, so every subresource failed.
 */
export function sandboxedCsp(
  options: {
    network?: boolean
    /** HTTPS hosts the page may fetch from and load images from, when `network` is off. */
    hosts?: readonly string[]
  } = {}
): string {
  const self = "'self'"
  const web = options.network ? ' https:' : ''
  const hosts = options.network ? [] : (options.hosts ?? []).map((host) => `https://${host}`)
  const listed = hosts.length ? ` ${hosts.join(' ')}` : ''
  const connect = options.network
    ? 'connect-src https: wss:'
    : hosts.length
      ? `connect-src ${hosts.join(' ')}`
      : "connect-src 'none'"
  return [
    "default-src 'none'",
    `script-src ${self} 'unsafe-inline'${web}`,
    `style-src ${self} 'unsafe-inline'${web}`,
    `img-src ${self} data: blob:${web}${listed}`,
    `font-src ${self} data:${web}`,
    `media-src ${self} data: blob:${web}`,
    connect,
    "frame-src 'none'",
    "worker-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    'sandbox allow-scripts'
  ].join('; ')
}

export const sandboxedNotFound = () =>
  new Response('Not found', { status: 404, headers: COMMON_HEADERS })

/** A sandboxed request read down to its host and path segments, or null to answer 404. */
export function sandboxedRequest(
  request: { url: string; method: string },
  scheme: string
): { host: string; parts: string[]; type: string } | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null
  let url: URL
  try {
    url = new URL(request.url)
  } catch {
    return null
  }
  if (url.protocol !== `${scheme}:`) return null
  let parts: string[]
  try {
    parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return null
  }
  if (!parts.length || parts.some((p) => p === '.' || p === '..' || /[\\/\0]/.test(p))) return null
  const type = SANDBOXED_CONTENT_TYPES[extname(parts.at(-1) ?? '').toLowerCase()]
  if (!type) return null
  return { host: url.hostname, parts, type }
}

/**
 * Answers with one file inside `base`, read whole through `openContained`, or 404. `limit`
 * caps the bytes read; `page` may change an HTML page's bytes before they are served;
 * `csp` is the policy it carries (offline `sandboxedCsp()` by default).
 */
export async function serveSandboxedFile(input: {
  base: string
  parts: string[]
  type: string
  method: string
  limit: number
  page?: (html: Buffer) => Buffer
  csp?: string
}): Promise<Response> {
  const opened = await openContained(join(input.base, ...input.parts), input.base)
  if (!opened.ok) return sandboxedNotFound()
  const file = opened.value
  let body: Buffer
  try {
    if (file.size > input.limit) return sandboxedNotFound()
    const read = await readOpened(file, file.size)
    // Only a whole file is served; one that shrank mid-read is not passed off as complete.
    if (!read.complete) return sandboxedNotFound()
    body = read.data
  } catch {
    return sandboxedNotFound()
  } finally {
    await file.handle.close().catch(() => {})
  }
  if (input.page && input.type.startsWith('text/html')) body = input.page(body)
  const headers = {
    ...COMMON_HEADERS,
    'Content-Type': input.type,
    'Content-Security-Policy': input.csp ?? sandboxedCsp(),
    // Module scripts load with CORS from the sandboxed (opaque) origin.
    'Access-Control-Allow-Origin': '*'
  }
  if (input.method === 'HEAD') return new Response(null, { status: 200, headers })
  return new Response(new Uint8Array(body), { status: 200, headers })
}

/** A sandboxed page's `<scheme>://<host>`, or null for any other URL. */
const sandboxedOrigin = (url: string): string | null => {
  try {
    const parsed = new URL(url)
    const scheme = parsed.protocol.slice(0, -1)
    return (SANDBOXED_SCHEMES as readonly string[]).includes(scheme)
      ? `${scheme}://${parsed.hostname}`
      : null
  } catch {
    return null
  }
}

/**
 * Whether a subframe may go from `current` to `target`. Frames that never show a sandboxed
 * page are left alone. The app's own page may point a frame at any sandboxed page; a
 * sandboxed page may only move within its own host (one worker's previews, one note's
 * assets), never to the web, `file:`, or another host or scheme.
 */
export function sandboxedNavigationAllowed(input: {
  current: string
  target: string
  fromApp: boolean
}): boolean {
  const from = sandboxedOrigin(input.current)
  const to = sandboxedOrigin(input.target)
  if (from === null && to === null) return true
  if (to === null) return false
  if (input.fromApp) return true
  return from === to
}
