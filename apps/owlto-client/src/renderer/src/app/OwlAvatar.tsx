import type { AgentProvider } from '@owlto/sdk/shared/app'
import type { CSSProperties } from 'react'
import antigravity from '../../../../resources/hand-drawn/antigravity.webp'
import claudeCode from '../../../../resources/hand-drawn/claude-code.webp'
import codex from '../../../../resources/hand-drawn/codex.webp'
import cursor from '../../../../resources/hand-drawn/cursor.webp'
import dreaming from '../../../../resources/hand-drawn/dreaming.webp'
import router from '../../../../resources/hand-drawn/router.webp'
import antigravityWorking from '../../../../resources/owl-avatars/working/hand-drawn/antigravity.webp'
import antigravityStill from '../../../../resources/owl-avatars/working/hand-drawn/antigravity-still.webp'
import claudeCodeWorking from '../../../../resources/owl-avatars/working/hand-drawn/claude-code.webp'
import claudeCodeStill from '../../../../resources/owl-avatars/working/hand-drawn/claude-code-still.webp'
import codexWorking from '../../../../resources/owl-avatars/working/hand-drawn/codex.webp'
import codexStill from '../../../../resources/owl-avatars/working/hand-drawn/codex-still.webp'
import cursorWorking from '../../../../resources/owl-avatars/working/hand-drawn/cursor.webp'
import cursorStill from '../../../../resources/owl-avatars/working/hand-drawn/cursor-still.webp'
import routerWorking from '../../../../resources/owl-avatars/working/hand-drawn/router.webp'
import routerStill from '../../../../resources/owl-avatars/working/hand-drawn/router-still.webp'
import './owl-avatars.css'

/** Who is speaking: the Router itself, or the provider running a worker. */
export type AgentSpeaker = AgentProvider | 'router'

/** The hand-drawn owls, the same in every skin. */
export const OWL_HEADS: Record<AgentSpeaker, string> = {
  'claude-code': claudeCode,
  codex,
  cursor,
  antigravity,
  router
}
/** The same owls typing on a laptop: the animated WebP and its first frame, for reduced motion. */
const WORKING_OWLS: Record<AgentSpeaker, { moving: string; still: string }> = {
  'claude-code': { moving: claudeCodeWorking, still: claudeCodeStill },
  codex: { moving: codexWorking, still: codexStill },
  cursor: { moving: cursorWorking, still: cursorStill },
  antigravity: { moving: antigravityWorking, still: antigravityStill },
  router: { moving: routerWorking, still: routerStill }
}

/** Decorative: the speaker's name, where it matters, is next to it. */
export function OwlAvatar({
  speaker,
  working = false
}: {
  speaker: AgentSpeaker
  working?: boolean
}) {
  if (working) {
    const owl = WORKING_OWLS[speaker]
    return (
      <img
        className="owlto-owl-avatar"
        src={owl.moving}
        style={{ '--owl-typing-still': `url("${owl.still}")` } as CSSProperties}
        data-speaker={speaker}
        data-working
        alt=""
      />
    )
  }
  return <img className="owlto-owl-avatar" src={OWL_HEADS[speaker]} data-speaker={speaker} alt="" />
}

/** Dreaming's own owl, asleep and dozing. The motion lives in CSS and stops for reduced motion. */
export function DreamingOwl() {
  return <img className="owlto-owl-avatar" src={dreaming} data-speaker="dreaming" alt="" />
}

/**
 * The Router's owl blinking awake inside a loading ring, while the agent it runs on comes up.
 * The blink and the ring live in CSS; both stop for reduced motion.
 */
export function WakingOwl() {
  return (
    <span className="owlto-owl-waking">
      <img className="owlto-owl-avatar" src={router} data-speaker="router" alt="" />
    </span>
  )
}
