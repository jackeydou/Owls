import type { AppEvent, Session } from '@owlto/sdk/shared/app'

/**
 * Another device's sessions, for a worker panel that shows one of its workers while the
 * window stays on a different device. Pure, so tests can run it without a window.
 */
export type DeviceSessions = { device: string | null; sessions: Session[] }

/** Applies one event; events that do not touch sessions leave the list as is. */
export function applySessionEvent(sessions: Session[], event: AppEvent): Session[] {
  if (event.type === 'removed') {
    return sessions.some((s) => s.id === event.sessionId)
      ? sessions.filter((s) => s.id !== event.sessionId)
      : sessions
  }
  if (event.type !== 'session') return sessions
  const current = sessions.find((s) => s.id === event.session.id)
  // A snapshot can be newer than an event that was on its way while it loaded.
  if (current && current.updatedAt > event.session.updatedAt) return sessions
  return [event.session, ...sessions.filter((s) => s.id !== event.session.id)]
}

/**
 * The device a worker panel shows: the one it names, or the device the window shows when it
 * names none. `foreign` is true when that is not the device the window shows.
 */
export function panelDevice(
  named: string | null | undefined,
  viewed: string | null
): { device: string | null; foreign: boolean } {
  const device = named === undefined ? viewed : named
  return { device, foreign: device !== viewed }
}
