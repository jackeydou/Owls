import { isFullSession, type Reply } from '@owlto/sdk/shared/app'
import type { RemoteMethod, RemoteParams, RemoteResults } from '@owlto/sdk/shared/remote'
import { viewingDevice } from './viewing'

/**
 * The Router actions the window can run on whichever device it shows. On this Mac they
 * are the usual IPC calls; on a paired device each one goes through `window.owlto.remote`.
 */
export type Backend = {
  [M in Exclude<RemoteMethod, 'lightSnapshot'>]: undefined extends RemoteParams[M]
    ? (params?: RemoteParams[M]) => Promise<Reply<RemoteResults[M]>>
    : (params: RemoteParams[M]) => Promise<Reply<RemoteResults[M]>>
}

const local: Backend = {
  snapshot: () => window.owlto.snapshot(),
  session: (sessionId) => window.owlto.session(sessionId),
  threadItems: (input) => window.owlto.threadItems(input),
  createThread: (input) => window.owlto.createThread(input),
  sendRouter: (input) =>
    window.owlto.sendRouter({
      cardIds: [],
      attachments: [],
      agents: [],
      mentions: [],
      chips: [],
      ...input
    }),
  stageAttachment: ({ name, mimeType, data }) =>
    window.owlto.stageAttachment({
      name,
      mimeType,
      data: Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
    }),
  interruptRouter: (routerId) => window.owlto.interruptRouter(routerId),
  archiveThread: (input) => window.owlto.archiveThread(input),
  renameThread: (input) => window.owlto.renameThread(input),
  pinThread: (input) => window.owlto.pinThread(input),
  resolveBatch: (input) => window.owlto.resolveBatch(input),
  stopWorker: (input) => window.owlto.stopWorker(input),
  resolveWorker: (input) => window.owlto.resolveWorker(input),
  steerPendingMessage: (input) => window.owlto.steerPendingMessage(input),
  dropPendingMessage: (input) => window.owlto.dropPendingMessage(input),
  respond: (input) => window.owlto.respond(input),
  previewFile: (input) => window.owlto.previewFile(input),
  checkFileRefs: (input) => window.owlto.checkFileRefs(input),
  resolvePeerAsk: (input) => window.owlto.remote.resolvePeerAsk(input),
  peerAsks: () => window.owlto.remote.peerAsks(),
  createChannel: (input) => window.owlto.createChannel(input),
  updateChannel: (input) => window.owlto.updateChannel(input),
  deleteChannel: async (routerId) => {
    const reply = await window.owlto.deleteThread(routerId)
    return reply.ok ? { ok: true, value: undefined } : reply
  },
  goals: (input) => window.owlto.goals.list(input.channelId),
  goalAct: (input) => window.owlto.goals.act(input)
}

const isUnsupported = (reply: Reply<unknown>) =>
  !reply.ok && reply.error.code === 'remote_unsupported'

function remote(deviceId: string): Backend {
  const call =
    <M extends RemoteMethod>(method: M) =>
    (params?: RemoteParams[M]) =>
      window.owlto.remote.call({ deviceId, method, params: params as RemoteParams[M] })
  // A Mac on an older Owlto sends every session whole and cannot send just one.
  const snapshot = async () => {
    const reply = await call('lightSnapshot')()
    return isUnsupported(reply) ? call('snapshot')() : reply
  }
  return {
    snapshot,
    session: async (sessionId) => {
      const reply = await call('session')(sessionId)
      if (!isUnsupported(reply)) return reply
      const all = await call('snapshot')()
      if (!all.ok) return all
      const session = all.value.sessions.find((s) => s.id === sessionId)
      return { ok: true, value: session && isFullSession(session) ? session : null }
    },
    threadItems: call('threadItems'),
    createThread: call('createThread'),
    sendRouter: call('sendRouter'),
    stageAttachment: call('stageAttachment'),
    interruptRouter: call('interruptRouter'),
    archiveThread: call('archiveThread'),
    renameThread: call('renameThread'),
    pinThread: call('pinThread'),
    resolveBatch: call('resolveBatch'),
    stopWorker: call('stopWorker'),
    resolveWorker: call('resolveWorker'),
    steerPendingMessage: call('steerPendingMessage'),
    dropPendingMessage: call('dropPendingMessage'),
    respond: call('respond'),
    previewFile: call('previewFile'),
    checkFileRefs: call('checkFileRefs'),
    resolvePeerAsk: call('resolvePeerAsk'),
    peerAsks: call('peerAsks'),
    createChannel: call('createChannel'),
    updateChannel: call('updateChannel'),
    deleteChannel: call('deleteChannel'),
    goals: call('goals'),
    goalAct: call('goalAct')
  }
}

/** The backend for the device the window shows right now. */
export function backend(): Backend {
  return backendFor(viewingDevice())
}
/** The backend for one device, shown or not: null is this Mac. */
export function backendFor(deviceId: string | null): Backend {
  return deviceId ? remote(deviceId) : local
}
