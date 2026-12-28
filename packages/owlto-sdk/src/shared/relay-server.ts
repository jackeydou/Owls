import { z } from 'zod'

/**
 * A relay someone deployed themselves (`packages/owlto-relay`), as `/v1/info` described it
 * when the user picked it. Saved in settings; null uses the Owlto relay.
 */
export const relayServerSchema = z.object({
  url: z.string().max(512),
  /** The deployment's `RELAY_NAME`; null shows its host name. */
  name: z.string().max(80).nullable(),
  /** Whether hosts sign in before they may use it. */
  accounts: z.boolean(),
  /** Whether it can send push notifications to phones. */
  push: z.boolean()
})
export type RelayServer = z.infer<typeof relayServerSchema>
/**
 * The relay address as typed: `wss://` and `ws://` stay, `https://` and `http://` become
 * them, a bare host gets `wss://`. Query, fragment, and a trailing slash go. Null when it is
 * not an address.
 */
export function normalizeRelayUrl(text: string): string | null {
  const value = text.trim()
  if (!value || value.length > 512 || /\s/.test(value)) return null
  const withScheme = /^[a-z]+:\/\//i.test(value) ? value : `wss://${value}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return null
  }
  const scheme = { 'wss:': 'wss:', 'https:': 'wss:', 'ws:': 'ws:', 'http:': 'ws:' }[url.protocol]
  if (!scheme || !url.hostname || url.username || url.password) return null
  const path = url.pathname.replace(/\/+$/, '')
  return `${scheme}//${url.host}${path}`
}
/** The name a relay goes by in the apps: its own name, or its host name. */
export function relayLabel(server: { url: string; name: string | null }): string {
  if (server.name) return server.name
  try {
    return new URL(server.url).host
  } catch {
    return server.url
  }
}
export const relayServerInputSchema = z.string().max(512).nullable()
