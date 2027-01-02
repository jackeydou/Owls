import { useSyncExternalStore } from 'react'

const query = matchMedia('(prefers-reduced-motion: reduce)')
const subscribe = (listener: () => void) => {
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}
/** Whether the user asked for less motion; follows the setting while the page is open. */
export const useCalm = (): boolean => useSyncExternalStore(subscribe, () => query.matches)
