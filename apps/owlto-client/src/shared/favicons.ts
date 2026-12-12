/**
 * Site icons for web links in messages. The renderer shows `owlto-favicon://<host>/` as an
 * image; the main process finds the icon the site declares, caches it per host, and answers
 * 404 when the site has none, so the link keeps its globe icon.
 */
export const FAVICON_SCHEME = 'owlto-favicon'

/** The host a favicon is fetched for, or null for links that get no site icon. */
export function faviconHost(href: string): string | null {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  // Public DNS names only: no IP literals, no single-label or local names.
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || host.length > 253) return null
  if (/^[0-9.]+$/.test(host) || /\.(local|localhost|internal)$/.test(host)) return null
  return host
}

export function faviconUrl(host: string): string {
  return `${FAVICON_SCHEME}://${host}/`
}
