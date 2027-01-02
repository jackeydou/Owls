import Foundation
import Observation

/// One paired Mac's state as this phone last saw it: the snapshot it sent on connect, kept
/// current by its events. Nothing here is saved, the Mac keeps all data, except whether it
/// runs one conversation (`ConversationModeCache`), so the app opens in that layout.
@MainActor
@Observable
final class HostStore {
  let deviceId: String
  private(set) var loaded = false
  private(set) var routers: [Router] = []
  private(set) var workers: [Worker] = []
  private(set) var sessions: [String: Session] = [:]
  private(set) var projects: [Project] = []
  /// Items of the threads the user opened, in position order.
  private(set) var threadItems: [String: [ThreadItem]] = [:]
  /// This Mac's open and recent asks with other Macs; empty from a Mac that predates them.
  private(set) var asks: [PeerAskSummary] = []
  /// Goals of the channels the user opened, in the Mac's panel order (needs-you first). A
  /// channel is here once its first read answered; a Mac that predates goals keeps none.
  private(set) var goals: [String: [Goal]] = [:]
  /// Whether this Mac runs one conversation: the phone then shows its threads merged, the
  /// way the Mac does. Starts from what the phone last saw, until the Mac says again.
  private(set) var singleThread: Bool {
    didSet {
      if singleThread != oldValue { ConversationModeCache.save(singleThread, for: deviceId) }
    }
  }

  init(deviceId: String) {
    self.deviceId = deviceId
    singleThread = ConversationModeCache.load(deviceId)
  }

  func load(_ snapshot: HostSnapshot) {
    routers = snapshot.routers
    workers = snapshot.workers
    sessions = Dictionary(snapshot.sessions.map { ($0.id, $0) }, uniquingKeysWith: { _, last in last })
    projects = snapshot.projects
    singleThread = snapshot.singleThread ?? false
    loaded = true
  }

  func setAsks(_ asks: [PeerAskSummary]) {
    self.asks = asks
  }

  /// Whether an event may have moved an ask, so the asks are worth loading again: a peer
  /// item changed, or a worker this Mac did not know started (an ask at work starts workers).
  /// `touchesAsks` in the desktop's `remote/fleet.ts`.
  func touchesAsks(_ event: HostEvent) -> Bool {
    switch event {
    case .threadItems(_, let items): return items.contains { $0.item.kind == .peer }
    case .worker(let worker): return !workers.contains { $0.id == worker.id }
    default: return false
    }
  }

  func setGoals(_ channelId: String, _ goals: [Goal]) {
    self.goals[channelId] = goals
  }

  /// A channel's goals that are not done yet.
  func openGoals(_ channelId: String) -> [Goal] {
    goals[channelId]?.filter(\.isOpen) ?? []
  }

  func setItems(_ routerId: String, _ items: [ThreadItem]) {
    threadItems[routerId] = items.sorted { $0.position < $1.position }
  }

  func apply(_ event: HostEvent) {
    switch event {
    case .router(let router):
      if let index = routers.firstIndex(where: { $0.id == router.id }) { routers[index] = router } else { routers.append(router) }
    case .threadRemoved(let routerId, let workerIds):
      routers.removeAll { $0.id == routerId }
      workers.removeAll { workerIds.contains($0.id) }
      threadItems[routerId] = nil
      goals[routerId] = nil
    case .threadItems(let routerId, let changed):
      // Only threads already loaded are kept current; others load in full when opened.
      guard var items = threadItems[routerId] else { return }
      for entry in changed {
        if let index = items.firstIndex(where: { $0.position == entry.position || $0.item.id == entry.item.id }) {
          items[index] = entry
        } else {
          items.append(entry)
        }
      }
      threadItems[routerId] = items.sorted { $0.position < $1.position }
    case .worker(let worker):
      if let index = workers.firstIndex(where: { $0.id == worker.id }) { workers[index] = worker } else { workers.append(worker) }
    case .session(let session):
      sessions[session.id] = session
    case .sessionRemoved(let id):
      sessions[id] = nil
    case .conversationMode(let single):
      singleThread = single
    case .goals, .other:
      break
    }
  }

  // MARK: Derived views

  /// Threads on the sidebar: not archived, newest activity first. The single-thread inbox is
  /// not one of them: it only carries messages to the message router.
  var threads: [Router] {
    routers.filter { $0.archivedAt == nil && !$0.isInbox && !$0.isChannel }.sorted { $0.updatedAt > $1.updatedAt }
  }

  /// The single-thread inbox, once the Mac made one.
  var inbox: Router? { routers.first(where: \.isInbox) }

