// Hand-drawn lines for the storybook page. Every shape is jittered from a fixed
// seed, so the drawing looks made by hand but the build output never changes.

function random(seed) {
  let state = seed * 2654435761
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const n = (value) => Number(value.toFixed(1))

/** A smooth path through `points`. */
function smooth(points) {
  let d = `M${n(points[0][0])} ${n(points[0][1])}`
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i]
    const [nx, ny] = points[i + 1]
    d += `Q${n(x)} ${n(y)} ${n((x + nx) / 2)} ${n((y + ny) / 2)}`
  }
  const last = points[points.length - 1]
  return `${d}L${n(last[0])} ${n(last[1])}`
}

/** Points from one end to the other, each pushed off the straight line by up to `amp`. */
function wobble(next, [x1, y1], [x2, y2], amp, step = 42) {
  const length = Math.hypot(x2 - x1, y2 - y1)
  const count = Math.max(2, Math.round(length / step))
  const [ux, uy] = [-(y2 - y1) / length, (x2 - x1) / length]
  return Array.from({ length: count + 1 }, (_, i) => {
    const off = (next() - 0.5) * 2 * amp
    const t = i / count
    return [x1 + (x2 - x1) * t + ux * off, y1 + (y2 - y1) * t + uy * off]
  })
}

/** A pencil frame that stretches over its parent; `w` and `h` are its rough size. */
export function frame(seed, w, h) {
  const next = random(seed)
  const m = 3
  const corner = () => 1 + next() * 3
  const pass = () =>
    [
      [
        [m - corner(), m],
        [w - m + corner(), m]
      ],
      [
        [w - m, m - corner()],
        [w - m, h - m + corner()]
      ],
      [
        [w - m + corner(), h - m],
        [m - corner(), h - m]
      ],
      [
        [m, h - m + corner()],
        [m, m - corner()]
      ]
    ]
      .map(([from, to]) => smooth(wobble(next, from, to, 1.5)))
      .join('')
  return `<svg class="frame" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${pass()}"/><path class="frame-again" d="${pass()}"/></svg>`
}

/** A single pencil stroke across its parent. */
export function rule(seed, w = 600) {
  const next = random(seed)
  return `<svg class="rule" viewBox="0 0 ${w} 10" preserveAspectRatio="none" aria-hidden="true"><path d="${smooth(wobble(next, [0, 5], [w, 5], 2.2))}"/></svg>`
}

/** One pine as a jagged silhouette standing on `base`. */
function pine(next, x, base, height) {
  const width = height * (0.36 + next() * 0.1)
  const tiers = Math.max(4, Math.round(height / 26))
  const left = []
  const right = []
  for (let i = 1; i <= tiers; i++) {
    const y = base - height + (height * i) / tiers
    const reach = (width / 2) * (i / tiers) * (0.82 + next() * 0.32)
    left.push([x - reach, y + next() * 5], [x - reach * 0.5, y - 3])
    right.push([x + reach, y + next() * 5], [x + reach * 0.5, y - 3])
  }
  const points = [[x, base - height], ...right, ...left.reverse()]
  return `M${points.map(([px, py]) => `${n(px)} ${n(py)}`).join('L')}Z`
}

/** The edge of the forest at dusk: a dark treeline that rises into the page above it. */
export function treeline(seed) {
  const next = random(seed)
  const [w, h] = [2400, 260]
  let far = ''
  let near = ''
  for (let x = -20; x < w + 40; x += 34 + next() * 46)
    far += pine(next, x, h - 10, 90 + next() * 120)
  for (let x = 0; x < w + 40; x += 26 + next() * 54) near += pine(next, x, h + 4, 46 + next() * 110)
  return `<svg class="treeline" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><path class="far" d="${far}"/><path class="near" d="${near}"/><path class="near" d="M0 ${h - 16}H${w}V${h}H0Z"/></svg>`
}

/** A soft hill that closes a night section. */
export function hill(seed) {
  const next = random(seed)
  const points = Array.from({ length: 13 }, (_, i) => [
    i * 200,
    62 - Math.sin(i / 1.9) * 26 + (next() - 0.5) * 16
  ])
  return `<svg class="hill" viewBox="0 0 2400 120" preserveAspectRatio="none" aria-hidden="true"><path d="${smooth(points)}V122H0Z"/></svg>`
}

/** A tapering branch from the trunk at x=0 out to the right. */
export function branch(seed) {
  const next = random(seed)
  const top = wobble(next, [0, 14], [400, 10], 3.5)
  const under = wobble(next, [400, 13], [0, 34], 3.5)
  const twig = 250 + next() * 70
  return `<svg class="branch" viewBox="0 0 400 48" preserveAspectRatio="none" aria-hidden="true"><path class="bark" d="${smooth(top)}${smooth(under).replace('M', 'L')}Z"/><path class="grain-line" d="${smooth(wobble(next, [14, 22], [300, 13], 2))}"/><path class="twig" d="M${n(twig)} 14Q${n(twig + 26)} 22 ${n(twig + 40)} 40"/><path class="leaf" d="M${n(twig + 40)} 40q-15-1-17-13q13 0 17 13M${n(twig + 38)} 36q1-14 14-17q2 12-14 17"/></svg>`
}

/** The trunk the branches grow from. */
export function trunk(seed) {
  const next = random(seed)
  const left = wobble(next, [34, 0], [8, 1200], 5, 90)
  const right = wobble(next, [66, 1200], [38, 0], 5, 90)
  const lines = [22, 34, 46]
    .map((x) =>
      smooth(
        wobble(next, [34 + (x - 22) / 8, 130 + next() * 160], [x - 2, 760 + next() * 400], 5, 80)
      )
    )
    .join('')
  return `<svg class="trunk" viewBox="0 0 74 1200" preserveAspectRatio="none" aria-hidden="true"><path class="bark" d="${smooth(left)}${smooth(right).replace('M', 'L')}Z"/><path class="grain-line" d="${lines}"/></svg>`
}

/** Four devices strung on one sagging wire, drawn as line art. */
export function wire(seed) {
  const next = random(seed)
  const sag = (x1, x2) => `M${x1} 40Q${(x1 + x2) / 2} ${n(78 + next() * 10)} ${x2} 40`
  return `<svg class="wire" viewBox="0 0 1200 100" preserveAspectRatio="none" aria-hidden="true"><path d="${sag(-20, 300)}${sag(300, 600)}${sag(600, 900)}${sag(900, 1220)}"/></svg>`
}
