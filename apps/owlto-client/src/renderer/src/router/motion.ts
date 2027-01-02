import { flushSync } from 'react-dom'

/** The app's ease-out curve, shared with the Overview's CSS transitions. */
export const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)'
const FADE_MS = 320
/** How far back the conversation steps while the Overview takes its place. */
const STEP_BACK = 0.985

export const prefersCalm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

function animateFade(to: 'overview' | 'chat') {
  const root = document.documentElement
  // Hold the end frame until the transition removes its pseudo-elements. Without a
  // fill, the old snapshot snaps back to full opacity for a frame after the animation
  // ends, and flashes through the new view's clear background.
  const options = { duration: FADE_MS, easing: EASE_OUT, fill: 'forwards' } as const
  const [chat, overview] =
    to === 'overview'
      ? ['::view-transition-old(router-stage)', '::view-transition-new(router-stage)']
      : ['::view-transition-new(router-stage)', '::view-transition-old(router-stage)']
  /** Keyframes are written for opening the Overview, and play backward for the conversation. */
  const steps = <T>(opening: T, closing: T): [T, T] =>
    to === 'overview' ? [opening, closing] : [closing, opening]
  root.animate(
    { opacity: steps(1, 0), transform: steps('none', `scale(${STEP_BACK})`) },
    { ...options, pseudoElement: chat }
  )
  root.animate({ opacity: steps(0, 1) }, { ...options, pseudoElement: overview })
}
/**
 * Switches between the conversation and the Overview with one short fade. The reduced-motion
 * path is a direct switch.
 */
export function fadeBetweenViews(to: 'overview' | 'chat', show: () => void): void {
  if (prefersCalm()) {
    show()
    return
  }
  const transition = document.startViewTransition(() => flushSync(show))
  // `ready` rejects when the browser skips the transition; the view has still changed.
  transition.ready.then(
    () => animateFade(to),
    () => {}
  )
}