  /// This Mac's channels in the order they were made, as `channelsOf` on the desktop. A
  /// channel the Mac knows but another device runs is left out.
  var channels: [Router] {
    routers
      .filter { $0.isChannel && $0.archivedAt == nil && ($0.deviceId == nil || $0.deviceId == deviceId) }
      .sorted { ($0.createdAt, $0.id) < ($1.createdAt, $1.id) }
  }

  /// Whether anything in a channel, its own record or one of its threads, waits on the user.
  func channelNeedsAttention(_ channelId: String) -> Bool {
    routers.contains { ($0.id == channelId || $0.channelId == channelId) && needsAttention($0.id) }
  }

  func router(_ id: String) -> Router? { routers.first { $0.id == id } }
  func worker(_ id: String) -> Worker? { workers.first { $0.id == id } }
  func project(_ id: String?) -> Project? { id.flatMap { id in projects.first { $0.id == id } } }

  func workers(in routerId: String) -> [Worker] {
    workers.filter { $0.routerId == routerId && $0.status != .removed }.sorted { $0.createdAt < $1.createdAt }
  }

  func session(for worker: Worker) -> Session? { sessions[worker.sessionId] }

  func pendingRequests(for worker: Worker) -> [AgentRequest] {
    session(for: worker)?.requests.filter(\.isPending) ?? []
  }

  /// Everything waiting on the user, oldest first: requests from workers and batches whose
  /// delivery is unknown.
  var attention: [AttentionItem] {
    var items: [AttentionItem] = []
    for worker in workers where worker.status != .removed {
      guard let session = session(for: worker) else { continue }
      for request in session.requests where request.isPending {
        items.append(.request(hostId: deviceId, worker: worker, sessionId: session.id, request: request, at: session.updatedAt))
      }
    }
    for router in routers where router.archivedAt == nil {
      for batch in router.unknownBatches {
        items.append(.batch(hostId: deviceId, router: router, batch: batch))
      }
    }
    // Another Mac asked this one, and the ask waits for the user here.
    for ask in asks where !ask.isOutgoing && ask.status == .approval {
      items.append(.peerAsk(hostId: deviceId, ask: ask))
    }
    return items.sorted { $0.sortKey < $1.sortKey }
  }

  func needsAttention(_ routerId: String) -> Bool {
    if router(routerId)?.unknownBatches.isEmpty == false { return true }
    return workers(in: routerId).contains { !pendingRequests(for: $0).isEmpty || $0.report?.status == "needs_input" }
  }

  func isWorking(_ routerId: String) -> Bool {
    router(routerId)?.isRunning == true || workers(in: routerId).contains(where: \.isWorking)
  }
}

/// Something waiting on the user, for the inbox.
enum AttentionItem: Identifiable, Hashable {
  case request(hostId: String, worker: Worker, sessionId: String, request: AgentRequest, at: String)
  case batch(hostId: String, router: Router, batch: UnknownBatch)
  /// Another Mac's ask to the Mac at `hostId`, waiting for the user's approval there.
  case peerAsk(hostId: String, ask: PeerAskSummary)

  var id: String {
    switch self {
    case .request(let hostId, _, _, let request, _): return "\(hostId)/request/\(request.id)"
    case .batch(let hostId, _, let batch): return "\(hostId)/batch/\(batch.id)"
    case .peerAsk(let hostId, let ask): return "\(hostId)/ask/\(ask.id)"
    }
  }

  var hostId: String {
    switch self {
    case .request(let hostId, _, _, _, _), .batch(let hostId, _, _), .peerAsk(let hostId, _): return hostId
    }
  }

  var isPeerAsk: Bool {
    if case .peerAsk = self { return true }
    return false
  }

  /// The thread the item belongs to on its Mac.
  var routerId: String? {
    switch self {
    case .request(_, let worker, _, _, _): return worker.routerId
    case .batch(_, let router, _): return router.id
    case .peerAsk(_, let ask): return ask.routerId
    }
  }

  var sortKey: String {
    switch self {
    case .request(_, _, _, _, let at): return at
    case .batch(_, _, let batch): return batch.createdAt
    case .peerAsk(_, let ask): return ask.updatedAt
    }
  }
}

/// The last conversation mode each paired Mac reported, kept on the phone so the Threads tab
/// opens in the right layout instead of switching once the Mac's snapshot arrives.
enum ConversationModeCache {
  private static let key = "singleThreadHosts"

  static func load(_ deviceId: String) -> Bool {
    ids.contains(deviceId)
  }

  static func save(_ singleThread: Bool, for deviceId: String) {
    var ids = ids
    if singleThread { ids.insert(deviceId) } else { ids.remove(deviceId) }
    UserDefaults.standard.set(ids.sorted(), forKey: key)
  }

  private static var ids: Set<String> {
    Set(UserDefaults.standard.stringArray(forKey: key) ?? [])
  }
}
