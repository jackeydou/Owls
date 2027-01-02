import { useSyncExternalStore } from 'react'

let version = 0
const listeners = new Set<() => void>()
let observer: MutationObserver | null = null

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (!observer) {
    observer = new MutationObserver(() => {
      version++
      for (const notify of listeners) notify()
    })
    observer.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-skin'] })
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size) return
    observer?.disconnect()
    observer = null
  }
}
/** Changes with the theme or skin, so a canvas reads its colors again. */
export const useThemeVersion = (): number => useSyncExternalStore(subscribe, () => version)

/** CSS colors as a canvas can use them: resolved variables, for the theme shown now. */
export function resolveColors(host: HTMLElement, colors: readonly string[]): string[] {
  const probe = document.createElement('i')
  probe.hidden = true
  host.append(probe)
  const resolved = colors.map((color) => {
    probe.style.color = color
    return getComputedStyle(probe).color
  })
  probe.remove()
  return resolved
}
