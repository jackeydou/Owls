import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Opens one thing at a time. Another device's thread takes a moment to arrive, so the clicked
 * task stays marked until the window has moved there.
 */
export function useOpening(): {
  opening: string | null
  open: (id: string, work: () => Promise<void>) => void
} {
  const [opening, setOpening] = useState<string | null>(null)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const open = useCallback((id: string, work: () => Promise<void>) => {
    setOpening(id)
    void work().finally(() => {
      if (live.current) setOpening((current) => (current === id ? null : current))
    })
  }, [])
  return { opening, open }
}
