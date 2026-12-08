import Foundation

/// One thread in the merged list, with the Mac that runs it.
struct FleetThread: Identifiable, Hashable {
  /// The paired Mac the phone reaches the thread through: the one that runs it.
  let hostId: String
  let router: Router
  var id: String { router.id }
}

/// Every paired Mac at once: the merged thread list, its filter, and the asks between Macs.
/// The desktop's `remote/fleet.ts` does the same for a Mac that drives other devices.
extension RemoteHub {
  /// More than one Mac is paired, so the phone has to tell them apart.
  var isMultiDevice: Bool { hosts.count > 1 }

  /// The Macs the thread list shows: the saved filter, less Macs no longer paired; with none
  /// left, all of them. In pairing order.
  var shownDeviceIds: [String] {
    let paired = hosts.map(\.deviceId)
    guard let filter = threadDevices else { return paired }
    let shown = paired.filter { filter.contains($0) }
    return shown.isEmpty ? paired : shown
  }

  /// Whether the filter leaves any Mac out.
  var isFiltered: Bool { shownDeviceIds.count < hosts.count }

  /// Shows or hides one Mac in the list. Showing every Mac, or hiding the last one shown,
  /// clears the filter.
  func toggleShown(_ deviceId: String) {
    var shown = Set(shownDeviceIds)
    if !isFiltered {
      shown = [deviceId]
    } else if shown.contains(deviceId) {
      shown.remove(deviceId)
    } else {
      shown.insert(deviceId)
    }
    let all = Set(hosts.map(\.deviceId))
    threadDevices = shown.isEmpty || shown == all ? nil : hosts.map(\.deviceId).filter { shown.contains($0) }
  }

  func showAllDevices() { threadDevices = nil }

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

  /// The merged list as the filter leaves it.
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

  /// Where a new thread starts unless the user picks another Mac: the Mac the list is
  /// filtered to, else the last one used, else the first that is online. A Mac that cannot
  /// be reached is skipped while another can.
  var defaultNewThreadDevice: String? {
    let shown = shownDeviceIds
    let candidates = [shown.count == 1 ? shown.first : nil, newThreadDevice].compactMap { $0 }
    if let pick = candidates.first(where: { id in hosts.contains { $0.deviceId == id } && status(of: id) != .offline }) {
      return pick
    }
    return hosts.first { status(of: $0.deviceId) != .offline }?.deviceId ?? shown.first
  }
}
