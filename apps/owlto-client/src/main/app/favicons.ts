import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { FAVICON_SCHEME, faviconHost } from '../../shared/favicons.js'
import { publicWebRequestAllowed, type ResolveHost } from './sandboxed-network.js'

/**
 * Site icons for web links in messages, served as `owlto-favicon://<host>/`.
 *
 * For a host, the site's home page is read for the icons it declares (`<link rel="icon">`,
 * then `apple-touch-icon`), falling back to `/favicon.ico`. Only https requests to public
 * hosts are made, redirects included, and no cookies are sent. Found icons and misses are
 * cached on disk per host, so a host is fetched at most once per cache period.
 */

/** One plain GET without following redirects; `body` stops at `maxBytes` (`truncated`). */
export type FaviconGet = (
  url: string,
  options: { accept: string; maxBytes: number; timeoutMs: number }
) => Promise<{
  status: number
  location: string | null
  contentType: string
  body: Buffer
  truncated: boolean
}>

export type FaviconCandidate = { href: string; score: number }

type CacheEntry = { fetchedAt: number; contentType: string | null }

const HIT_TTL_MS = 7 * 24 * 60 * 60 * 1000
const MISS_TTL_MS = 24 * 60 * 60 * 1000
const PAGE_MAX_BYTES = 512 * 1024
const ICON_MAX_BYTES = 256 * 1024
const TIMEOUT_MS = 8000
const MAX_REDIRECTS = 4
const MAX_CANDIDATES = 3

