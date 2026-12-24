import { FILE_REFS_CHECK_LIMIT, type FileBase } from '@owlto/sdk/shared/file-preview'
import { useEffect, useSyncExternalStore } from 'react'
import { backendFor } from '../remote/backend'
import { useViewingStore } from '../remote/viewing'

/**
 * A reference that did not open is asked about again after this long, since an agent may
 * write the file later. One that opened stays a link.
 */
const MISS_RETRY_MS = 15_000

/** null while the check runs. */
type Entry = { opens: boolean | null; at: number }

const entries = new Map<string, Entry>()
/** References waiting for the next batch, by device and base. */
const queued = new Map<string, { device: string | null; base: FileBase; refs: Set<string> }>()
const listeners = new Set<() => void>()
let flushing: ReturnType<typeof setTimeout> | null = null

const groupKey = (device: string | null, base: FileBase) =>
  `${device ?? ''}\n${JSON.stringify(base)}`
const entryKey = (group: string, ref: string) => `${group}\n${ref}`

function notify() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function settle(group: string, refs: readonly string[], opens: readonly boolean[]) {
  const at = Date.now()
  refs.forEach((ref, index) => {
    entries.set(entryKey(group, ref), { opens: opens[index] ?? false, at })
  })
  notify()
}

async function checkGroup(group: string, device: string | null, base: FileBase, refs: string[]) {
  for (let start = 0; start < refs.length; start += FILE_REFS_CHECK_LIMIT) {
    const chunk = refs.slice(start, start + FILE_REFS_CHECK_LIMIT)
    const reply = await backendFor(device)
      .checkFileRefs({ refs: chunk, base })
      .catch(() => null)
    // A device on an older version cannot check: its links show as they did before.
    settle(group, chunk, reply?.ok ? reply.value : chunk.map(() => true))
  }
}

function flush() {
  flushing = null
  const groups = [...queued.entries()]
  queued.clear()
  for (const [group, { device, base, refs }] of groups)
    void checkGroup(group, device, base, [...refs].sort())
}

/** Asks about a reference in the next batch unless its answer is known or on the way. */
function request(device: string | null, base: FileBase, ref: string) {
  const group = groupKey(device, base)
  const key = entryKey(group, ref)
  const entry = entries.get(key)
  if (entry && (entry.opens !== false || Date.now() - entry.at < MISS_RETRY_MS)) return
  entries.set(key, { opens: entry?.opens ?? null, at: entry?.at ?? 0 })
  const waiting = queued.get(group) ?? { device, base, refs: new Set<string>() }
  waiting.refs.add(ref)
  queued.set(group, waiting)
  // One batch for all the references a message renders at once.
  if (flushing === null) flushing = setTimeout(flush, 0)
}

/**
 * Whether the file viewer would open what a reference in a message names: true or false
 * once checked, null until then. `ref` null asks nothing.
 */
export function useFileRefOpens(ref: string | null, base: FileBase): boolean | null {
  const device = useViewingStore((s) => s.deviceId)
  const group = groupKey(device, base)
  const opens = useSyncExternalStore(subscribe, () =>
    ref === null ? null : (entries.get(entryKey(group, ref))?.opens ?? null)
  )
  // On every render, so a miss is asked again once it is stale, e.g. as a message streams in.
  useEffect(() => {
    if (ref !== null) request(device, base, ref)
  })
  return opens
}
