import { type RefObject, useLayoutEffect, useState } from 'react'

/** An element's inner size, kept current; zero until it is in the page. */
export function useSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () =>
      setSize((current) => {
        const { clientWidth: width, clientHeight: height } = element
        return current.width === width && current.height === height ? current : { width, height }
      })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return size
}
