import type { AgentRequest, AppEvent, SessionEntry } from '@owlto/sdk/shared/app'
import { type LiveLine, liveLine, openRequests } from '../router/activity'

/**
 * What the Overview needs from the sessions of a device the window does not show: the request a
 * worker waits on and what it is doing right now. The conversations themselves are not kept.
 */
export type SessionGlance = { request: AgentRequest | null; line: LiveLine | null }
/** Glances by session id; a session with nothing to show has none. */
export type SessionGlances = Readonly<Record<string, SessionGlance>>

function glanceOf(session: SessionEntry): SessionGlance | null {
  const active = ['starting', 'running', 'waiting'].includes(session.status)
  const request = openRequests(session)[0] ?? null
  const line = active ? liveLine(session) : null
  return request || line ? { request, line } : null
}
const same = (a: SessionGlance | undefined, b: SessionGlance | null): boolean =>
  (!a && !b) ||
  (a?.request?.id === b?.request?.id &&
    a?.request?.status === b?.request?.status &&
    a?.line?.text === b?.line?.text &&
    a?.line?.kind === b?.line?.kind)

const without = (glances: SessionGlances, sessionId: string): SessionGlances => {
  const { [sessionId]: _gone, ...rest } = glances
  return rest
}

export function glancesOf(sessions: readonly SessionEntry[]): SessionGlances {
  return Object.fromEntries(
    sessions.flatMap((session) => {
      const glance = glanceOf(session)
      return glance ? [[session.id, glance]] : []
    })
  )
}
/** Applies one event; the same object comes back unless what is shown changed. */
export function applyGlance(glances: SessionGlances, event: AppEvent): SessionGlances {
  if (event.type === 'removed')
    return event.sessionId in glances ? without(glances, event.sessionId) : glances
  if (event.type !== 'session') return glances
  const { session } = event
  const glance = glanceOf(session)
  if (same(glances[session.id], glance)) return glances
  return glance ? { ...glances, [session.id]: glance } : without(glances, session.id)
}
