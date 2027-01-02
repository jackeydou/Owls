/**
 * The small window beside a running task. It draws the kind of work the agent's latest line
 * says it is doing: running commands, editing files, or writing. Nothing in it is content.
 */
export type SceneKind = 'command' | 'files' | 'text' | 'thinking' | 'queued'
export type Scene = { kind: SceneKind; hue: string; ink: string; seed: number }

const noise = (n: number) => (Math.abs(Math.sin(n * 12.9898) * 43758.5453) % 1) as number
const UNIT = 3.6

function bar(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  if (w <= 0) return
  g.beginPath()
  g.roundRect(x, y, w, h, h / 2)
  g.fill()
}

/** Lines of code scrolling up, the last one being typed. */
function code(g: CanvasRenderingContext2D, w: number, h: number, t: number, scene: Scene) {
  const files = scene.kind === 'files'
  const step = UNIT * 1.75
  const rows = Math.floor((h - UNIT * 2) / step)
  const pace = t * (files ? 0.5 : 0.8) + scene.seed * 7
  const base = Math.floor(pace)
  for (let row = 0; row < rows; row++) {
    const line = base - (rows - 1 - row)
    const last = row === rows - 1
    const y = UNIT * 1.4 + row * step
    const added = files && noise(line + scene.seed) > 0.45
    if (added) {
      g.fillStyle = scene.hue
      g.globalAlpha = 0.14
      g.fillRect(0, y - UNIT * 0.45, w, step)
    }
    let x = UNIT * (1.5 + (files ? 0 : [0, 1.1, 2.2, 1.1][Math.abs(line) % 4]))
    let left = w * 0.74 * (last ? pace - base : 1)
    const parts = 2 + Math.floor(noise(line * 3 + 1) * 2)
    for (let part = 0; part < parts && left > 0; part++) {
      const width = Math.min(left, w * (0.12 + noise(line * 5 + part) * 0.2))
      const tinted = files ? added : part === 0
      g.fillStyle = tinted ? scene.hue : scene.ink
      g.globalAlpha = tinted ? 0.85 : 0.17
      bar(g, x, y, width, UNIT * 0.62)
      x += width + UNIT * 0.6
      left -= width
    }
    if (last) {
      g.fillStyle = scene.hue
      g.globalAlpha = 0.45 + 0.45 * Math.sin(t * 6)
      g.fillRect(x, y - UNIT * 0.3, UNIT * 0.5, UNIT * 1.2)
    }
  }
}
/** A page filling with text, then starting over. */
function page(g: CanvasRenderingContext2D, w: number, h: number, t: number, scene: Scene) {
  const progress = ((t * 0.11 + scene.seed) % 1) * 1.15
  const rows = Math.floor((h - UNIT * 4) / (UNIT * 1.6))
  g.fillStyle = scene.hue
  g.globalAlpha = 0.9
  bar(g, UNIT * 1.5, UNIT * 1.5, w * 0.42, UNIT * 0.95)
  for (let row = 0; row < rows; row++) {
    const y = UNIT * 3.8 + row * UNIT * 1.6
    const full = (w - UNIT * 3) * (0.62 + noise(row + scene.seed * 9) * 0.38)
    g.fillStyle = scene.ink
    g.globalAlpha = 0.1
    bar(g, UNIT * 1.5, y, full, UNIT * 0.6)
    g.fillStyle = scene.hue
    g.globalAlpha = 0.6
    bar(g, UNIT * 1.5, y, full * Math.min(1, Math.max(0, progress * rows - row)), UNIT * 0.6)
  }
}
/** Three dots: breathing while it thinks, still while it waits in line. */
function dots(g: CanvasRenderingContext2D, w: number, h: number, t: number, scene: Scene) {
  for (let i = 0; i < 3; i++) {
    const wave = scene.kind === 'queued' ? 0 : Math.max(0, Math.sin(t * 3 - i * 0.7))
    g.fillStyle = scene.kind === 'queued' ? scene.ink : scene.hue
    g.globalAlpha = scene.kind === 'queued' ? 0.22 : 0.35 + wave * 0.6
    g.beginPath()
    g.arc(w / 2 + (i - 1) * UNIT * 2.1, h / 2 - wave * UNIT * 0.7, UNIT * 0.6, 0, Math.PI * 2)
    g.fill()
  }
}
function draw(canvas: HTMLCanvasElement, scene: Scene, t: number) {
  const g = canvas.getContext('2d')
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  if (!g || !width || !height) return
  const ratio = Math.min(2, devicePixelRatio || 1)
  if (canvas.width !== Math.round(width * ratio)) {
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
  }
  g.setTransform(ratio, 0, 0, ratio, 0, 0)
  g.globalAlpha = 1
  g.clearRect(0, 0, width, height)
  if (scene.kind === 'text') page(g, width, height, t, scene)
  else if (scene.kind === 'command' || scene.kind === 'files') code(g, width, height, t, scene)
  else dots(g, width, height, t, scene)
  g.globalAlpha = 1
}

/** One clock draws every window, so a full page of them costs one frame callback. */
const FRAME_MS = 40
const playing = new Map<HTMLCanvasElement, Scene>()
let frame = 0
let drawnAt = 0
function tick(now: number) {
  frame = playing.size ? requestAnimationFrame(tick) : 0
  if (now - drawnAt < FRAME_MS) return
  drawnAt = now
  for (const [canvas, scene] of playing) draw(canvas, scene, now / 1000)
}
/** Plays a scene until the returned function is called; `calm` and a queued task draw once. */
export function playScene(canvas: HTMLCanvasElement, scene: Scene, calm: boolean): () => void {
  if (calm || scene.kind === 'queued') {
    draw(canvas, scene, 6)
    return () => {}
  }
  playing.set(canvas, scene)
  if (!frame) frame = requestAnimationFrame(tick)
  return () => {
    if (playing.get(canvas) === scene) playing.delete(canvas)
  }
}
