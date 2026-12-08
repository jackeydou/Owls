import Foundation

/// How far an ask between two Macs got, as both sides track it (`PEER_ASK_STATUSES` in
/// `shared/peers.ts`). A status a newer Mac adds decodes as `unknown`.
enum PeerAskStatus: String, Decodable, Hashable {
  case sent, delivered, approval, running, done, declined, failed, cancelled, unknown

  init(from decoder: Decoder) throws {
    self = PeerAskStatus(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown
  }

  /// Parses the `status` a peer thread item carries; `progress` is the item's word for running.
  init?(item: String?) {
    guard let item else { return nil }
    self = item == "progress" ? .running : PeerAskStatus(rawValue: item) ?? .unknown
  }

  /// Still on its way, waiting, or at work (`OPEN_PEER_ASK_STATUSES`).
  var isOpen: Bool { [.sent, .delivered, .approval, .running].contains(self) }

  /// How many of the track's five steps (sent, delivered, approved, in progress, replied)
  /// are behind the ask.
  var stepsDone: Int {
    switch self {
    case .sent: return 1
    case .delivered, .approval, .declined: return 2
    case .running, .failed, .cancelled: return 3
    case .done: return 5
    case .unknown: return 0
    }
  }

  /// The step the ask stopped at for good: declined at approval, failed or cancelled at work.
  var stoppedStep: Int? {
    switch self {
    case .declined: return 2
    case .failed, .cancelled: return 3
    default: return nil
    }
  }

  /// What the ask is doing, in a few words.
  var label: String {
    switch self {
    case .sent: return String(localized: "Waiting for that device to come online")
    case .delivered: return String(localized: "Delivered")
    case .approval: return String(localized: "Waiting for approval")
    case .running: return String(localized: "In progress")
    case .done: return String(localized: "Done")
    case .declined: return String(localized: "Declined")
    case .failed: return String(localized: "Failed")
    case .cancelled: return String(localized: "Cancelled")
    case .unknown: return ""
    }
  }
}

/// One ask as a Mac knows it (`PeerAskSummary` in `shared/peers.ts`). The asking Mac holds
/// its `out` side and the other Mac its `in` side, under the same `id`.
struct PeerAskSummary: Decodable, Equatable, Hashable, Identifiable {
  let id: String
  /// `out`: this Mac asked; `in`: the other Mac asked this one.
  let direction: String
  /// The other Mac.
  let deviceId: String
  /// `out`: the thread that asked. `in`: the thread that shows the ask.
  let routerId: String
  let status: PeerAskStatus
  /// The ask's first line, shortened.
  let title: String
  let createdAt: String
  let updatedAt: String

  var isOutgoing: Bool { direction == "out" }
}

/// An ask between two devices as the phone puts both sides together: who asked whom, and
/// each side's thread where the phone is paired with that device.
struct PeerAskLink: Identifiable, Hashable {
  let id: String
  let fromDeviceId: String
  let toDeviceId: String
  let title: String
  let status: PeerAskStatus
  /// The asking thread, on `fromDeviceId`, when the phone knows that device's side.
  let fromRouterId: String?
  /// The thread that shows the ask on `toDeviceId`, when the phone knows that side.
  let toRouterId: String?
  let createdAt: String
  let updatedAt: String

  /// Every ask the paired Macs report, one entry per ask. Where both sides are known, the
  /// side updated last says the status; ties go to the receiving side, which runs the ask.
  /// Sorted newest first by creation, then id, so the list does not shuffle.
  static func merge(_ asksByHost: [String: [PeerAskSummary]]) -> [PeerAskLink] {
    var sides: [String: (out: (host: String, ask: PeerAskSummary)?, in: (host: String, ask: PeerAskSummary)?)] = [:]
    for host in asksByHost.keys.sorted() {
      for ask in asksByHost[host] ?? [] {
        var entry = sides[ask.id] ?? (nil, nil)
        if ask.isOutgoing { entry.out = (host, ask) } else { entry.in = (host, ask) }
        sides[ask.id] = entry
      }
    }
    return sides.compactMap { id, entry -> PeerAskLink? in
      let from = entry.out.map(\.host) ?? entry.in?.ask.deviceId
      let to = entry.in.map(\.host) ?? entry.out?.ask.deviceId
      guard let from, let to, let any = entry.in?.ask ?? entry.out?.ask else { return nil }
      let latest: PeerAskSummary
      if let outAsk = entry.out?.ask, let inAsk = entry.in?.ask {
        latest = outAsk.updatedAt > inAsk.updatedAt ? outAsk : inAsk
      } else {
        latest = any
      }
      return PeerAskLink(
        id: id,
        fromDeviceId: from,
        toDeviceId: to,
        title: any.title,
        status: latest.status,
        fromRouterId: entry.out?.ask.routerId,
        toRouterId: entry.in?.ask.routerId,
        createdAt: entry.out?.ask.createdAt ?? any.createdAt,
        updatedAt: latest.updatedAt
      )
    }
    .sorted { ($0.createdAt, $0.id) > ($1.createdAt, $1.id) }
  }
}
