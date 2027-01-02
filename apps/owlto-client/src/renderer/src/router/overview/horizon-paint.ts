import type { Grain } from './dune'

const FALL_MS = 620
const GLOW_MS = 1100

export type HorizonFrame = {
  width: number
  height: number
  /** Distance of the ground line from the top. */
  ground: number
  ratio: number
  grains: readonly Grain[]
  colors: ReadonlyMap<string, string>
  ink: string
  dark: boolean
  /** Grains of this project alone keep their color. */
  project: string | null
  /** The stretch under the pointer: its edges, and its whole days ago. */
  hot: { left: number; right: number; newest: number; oldest: number } | null
  /** Oldest whole day on screen, so grains fade with age. */
  span: number
  /** When each grain that just finished starts to fall. */
  falling: Map<string, number>
}

function grain(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath()
  g.arc(x, y, r, 0, Math.PI * 2)
  g.fill()
}
const strength = (day: number, span: number, dark: boolean) => {
  const age = Math.sqrt(Math.min(1, day / span))
  return dark ? 0.95 - age * 0.5 : 0.88 - age * 0.44
}

/**
 * Paints the heap once into its own canvas. Thousands of grains then cost one image copy a
 * frame; only what moves is drawn again.
 */
export function paintHeap(frame: HorizonFrame): HTMLCanvasElement {
  const layer = document.createElement('canvas')
  layer.width = Math.max(1, Math.round(frame.width * frame.ratio))
  layer.height = Math.max(1, Math.round(frame.height * frame.ratio))
  const g = layer.getContext('2d')
  if (!g) return layer
  g.scale(frame.ratio, frame.ratio)
  for (const item of frame.grains) {
    if (frame.falling.has(item.id)) continue
    g.fillStyle = frame.colors.get(item.project) ?? frame.ink
    g.globalAlpha =
      strength(item.day, frame.span, frame.dark) *
      (frame.project && item.project !== frame.project ? 0.14 : 1)
    grain(g, item.x, frame.ground - item.y, item.r)
  }
  return layer
}

/** Draws one frame. Returns whether a grain landed, so the heap must be painted again. */
export function paintFrame(
  g: CanvasRenderingContext2D,
  heap: HTMLCanvasElement,
  frame: HorizonFrame,
  now: number,
  calm: boolean
): boolean {
  const { width, height, ground, hot } = frame
  g.setTransform(frame.ratio, 0, 0, frame.ratio, 0, 0)
  g.globalAlpha = 1
  g.clearRect(0, 0, width, height)
  g.globalAlpha = hot ? 0.5 : 1
  g.drawImage(heap, 0, 0, width, height)
  if (!calm) {
    // A slow band of shade drifts through the heap, so the light on it seems to move.
    g.globalCompositeOperation = 'destination-out'
    g.globalAlpha = 1
    const shade = g.createLinearGradient(0, 0, width, 0)
    const drift = now / 2600
    for (let i = 0; i <= 12; i++)
      shade.addColorStop(
        i / 12,
        `rgb(0 0 0 / ${(0.13 + 0.13 * Math.sin(i * 1.35 - drift)).toFixed(3)})`
      )
    g.fillStyle = shade
    g.fillRect(0, 0, width, height)
    g.globalCompositeOperation = 'source-over'
  }
  if (hot) {
    const beam = g.createLinearGradient(0, 0, 0, ground)
    beam.addColorStop(0, 'transparent')
    beam.addColorStop(1, frame.ink)
    g.globalAlpha = 0.09
    g.fillStyle = beam
    g.fillRect(hot.left, 0, hot.right - hot.left, ground)
    for (const item of frame.grains) {
      if (item.day < hot.newest || item.day > hot.oldest || frame.falling.has(item.id)) continue
      g.fillStyle = frame.colors.get(item.project) ?? frame.ink
      g.globalAlpha = frame.project && item.project !== frame.project ? 0.14 : 1
      grain(g, item.x, ground - item.y * 1.06 - 1, item.r * 1.1)
    }
  }
  let landed = false
  if (frame.falling.size)
    for (const item of frame.grains) {
      const from = frame.falling.get(item.id)
      if (from === undefined || now < from) continue
      const progress = Math.min(1, (now - from) / FALL_MS)
      const glow = Math.min(1, (now - from) / (FALL_MS + GLOW_MS))
      const y = (ground - item.y) * (1 - (1 - progress) ** 3)
      const color = frame.colors.get(item.project) ?? frame.ink
      g.fillStyle = color
      g.globalAlpha = 0.22 * (1 - glow)
      grain(g, item.x, y, item.r * 4)
      g.globalAlpha = 1
      grain(g, item.x, y, item.r * (1 + 0.5 * (1 - glow)))
      if (glow === 1) {
        frame.falling.delete(item.id)
        landed = true
      }
    }
  g.globalAlpha = 0.14
  g.fillStyle = frame.ink
  g.fillRect(0, ground + 2, width, 1)
  g.globalAlpha = 1
  return landed
}
