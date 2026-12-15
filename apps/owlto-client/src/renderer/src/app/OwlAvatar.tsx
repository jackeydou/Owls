import type { AgentProvider } from '@owlto/sdk/shared/app'
import antigravity from '../../../../resources/owl-avatars/antigravity.svg'
import claudeCode from '../../../../resources/owl-avatars/claude-code.svg'
import codex from '../../../../resources/owl-avatars/codex.svg'
import cursor from '../../../../resources/owl-avatars/cursor.svg'
import dreaming from '../../../../resources/owl-avatars/dreaming.svg'
import router from '../../../../resources/owl-avatars/router.svg'
import routerWaking from '../../../../resources/owl-avatars/waking/router.svg'
import antigravityWorking from '../../../../resources/owl-avatars/working/antigravity.svg'
import claudeCodeWorking from '../../../../resources/owl-avatars/working/claude-code.svg'
import codexWorking from '../../../../resources/owl-avatars/working/codex.svg'
import cursorWorking from '../../../../resources/owl-avatars/working/cursor.svg'
import routerWorking from '../../../../resources/owl-avatars/working/router.svg'

/** Who is speaking: the Router itself, or the provider running a worker. */
export type AgentSpeaker = AgentProvider | 'router'

const OWLTO: Record<AgentSpeaker, string> = {
  'claude-code': claudeCode,
  codex,
  cursor,
  antigravity,
  router
}
/** The same owls typing on a laptop. The motion lives in the SVG and stops for reduced motion. */
const WORKING_OWLTO: Record<AgentSpeaker, string> = {
  'claude-code': claudeCodeWorking,
  codex: codexWorking,
  cursor: cursorWorking,
  antigravity: antigravityWorking,
  router: routerWorking
}

/** Decorative: the speaker's name, where it matters, is next to it. */
export function OwlAvatar({
  speaker,
  working = false
}: {
  speaker: AgentSpeaker
  working?: boolean
}) {
  return (
    <img
      className="owlto-owl-avatar"
      src={(working ? WORKING_OWLTO : OWLTO)[speaker]}
      data-speaker={speaker}
      data-working={working || undefined}
      alt=""
    />
  )
}

/** Dreaming's own owl, asleep with drifting Zs. The motion lives in the SVG and stops for reduced motion. */
export function DreamingOwl() {
  return <img className="owlto-owl-avatar" src={dreaming} data-speaker="dreaming" alt="" />
}

/**
 * The Router's owl waking up inside a loading ring, while the agent it runs on comes up.
 * The owl's motion lives in the SVG, the ring's in CSS; both stop for reduced motion.
 */
export function WakingOwl() {
  return (
    <span className="owlto-owl-waking">
      <img className="owlto-owl-avatar" src={routerWaking} data-speaker="router" alt="" />
    </span>
  )
}
