import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

const LINK_TTL_MS = 10 * 60 * 1000
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
export const SESSION_COOKIE = 'owlto_session'

const sessionsSchema = z.array(z.object({ hash: z.string(), expiresAt: z.number() }))

const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const token = () => randomBytes(32).toString('base64url')

/**
 * Web UI sign-in. `owlto web link` mints a one-time link; opening it trades the link for
 * a session cookie. Only hashes of sessions are kept on disk, so the file grants nothing.
 */
export class WebAuth {
  private readonly links = new Map<string, number>()
  private sessions: Array<{ hash: string; expiresAt: number }>
  private readonly file: string

  constructor(dataRoot: string) {
    this.file = join(dataRoot, 'web-sessions.json')
    this.sessions = existsSync(this.file)
      ? sessionsSchema.catch([]).parse(JSON.parse(readFileSync(this.file, 'utf8')))
      : []
    this.prune()
  }

  /** A token for `/login?token=…`, good once, for ten minutes. */
  mintLink(): string {
    const value = token()
    this.links.set(hash(value), Date.now() + LINK_TTL_MS)
    return value
  }

  /** Spends a link token; returns a new session token, or null. */
  redeem(link: string): { session: string; maxAgeSeconds: number } | null {
    const key = hash(link)
    const expiresAt = this.links.get(key)
    this.links.delete(key)
    if (!expiresAt || expiresAt < Date.now()) return null
    const session = token()
    this.sessions.push({ hash: hash(session), expiresAt: Date.now() + SESSION_TTL_MS })
    this.save()
    return { session, maxAgeSeconds: SESSION_TTL_MS / 1000 }
  }

  valid(session: string | null): boolean {
    if (!session) return false
    const wanted = Buffer.from(hash(session), 'hex')
    const now = Date.now()
    return this.sessions.some(
      (entry) => entry.expiresAt > now && timingSafeEqual(Buffer.from(entry.hash, 'hex'), wanted)
    )
  }

  /** Signs out every browser. */
  revokeAll(): number {
    const count = this.sessions.length
    this.sessions = []
    this.save()
    return count
  }

  private prune(): void {
    const now = Date.now()
    this.sessions = this.sessions.filter((entry) => entry.expiresAt > now)
  }

  private save(): void {
    this.prune()
    writeFileSync(this.file, JSON.stringify(this.sessions), { mode: 0o600 })
  }
}

export function readCookie(header: string | undefined, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=') || null
  }
  return null
}
