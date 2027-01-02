import { EASE_OUT } from '../motion'

/** How long the light of a finished task takes to reach the top of the ground below. */
export const FLIGHT_MS = 760
/** A task that left longer ago than this did not leave because it finished just now. */
const FRESH_MS = 2_000

const departures = new Map<string, { x: number; y: number; at: number }>()

/** Remembers where a task stood when it left the page, for the light that may fly from there. */
export function noteDeparture(id: string, box: DOMRect): void {
  const at = performance.now()
  for (const [key, spot] of departures) if (at - spot.at > FRESH_MS) departures.delete(key)
  departures.set(id, { x: box.x + Math.min(34, box.width / 2), y: box.y + box.height / 2, at })
}

/** Sends a light from where a finished task stood to where its grain falls. */
export function flyFrom(
  id: string,
  to: { x: number; y: number },
  color: string,
  layer: HTMLElement
): void {
  const from = departures.get(id)
  departures.delete(id)
  if (!from || performance.now() - from.at > FRESH_MS) return
  const light = document.createElement('i')
  light.style.setProperty('--owl-c', color)
  const box = layer.getBoundingClientRect()
  const place = (x: number, y: number, scale: number) =>
    `translate(${x - box.x}px, ${y - box.y}px) scale(${scale})`
  layer.append(light)
  const flight = light.animate(
    [
      { transform: place(from.x, from.y, 1.6), opacity: 0 },
      { opacity: 1, offset: 0.2 },
      { transform: place(to.x, to.y, 0.7), opacity: 1 }
    ],
    { duration: FLIGHT_MS, easing: EASE_OUT, fill: 'forwards' }
  )
  const clear = () => light.remove()
  flight.finished.then(clear, clear)
}
