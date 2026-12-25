// The painted owls, the same drawings the desktop app's Hand-drawn skin uses, in
// public/assets/owls. In the hero the open-eyed owls use a `-face` drawing
// without eyes, and the pupils below, so they can blink and follow the pointer.
const SIZE = 560
const INK = '#2b2b2a'

/** Eye centers and radius in the 560px drawing. */
const EYES = {
  router: { x: [199, 359], y: 272, r: 27 },
  'claude-code': { x: [207, 351], y: 323, r: 23 },
  codex: { x: [201, 356], y: 288, r: 22 },
  antigravity: { x: [203, 356], y: 278, r: 27 },
  // The low, wide head leaves more air under it, so it moves down to sit on the branch.
  cursor: { x: [190, 363], y: 268, r: 31, drop: 36 }
}

export function owlImg(prefix, id, size, working = false) {
  return `<img class="portrait${working ? ' portrait-working' : ''}" src="${prefix}assets/owls/${id}.webp" width="${size}" height="${size}" alt="" loading="lazy">`
}

export function owlSvg(prefix, id) {
  const eyes = EYES[id]
  if (!eyes) {
    return `<img class="owl-svg" src="${prefix}assets/owls/${id}.webp" width="${SIZE}" height="${SIZE}" alt="">`
  }
  const pupils = eyes.x
    .map(
      (x) =>
        `<g class="owl-eye"><circle class="owl-pupil" cx="${x}" cy="${eyes.y}" r="${eyes.r}" fill="${INK}"/></g>`
    )
    .join('')
  return `<svg class="owl-svg" viewBox="0 ${-(eyes.drop ?? 0)} ${SIZE} ${SIZE}" aria-hidden="true" focusable="false">
    <image href="${prefix}assets/owls/${id}-face.webp" width="${SIZE}" height="${SIZE}"/>
    ${pupils}
  </svg>`
}
