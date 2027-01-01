import type { AppEvent, Session } from '@owlto/sdk/shared/app'

/**
 * The session of a worker on another device, for a panel that shows it while the window stays
 * on a different one; null while the device has none. Pure, so tests can run it without a
 * window. Events about anything else leave it as is.
 */
export function applySessionEvent(
  current: Session | null,
  sessionId: string,
  event: AppEvent
): Session | null {
  if (event.type === 'removed') return event.sessionId === sessionId ? null : current
  if (event.type !== 'session' || event.session.id !== sessionId) return current
  // The reply can be newer than an event that was on its way while it loaded.
  if (current && current.updatedAt > event.session.updatedAt) return current
  return event.session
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