const ATTRIBUTE = /([a-zA-Z_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g

function attributes(tag: string): Map<string, string> {
  const values = new Map<string, string>()
  for (const match of tag.matchAll(ATTRIBUTE)) {
    const name = match[1]?.toLowerCase()
    if (name && !values.has(name)) values.set(name, match[2] ?? match[3] ?? match[4] ?? '')
  }
  return values
}

/** How close a declared icon is to the ~16-32px it is drawn at; higher is better. */
function iconScore(rel: string[], type: string, sizes: string, href: string): number {
  if (rel.includes('mask-icon')) return -1
  const svg = type.includes('svg') || /\.svg(?:[?#]|$)/i.test(href)
  if (rel.includes('icon')) {
    if (svg || sizes.toLowerCase() === 'any') return 90
    const sides = [...sizes.matchAll(/(\d+)x\d+/gi)].map((m) => Number(m[1]))
    if (sides.length === 0) return 70
    // Prefer the smallest size that is still sharp at 2x; fall back to the largest.
    const sharp = sides.filter((side) => side >= 32).sort((a, b) => a - b)[0]
    if (sharp !== undefined) return 85 - Math.min(sharp, 512) / 64
    return 60 + Math.max(...sides) / 16
  }
  if (rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed')) return 40
  return -1
}

/**
 * The icons a page declares, best first, as absolute https URLs. `pageUrl` resolves
 * relative hrefs (and a `<base href>`). Ties keep page order.
 */
export function faviconCandidates(html: string, pageUrl: string): string[] {
  let base = pageUrl
  const baseTag = /<base\b[^>]*>/i.exec(html)
  const baseHref = baseTag ? attributes(baseTag[0]).get('href') : undefined
  if (baseHref) {
    try {
      base = new URL(baseHref, pageUrl).href
    } catch {
      // Keep the page URL.
    }
  }
  const found: FaviconCandidate[] = []
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attributes(match[0])
    const rel = (attrs.get('rel') ?? '').toLowerCase().split(/\s+/).filter(Boolean)
    const href = attrs.get('href')?.trim()
    if (!href) continue
    const score = iconScore(
      rel,
      (attrs.get('type') ?? '').toLowerCase(),
      attrs.get('sizes') ?? '',
      href
    )
    if (score < 0) continue
    let absolute: URL
    try {
      absolute = new URL(href, base)
    } catch {
      continue
    }
    if (absolute.protocol === 'http:') absolute.protocol = 'https:'
    if (absolute.protocol !== 'https:') continue
    if (!found.some((entry) => entry.href === absolute.href))
      found.push({ href: absolute.href, score })
  }
  return found
    .map((entry, index) => ({ ...entry, index }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.href)
}

/** The image type to serve, or null when the bytes are not an icon (an HTML error page). */
export function iconContentType(contentType: string, url: string, body: Buffer): string | null {
  if (body.length === 0) return null
  const type = contentType.split(';')[0]?.trim().toLowerCase() ?? ''
  const head = body.subarray(0, 256).toString('utf8').trimStart().toLowerCase()
  const svg =
    type === 'image/svg+xml' ||
    head.startsWith('<svg') ||
    (head.startsWith('<?xml') && head.includes('<svg'))
  if (svg) return 'image/svg+xml'
  if (head.startsWith('<')) return null
  if (type.startsWith('image/')) return type
  // Plenty of servers send .ico files as octet-stream or text/plain.
  if (/\.ico(?:[?#]|$)/i.test(url) || (body[0] === 0 && body[1] === 0 && body[2] === 1))
    return 'image/x-icon'
  if (body[0] === 0x89 && body.subarray(1, 4).toString('latin1') === 'PNG') return 'image/png'
  return null
}

export class FaviconService {
  private readonly pending = new Map<string, Promise<CacheEntry>>()

  constructor(
    private readonly options: {
      dir: string
      get: FaviconGet
      resolve?: ResolveHost
      now?: () => number
    }
  ) {}

  /** Answers an `owlto-favicon://<host>/` request: the icon, or 404 when there is none. */
  async serve(request: Request): Promise<Response> {
    let host: string | null = null
    try {
      const url = new URL(request.url)
      if (url.protocol === `${FAVICON_SCHEME}:`) host = faviconHost(`https://${url.hostname}/`)
    } catch {
      host = null
    }
    if (!host) return new Response(null, { status: 404 })
    const entry = await this.entry(host)
    if (!entry.contentType) return new Response(null, { status: 404 })
    try {
      const body = await readFile(this.iconPath(host))
      return new Response(new Uint8Array(body), {
        headers: {
          'content-type': entry.contentType,
          'cache-control': 'max-age=86400',
          'x-content-type-options': 'nosniff'
        }
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  }

  /** The cached result for `host`, fetching it once when missing or stale. */
  entry(host: string): Promise<CacheEntry> {
    const running = this.pending.get(host)
    if (running) return running
    const next = this.load(host).finally(() => this.pending.delete(host))
    this.pending.set(host, next)
    return next
  }

  private now(): number {
    return this.options.now?.() ?? Date.now()
  }

  private iconPath(host: string): string {
    return join(this.options.dir, `${host}.icon`)
  }

  private metaPath(host: string): string {
    return join(this.options.dir, `${host}.json`)
  }

  private async load(host: string): Promise<CacheEntry> {
    const cached = await this.readMeta(host)
    if (cached) {
      const ttl = cached.contentType ? HIT_TTL_MS : MISS_TTL_MS
      if (this.now() - cached.fetchedAt < ttl) return cached
    }
    let icon: { contentType: string; body: Buffer } | null = null
    try {
      icon = await this.find(host)
    } catch {
      icon = null
    }
    // A failed refresh keeps a previously found icon rather than dropping it.
    if (!icon && cached?.contentType) return cached
    const entry: CacheEntry = { fetchedAt: this.now(), contentType: icon?.contentType ?? null }
    await this.write(host, entry, icon?.body ?? null)
    return entry
  }

  private async readMeta(host: string): Promise<CacheEntry | null> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.metaPath(host), 'utf8'))
      if (!parsed || typeof parsed !== 'object') return null
      const { fetchedAt, contentType } = parsed as Record<string, unknown>
      if (typeof fetchedAt !== 'number') return null
      if (contentType !== null && typeof contentType !== 'string') return null
      return { fetchedAt, contentType }
    } catch {
      return null
    }
  }

  private async write(host: string, entry: CacheEntry, body: Buffer | null): Promise<void> {
    try {
      await mkdir(this.options.dir, { recursive: true })
      if (body) {
        const temp = `${this.iconPath(host)}.tmp`
        await writeFile(temp, body)
        await rename(temp, this.iconPath(host))
      } else {
        await rm(this.iconPath(host), { force: true })
      }
      await writeFile(this.metaPath(host), JSON.stringify(entry))
    } catch (error) {
      console.warn('[favicons] could not cache an icon:', (error as Error).message)
    }
  }

  private async find(host: string): Promise<{ contentType: string; body: Buffer } | null> {
    const page = await this.fetch(`https://${host}/`, 'text/html', PAGE_MAX_BYTES)
    const candidates =
      page && page.status >= 200 && page.status < 300 && page.contentType.includes('html')
        ? faviconCandidates(page.body.toString('utf8'), page.url)
        : []
    const fallback = new URL('/favicon.ico', page?.url ?? `https://${host}/`).href
    const tried = new Set<string>()
    for (const url of [...candidates.slice(0, MAX_CANDIDATES), fallback]) {
      if (tried.has(url)) continue
      tried.add(url)
      const response = await this.fetch(url, 'image/*', ICON_MAX_BYTES).catch(() => null)
      if (!response || response.truncated || response.status < 200 || response.status >= 300)
        continue
      const contentType = iconContentType(response.contentType, response.url, response.body)
      if (contentType) return { contentType, body: response.body }
    }
    return null
  }

  /** GET `url`, following redirects only to public https hosts. */
  private async fetch(
    url: string,
    accept: string,
    maxBytes: number
  ): Promise<{
    status: number
    url: string
    contentType: string
    body: Buffer
    truncated: boolean
  } | null> {
    let current = url
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!(await publicWebRequestAllowed(current, this.options.resolve))) return null
      const response = await this.options.get(current, { accept, maxBytes, timeoutMs: TIMEOUT_MS })
      if (response.status >= 300 && response.status < 400 && response.location) {
        current = new URL(response.location, current).href
        continue
      }
      return { ...response, url: current }
    }
    return null
  }
}
