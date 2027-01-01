import {
  isActiveSession,
  isFullSession,
  type Session,
  type SessionEntry,
  sessionHead
} from '@owlto/sdk/shared/app'

/**
 * Which conversations the window keeps. Every session is listed, but only active ones and
 * the few opened last (`kept`) stay whole; the others are heads until a panel opens them.
 * Pure, so tests can run it without a window.
 */

/** Going back to one of these worker tabs shows its conversation without loading it again. */
export const KEPT_SESSIONS = 6

/** Puts a session first among the kept ones, letting go of the one opened longest ago. */
export const keepSession = (kept: readonly string[], sessionId: string): string[] =>
  [sessionId, ...kept.filter((id) => id !== sessionId)].slice(0, KEPT_SESSIONS)

/** Drops the conversations of sessions that are no longer kept; an active one stays whole. */
export function releaseSessions(sessions: SessionEntry[], ids: readonly string[]): SessionEntry[] {
  const drop = (s: SessionEntry) => ids.includes(s.id) && isFullSession(s) && !isActiveSession(s)
  return sessions.some(drop) ? sessions.map((s) => (drop(s) ? sessionHead(s) : s)) : sessions
}

/** Applies a session event, which always carries the whole session. */
export function applySession(
  sessions: SessionEntry[],
  session: Session,
  kept: readonly string[]
): SessionEntry[] {
  const entry =
    isActiveSession(session) || kept.includes(session.id) ? session : sessionHead(session)
  return [entry, ...sessions.filter((s) => s.id !== session.id)].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  )
}

/**
 * Puts a conversation read for a panel in place of its head. Null when the head is newer, so
 * the caller reads it again. An event that overtook the reply wins, and a session removed
 * meanwhile stays gone.
 */
export function placeSession(sessions: SessionEntry[], session: Session): SessionEntry[] | null {
  const current = sessions.find((s) => s.id === session.id)
  if (!current) return sessions
  if (current.updatedAt > session.updatedAt) return isFullSession(current) ? sessions : null
  if (current.updatedAt === session.updatedAt && isFullSession(current)) return sessions
  return sessions.map((s) => (s.id === session.id ? session : s))
}

/**
 * The sessions after a snapshot. Events can overtake it, so newer entries stay. A kept
 * conversation that missed changes stays on screen under the new head and is listed in
 * `stale`, to be read again.
 */
export function mergeSnapshot(
  current: SessionEntry[],
  snapshot: SessionEntry[],
  kept: readonly string[]
): { sessions: SessionEntry[]; stale: string[] } {
  const known = new Map(current.map((s) => [s.id, s]))
  const stale: string[] = []
  const sessions = snapshot.map((next): SessionEntry => {
    const live = known.get(next.id)
    if (!live) return next
    if (live.updatedAt >= next.updatedAt)
      return isFullSession(live) || !isFullSession(next) ? live : next
    if (isFullSession(next) || !isFullSession(live) || !kept.includes(next.id)) return next
    stale.push(next.id)
    return { ...live, ...next, updatedAt: live.updatedAt }
  })
  return { sessions, stale }
}
