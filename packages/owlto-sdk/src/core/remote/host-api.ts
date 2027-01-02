import type { PeerAskSummary, ResolvePeerAsk } from '../../shared/peers.js'
import type { OwltoHost } from '../app/host.js'
import type { RemoteHostApi } from './server.js'

/**
 * What a paired device may do on this one: read and drive threads and workers. Each
 * method calls the same host method the local window uses.
 */
export function remoteHostApi(
  host: OwltoHost,
  peers: { resolveAsk(input: ResolvePeerAsk): void; recentAsks(): PeerAskSummary[] },
  /** Settings → Features → Goals: off, the Mac hides its goals, so paired devices see none. */
  goalsOn: () => boolean
): RemoteHostApi {
  const lightSnapshot = () => {
    const { settings, github: _github, ...rest } = host.snapshot()
    return { ...rest, singleThread: true, hideThreads: settings.features.hideThreads }
  }
  return {
    // Clients that only know this method read every conversation from it.
    snapshot: () => {
      const snapshot = lightSnapshot()
      return { ...snapshot, sessions: snapshot.sessions.flatMap((s) => host.session(s.id) ?? []) }
    },
    lightSnapshot,
    session: (sessionId) => host.session(sessionId),
    threadItems: (input) => host.threadItems(input),
    createThread: (input) => host.createThread(input),
    sendRouter: async (input) => {
      await host.sendRouter(input)
    },
    stageAttachment: (input) => host.stageAttachment(input),
    interruptRouter: (routerId) => host.interruptRouter(routerId),
    archiveThread: (input) => host.archiveThread(input),
    renameThread: (input) => host.renameThread(input),
    pinThread: (input) => host.pinThread(input),
    resolveBatch: (input) => host.resolveBatch(input),
    stopWorker: (input) => host.stopWorker(input),
    resolveWorker: (input) => host.resolveWorker(input),
    steerPendingMessage: (input) => host.steerPending(input),
    dropPendingMessage: (input) => host.dropPending(input),
    respond: (input) => host.respond(input),
    previewFile: (input) => host.previewFile(input),
    checkFileRefs: (input) => host.checkFileRefs(input),
    resolvePeerAsk: (input) => {
      peers.resolveAsk(input)
      return null
    },
    peerAsks: () => peers.recentAsks(),
    createChannel: (input) => host.createChannel(input),
    updateChannel: (input) => host.updateChannel(input),
    deleteChannel: (routerId) => host.deleteChannel(routerId),
    goals: (input) => (goalsOn() ? host.goalList(input) : []),
    goalAct: (action) => host.goalAct(action)
  }
}
