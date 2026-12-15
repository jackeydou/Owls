import { existsSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { AgentProvider } from '../../shared/agents.js'
import type { BrowserAction, BrowserAsk } from '../../shared/browser-panel.js'
import type { CdpParams } from './cdp-gate.js'

/** How a hand-off ended. */
export type HandoffStatus = 'done' | 'closed' | 'timeout'
export type HandoffResult = { status: HandoffStatus; url: string } | { status: 'no-tab'; url: null }

/** What a worker's tab waits on the user for, so Owlto can tell them when they look away. */
export type BrowserNeed = { tabId: string; kind: 'handoff' | BrowserAsk['kind']; text: string }

export type BrowserOwnerInfo = { provider: AgentProvider; title: string }

/** "Always allow" is saved as a site rule before the ask settles, so here it reads as allow. */
export type AskAnswer = 'allow' | 'block'

export type DownloadsReport = {
  /** Files that finished since the last report, as full paths. */
  done: string[]
  /** File names still downloading. */
  pending: string[]
}

/** The folder a worker's downloads go to, under the downloads root. */
export function workerDownloadsDir(root: string, key: string): string {
  return join(root, key.replace(/[^\w.-]/g, '_'))
}

/** `name` in `dir`, numbered like `report (2).pdf` when that name is taken. */
export function uniqueDownloadPath(dir: string, name: string): string {
  const safe = basename(name).replace(/^\.+/, '') || 'download'
  const ext = extname(safe)
  const stem = safe.slice(0, safe.length - ext.length)
  let path = join(dir, safe)
  for (let n = 2; existsSync(path); n++) path = join(dir, `${stem} (${n})${ext}`)
  return path
}

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'about:', 'data:', 'blob:'])

/** Pages a browser tab may open: no `file:`, `chrome:` or app schemes. */
export function safeBrowserUrl(url: string): boolean {
  try {
    return ALLOWED_PROTOCOLS.has(new URL(url).protocol)
  } catch {
    return false
  }
}

/** What the user typed in the address field: a URL, a host, or words to search for. */
export function normalizeUrl(input: string): string {
  const text = input.trim()
  if (/^(https?|about|data):/i.test(text)) return text
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(text)) return `http://${text}`
  if (/^[^\s/]+\.[^\s/]{2,}(\/.*)?$/.test(text)) return `https://${text}`
  return `https://www.google.com/search?q=${encodeURIComponent(text)}`
}

/** What a CDP command tells the panel the agent is doing, if anything. */
export function actionFor(method: string, params: CdpParams): BrowserAction | null {
  if (method === 'Page.navigate' && typeof params?.url === 'string') {
    try {
      return { kind: 'open', host: new URL(params.url).host }
    } catch {
      return null
    }
  }
  if (method === 'Input.dispatchMouseEvent' && params?.type === 'mousePressed')
    return { kind: 'click' }
  if (method === 'Input.insertText' || method === 'Input.dispatchKeyEvent') return { kind: 'type' }
  return null
}

export function sameAction(a: BrowserAction | null, b: BrowserAction): boolean {
  if (!a || a.kind !== b.kind) return false
  return a.kind !== 'open' || (b.kind === 'open' && a.host === b.host)
}
