/**
 * General, each device's one conversation, and its channels: the inbox and its latest threads
 * merged in time order. Shared by the desktop and Web UI list and the server CLI.
 */
import type { Router, SessionItem, ThreadItem } from './app.js'

/**
 * Threads the merged list loads besides the inbox, most recent first, and how many more it
 * loads each time the user scrolls near the top.
 */
export const MERGED_PAGE = 10

/** The device's main inbox, as opposed to a channel's. */
export const isMainInbox = (router: Router) => router.inbox && !router.channel

/**
 * Whether a thread is one the user started in the sidebar's Threads section, outside General
 * and channels. A host from before the two thread modes merged that listed only threads has
 * no General (`hostHasGeneral` false), so every thread outside channels is the user's own.
 */
export function isOwnThread(router: Router, hostHasGeneral = true): boolean {
  if (router.inbox || router.channelId) return false
  return router.manual || !hostHasGeneral
}

/** The device's channels, in the order the user created them. */
export function channelsOf(routers: Router[]): Router[] {
  return routers
    .filter((r) => r.inbox && r.channel && !r.archivedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

/**
 * The device's threads the merged list can show besides the inbox: those with anything in
 * them, most recent first. A channel's inbox shows only its own threads, the main inbox
 * only threads outside channels.
 */
function mergeable(routers: Router[], inbox: Router | undefined): Router[] {
  const deviceId = inbox?.deviceId
  const channelId = inbox?.channel ? inbox.id : null
  return routers
    .filter(
      (r) =>
        r.id !== inbox?.id &&
        !r.inbox &&
        !r.manual &&
        r.itemCount > 0 &&
        !r.archivedAt &&
        (r.channelId ?? null) === channelId &&
        (!deviceId || r.deviceId === deviceId)
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
}

/**
 * The device's threads the merged list shows: its inbox and its `limit` latest threads, and
 * whether older ones are left out.
 */
export function mergedThreads(
  routers: Router[],
  inbox: Router | undefined,
  limit: number
): { threads: Router[]; more: boolean } {
  const all = mergeable(routers, inbox)
  const threads = all.slice(0, limit)
  return { threads: inbox ? [inbox, ...threads] : threads, more: all.length > limit }
}

/** A run of one thread's items with nothing from another thread between them. */
export type Segment = {
  key: string
  router: Router
  items: SessionItem[]
  /** When its first item appeared. */
  at: string
  /** True for the thread's last run in the list, where its problems show. */
  last: boolean
}

/**
 * Every thread's items in one list by the time each appeared, cut into runs per thread. An
 * item from before items kept a time takes the time of the one before it, or its thread's
 * start. A `mirror` item repeats words the inbox already shows, so it is left out.
 */
export function mergeThreads(threads: Router[], items: Record<string, ThreadItem[]>): Segment[] {
  const all: { router: Router; item: SessionItem; at: string; order: number }[] = []
  for (const router of threads) {
    let previous = router.createdAt
    for (const entry of items[router.id] ?? []) {
      const at = entry.item.at ?? previous
      previous = at
      if (entry.item.mirror) continue
      all.push({ router, item: entry.item, at, order: all.length })
    }
  }
  all.sort((a, b) => a.at.localeCompare(b.at) || a.order - b.order)
  const segments: Segment[] = []
  for (const { router, item, at } of all) {
    const segment = segments.at(-1)
    if (segment?.router.id === router.id) segment.items.push(item)
    else segments.push({ key: `${router.id}:${item.id}`, router, items: [item], at, last: false })
  }
  const seen = new Set<string>()
  for (let i = segments.length - 1; i >= 0; i--) {
    const segment = segments[i]
    if (seen.has(segment.router.id)) continue
    seen.add(segment.router.id)
    segment.last = true
  }
  return segments
}

/**
 * Which runs start with a divider: a run of another thread than the last one shown. The
 * inbox holds a message only until the message router places it, and its questions, so it
 * never starts with one and does not count as a thread: a message that ends up in the
 * thread already in view shows no divider coming and going.
 */
export function dividers(segments: Segment[]): boolean[] {
  let shown: string | null = null
  return segments.map((segment) => {
    if (segment.router.inbox) return false
    const divider = shown !== null && shown !== segment.router.id
    shown = segment.router.id
    return divider
  })
}

/** The message router's question the user has not answered yet: its item id. */
export function openQuestion(items: ThreadItem[] | undefined): SessionItem | null {
  const list = (items ?? []).map((entry) => entry.item)
  const last = list.findLast((item) => !item.mirror)
  return last?.kind === 'assistant' && last.choices?.length ? last : null
}

/** The start of a thread's latest user message, to name it where no title shows. */
export function threadQuote(items: ThreadItem[] | undefined, limit = 40): string | null {
  const last = items?.findLast((entry) => entry.item.kind === 'user' && entry.item.text.trim())
  if (!last) return null
  const text = last.item.text.replace(/\s+/g, ' ').trim()
  const chars = Array.from(text)
  return chars.length > limit ? `${chars.slice(0, limit).join('')}…` : text
}
