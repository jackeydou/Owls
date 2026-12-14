import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import type { Session } from 'electron'
import { NOTE_ASSET_SCHEME } from '../../shared/note-directives.js'

/**
 * Note pages may reach the web (their CSP allows https/wss), but never this machine or the
 * local network: a page an agent wrote, or one synced from another device, must not poke at
 * localhost services, a router, or other devices on the LAN. The CSP cannot say that, so the
 * main process checks every web request a note frame makes.
 *
 * A name is resolved first and refused when any address it has is private, which also
 * catches names such as `localtest.me` that point at 127.0.0.1. Chromium resolves the name
 * again on its own, so a name whose DNS answer changes between the two lookups (DNS
 * rebinding) is not covered.
 */

export type ResolveHost = (host: string) => Promise<string[]>

const resolveHost: ResolveHost = async (host) =>
  (await lookup(host, { all: true, verbatim: true })).map((entry) => entry.address)

const ipv4Octets = (address: string): number[] | null => {
  const parts = address.split('.')
  if (parts.length !== 4) return null
  const octets = parts.map(Number)
  return octets.every((n, i) => /^\d{1,3}$/.test(parts[i] ?? '') && n <= 255) ? octets : null
}

const privateIpv4 = ([a = 0, b = 0]: number[]): boolean =>
  a === 0 ||
  a === 10 ||
  a === 127 ||
  (a === 100 && b >= 64 && b <= 127) ||
  (a === 169 && b === 254) ||
  (a === 172 && b >= 16 && b <= 31) ||
  (a === 192 && b === 168) ||
  (a === 198 && (b === 18 || b === 19)) ||
  a >= 224

/** The IPv4 address inside an IPv4-mapped IPv6 address (`::ffff:7f00:1`), if it is one. */
const mappedIpv4 = (address: string): number[] | null => {
  const match = /^::ffff:(.+)$/i.exec(address)
  if (!match?.[1]) return null
  const rest = match[1]
  const dotted = ipv4Octets(rest)
  if (dotted) return dotted
  const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(rest)
  if (!hex?.[1] || !hex[2]) return null
  const high = Number.parseInt(hex[1], 16)
  const low = Number.parseInt(hex[2], 16)
  return [high >> 8, high & 255, low >> 8, low & 255]
}

/**
 * Whether an IP address is this machine, the local network, or otherwise not a public host:
 * loopback, private and link-local ranges, carrier-grade NAT, multicast, unspecified.
 */
export function privateAddress(address: string): boolean {
  const v4 = ipv4Octets(address)
  if (v4) return privateIpv4(v4)
  const lower = address.toLowerCase()
  if (isIP(lower) !== 6) return true
  const mapped = mappedIpv4(lower)
  if (mapped) return privateIpv4(mapped)
  if (lower === '::' || lower === '::1') return true
  // fc00::/7 unique local, fe80::/10 link-local, ff00::/8 multicast.
  return /^(f[cd]|fe[89ab]|ff)/.test(lower)
}

/** Names that never leave this machine or the local network, whatever DNS says. */
const localName = (host: string): boolean =>
  host === 'localhost' ||
  host.endsWith('.localhost') ||
  host.endsWith('.local') ||
  host.endsWith('.internal') ||
  !host.includes('.')

/**
 * Whether a request is https or wss to a public host: what note pages may reach, and what
 * the main process fetches favicons from. Plain http and ws are refused.
 */
export async function publicWebRequestAllowed(
  url: string,
  resolve: ResolveHost = resolveHost
): Promise<boolean> {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'wss:') return false
  const host = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
  if (!host) return false
  if (isIP(host)) return !privateAddress(host)
  if (localName(host)) return false
  try {
    const addresses = await resolve(host)
    return addresses.length > 0 && !addresses.some(privateAddress)
  } catch {
    return false
  }
}

/** The URL of the frame behind a request; a frame that is gone reads as ''. */
const frameUrl = (frame: { url: string } | null | undefined): string => {
  try {
    return frame?.url ?? ''
  } catch {
    return ''
  }
}

/**
 * Checks the web requests of note frames in `session` (`publicWebRequestAllowed`); every other
 * request passes untouched. A session takes one `onBeforeRequest` listener, so this must be
 * the only one on the app window's session.
 */
export function guardNoteNetwork(session: Session, resolve: ResolveHost = resolveHost): void {
  session.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (details, callback) => {
      if (!frameUrl(details.frame).startsWith(`${NOTE_ASSET_SCHEME}:`)) {
        callback({})
        return
      }
      void publicWebRequestAllowed(details.url, resolve).then(
        (allowed) => callback({ cancel: !allowed }),
        () => callback({ cancel: true })
      )
    }
  )
}
