/**
 * Cross-device collaboration methods one Mac asks another over the Remote Router
 * connection. Either Mac may ask: the one that drives the other uses its link to the host,
 * and the host answers back over the same connection, so two Macs pair only one way.
 */
export const PEER_METHODS = [
  'peer.link',
  'peer.unlink',
  'peer.info',
  'peer.projects',
  'peer.deliver',
  'peer.status'
] as const
export type PeerMethod = (typeof PEER_METHODS)[number]
export const isPeerMethod = (method: string): method is PeerMethod =>
  (PEER_METHODS as readonly string[]).includes(method)
