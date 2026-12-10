import { useEffect, useState } from 'react'
import { create } from 'zustand'
import type { MiniappSummary } from '../../../shared/miniapps'
import { useAppStore } from '../app/store'

/** The apps in the Apps folder, as cards that name an app read them. */
export type MiniappListing =
  | { kind: 'loading' }
  /** The mini apps experiment is off, so Owlto refuses to list or open apps. */
  | { kind: 'off' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; apps: MiniappSummary[] }

let reading: Promise<void> | null = null

export const useMiniappListStore = create<{
  listing: MiniappListing
  load(): Promise<void>
}>((set) => ({
  listing: { kind: 'loading' },
  // Many cards may ask at once, such as a thread with several; they share one read.
  load: () => {
    reading ??= window.owlto.miniapps
      .list()
      .then((reply) =>
        set({
          listing: reply.ok
            ? { kind: 'ready', apps: reply.value }
            : reply.error.code === 'request_unavailable'
              ? { kind: 'off' }
              : { kind: 'error', message: reply.error.message }
        })
      )
      .finally(() => {
        reading = null
      })
    return reading
  }
}))

/** The apps, read when the caller mounts and again when apps change or the experiment flips. */
export function useMiniappListing(): MiniappListing {
  const listing = useMiniappListStore((s) => s.listing)
  const load = useMiniappListStore((s) => s.load)
  const enabled = useAppStore((s) => s.settings.experiments.miniapps)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `enabled` is the trigger, not an input.
  useEffect(() => {
    void load()
    return window.owlto.miniapps.onChanged(() => void load())
  }, [load, enabled])
  return listing
}

/**
 * Opening an app from a card or a report: builds it and opens its window or panel. A failed
 * build keeps its log (or `buildFailed` when esbuild printed none), for the caller to show
 * until the next try.
 */
export function useMiniappOpen(appId: string, buildFailed: string) {
  const [failure, setFailure] = useState<string | null>(null)
  const open = async (): Promise<'done' | 'quiet'> => {
    setFailure(null)
    const reply = await window.owlto.miniapps.open(appId)
    if (!reply.ok) setFailure(reply.error.message)
    else if (!reply.value.opened) setFailure(reply.value.build.log || buildFailed)
    // The window itself is the result; a failure shows its reason instead.
    return reply.ok && reply.value.opened ? 'done' : 'quiet'
  }
  return { failure, open }
}
