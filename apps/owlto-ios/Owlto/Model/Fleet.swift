import Foundation

/// One thread in the merged list, with the Mac that runs it.
struct FleetThread: Identifiable, Hashable {
  /// The paired Mac the phone reaches the thread through: the one that runs it.
  let hostId: String
  let router: Router
  var id: String { router.id }
}

/// Every paired Mac at once: the Mac the app shows, its threads, and the asks between Macs.
/// The phone shows one Mac at a time, since a message has to name the Mac it goes to; the
/// desktop's `remote/fleet.ts` keeps the same state for a Mac that drives other devices.
extension RemoteHub {
  /// More than one Mac is paired, so the phone has to tell them apart.
  var isMultiDevice: Bool { hosts.count > 1 }

  /// The Mac the app shows, as a list for the views that gather over Macs.
  var shownDeviceIds: [String] { selectedHost.map { [$0.deviceId] } ?? [] }

  /// Shows a Mac: its threads, what waits on the user there, and where messages go.
  func show(_ deviceId: String) {
    guard hosts.contains(where: { $0.deviceId == deviceId }) else { return }
    selectedHostId = deviceId
  }

  /// Whether a Mac runs one conversation, so the phone shows its threads merged.
  func isSingleThread(_ deviceId: String) -> Bool { stores[deviceId]?.singleThread == true }

  /// What waits on the user on the Mac the app shows.
  var shownAttention: [AttentionItem] {
    guard let id = selectedHost?.deviceId else { return [] }
    return stores[id]?.attention ?? []
  }

  /// Whether a Mac the app does not show has something waiting on the user.
  var waitingElsewhere: Bool {
    hosts.contains { $0.deviceId != selectedHost?.deviceId && !(stores[$0.deviceId]?.attention.isEmpty ?? true) }
  }

  var offlineCount: Int { hosts.filter { status(of: $0.deviceId) == .offline }.count }

  func host(_ deviceId: String) -> PairedHost? { hosts.first { $0.deviceId == deviceId } }

  func icon(_ deviceId: String) -> DeviceIcon { DeviceIcon.of(deviceId: deviceId) }

  /// A Mac's name: a paired Mac's own, else what a peer item in a loaded thread called it.
  func deviceName(_ deviceId: String) -> String? {
    if let host = host(deviceId) { return host.name }
    for store in stores.keys.sorted().compactMap({ stores[$0] }) {
      for items in store.threadItems.keys.sorted().compactMap({ store.threadItems[$0] }) {
        if let peer = items.lazy.compactMap(\.item.peer).first(where: { $0.deviceId == deviceId }) { return peer.name }
      }
    }
    return nil
  }

  /// All paired Macs' threads as one list, newest activity first. A thread a Mac knows but
  /// another paired Mac runs is taken from the Mac that runs it, the copy that is current.
  var allThreads: [FleetThread] {
    let paired = Set(hosts.map(\.deviceId))
    var byId: [String: (thread: FleetThread, fromOwner: Bool)] = [:]
    for source in hosts.map(\.deviceId).sorted() {
      for router in stores[source]?.threads ?? [] {
        let owner = router.deviceId.flatMap { paired.contains($0) ? $0 : nil } ?? source
        let fromOwner = owner == source
        if let known = byId[router.id], known.fromOwner || !fromOwner { continue }
        byId[router.id] = (FleetThread(hostId: owner, router: router), fromOwner)
      }
    }
    return byId.values.map(\.thread).sorted { ($0.router.updatedAt, $0.id) > ($1.router.updatedAt, $1.id) }
  }

  /// The threads of the Mac the app shows.
  var shownThreads: [FleetThread] {
    let shown = Set(shownDeviceIds)
    return allThreads.filter { shown.contains($0.hostId) }
  }

  /// Every ask between Macs that a paired Mac reports, both sides put together.
  var askLinks: [PeerAskLink] {
    PeerAskLink.merge(Dictionary(uniqueKeysWithValues: hosts.compactMap { host in
      stores[host.deviceId].map { (host.deviceId, $0.asks) }
    }))
  }

  /// The asks a thread sent, oldest first, for its header and the fold.
  func outgoingAsks(hostId: String, routerId: String) -> [PeerAskLink] {
    askLinks.filter { $0.fromDeviceId == hostId && $0.fromRouterId == routerId }.reversed()
  }
}
