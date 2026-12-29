import { z } from 'zod'

/**
 * OpenArtifacts (github.com/Brevilabs/OpenArtifacts) publishes agent-written HTML at a stable
 * link, with versions and comments. Owlto talks to a server the user runs or picked; it has no
 * default server of its own.
 */

/** How Owlto holds the user's credential for their server. */
export type OpenArtifactsMethod = 'device' | 'key'
export type OpenArtifactsFailure =
  /** Someone pressed Deny on the approval page. */
  | 'denied'
  /** The device code ran out before anyone approved it. */
  | 'expired'
  | 'network'
  /** The address does not answer as an OpenArtifacts server. */
  | 'not-a-server'
  /** The server has no browser sign-in configured; a publisher key still works. */
  | 'no-sign-in'
  | 'invalid-key'
  /** The server refused the stored credential, so the user signs in again. */
  | 'revoked'
export type OpenArtifactsAccount =
  | { status: 'signed-out'; failure: OpenArtifactsFailure | null }
  | {
      status: 'pending'
      server: string
      userCode: string
      /** The approval page with the code filled in. */
      verificationUri: string
      expiresAt: string
    }
  | {
      status: 'signed-in'
      server: string
      method: OpenArtifactsMethod
      /** Why a switch to another connection did not happen. */
      failure: OpenArtifactsFailure | null
    }

export const openArtifactsKeySchema = z.string().trim().min(1).max(512)
export const openArtifactsServerSchema = z.string().trim().min(1).max(512)
export const openArtifactsConnectKeySchema = z
  .object({ server: openArtifactsServerSchema, key: openArtifactsKeySchema })
  .strict()

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * The API address as typed: a bare host gets `https://`; plain `http://` is kept only for this
 * machine (a local `wrangler dev`). Path, query, fragment, and a trailing slash go, because the
 * API lives at the host's root. Null when it is not such an address.
 */
export function normalizeOpenArtifactsServer(text: string): string | null {
  const value = text.trim()
  if (!value || value.length > 512 || /\s/.test(value)) return null
  const withScheme = /^[a-z]+:\/\//i.test(value) ? value : `https://${value}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return null
  }
  if (url.username || url.password) return null
  if (url.protocol === 'http:' && !LOOPBACK.has(url.hostname)) return null
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  return url.origin
}
