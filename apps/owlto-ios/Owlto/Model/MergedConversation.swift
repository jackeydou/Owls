import Foundation

/// A single-thread Mac's conversation as the phone shows it: every thread's items in one list
/// by the time each appeared, cut into runs per thread. `router/single-thread.ts` on the
/// desktop does the same.
enum MergedConversation {
  /// Threads the merged list loads besides the inbox, most recent first, and how many more
  /// it loads each time the user scrolls near the top, as on the desktop.
  static let page = 5

  /// A run of one thread's items with nothing from another thread between them.
  struct Segment: Identifiable, Equatable {
    let router: Router
    let items: [ThreadItem]
    /// When its first item appeared.
    let at: String
    /// The thread's last run in the list, where its failure shows.
    var last = false

    var id: String { "\(router.id):\(items.first?.item.id ?? "")" }
  }

  /// The threads a conversation's list shows: its inbox first (the Mac's, or a channel's when
  /// `channelId` names one), then its `limit` latest threads that have anything in them, and
  /// whether older ones are left out. A channel shows only its own threads, the Mac's
  /// conversation only threads outside channels, as `mergedThreads` on the desktop. A thread
  /// the Mac knows but another device runs is left out.
  static func threads(_ routers: [Router], hostId: String, channelId: String? = nil, limit: Int = page) -> (threads: [Router], more: Bool) {
    let inbox: Router?
    if let channelId {
      inbox = routers.first { $0.id == channelId && $0.isChannel }
    } else {
      inbox = routers.first(where: \.isInbox)
    }
    let others = routers
      .filter { !$0.takesMessages && $0.channelId == channelId && $0.itemCount > 0 && $0.archivedAt == nil && ($0.deviceId == nil || $0.deviceId == hostId) }
      .sorted { ($0.updatedAt, $0.id) > ($1.updatedAt, $1.id) }
    return ((inbox.map { [$0] } ?? []) + others.prefix(limit), others.count > limit)
  }

  /// Every thread's items in time order, cut into runs per thread. An item from before items
  /// kept a time takes the time of the one before it, or its thread's start. A `mirror` item
  /// repeats words the inbox already shows, so it is left out.
  static func segments(_ threads: [Router], items: [String: [ThreadItem]]) -> [Segment] {
    var all: [(router: Router, entry: ThreadItem, at: String, order: Int)] = []
    for router in threads {
      var previous = router.createdAt
      for entry in items[router.id] ?? [] {
        let at = entry.item.at ?? previous
        previous = at
        if entry.item.mirror == true { continue }
        all.append((router, entry, at, all.count))
      }
    }
    all.sort { ($0.at, $0.order) < ($1.at, $1.order) }
    var runs: [(router: Router, items: [ThreadItem], at: String)] = []
    for next in all {
      if let lastRun = runs.last, lastRun.router.id == next.router.id {
        runs[runs.count - 1].items.append(next.entry)
      } else {
        runs.append((next.router, [next.entry], next.at))
      }
    }
    var segments = runs.map { Segment(router: $0.router, items: $0.items, at: $0.at) }
    var seen: Set<String> = []
    for index in segments.indices.reversed() where !seen.contains(segments[index].router.id) {
      seen.insert(segments[index].router.id)
      segments[index].last = true
    }
    return segments
  }

  /// Which runs start with a divider: a run of another thread than the last one shown. The
  /// inbox holds a message only until the message router places it, and its questions, so it
  /// never starts with one and does not count as a thread: a message that ends up in the
  /// thread already in view shows no divider coming and going.
  static func dividers(_ segments: [Segment]) -> [Bool] {
    var shown: String?
    return segments.map { segment in
      if segment.router.takesMessages { return false }
      defer { shown = segment.router.id }
      return shown != nil && shown != segment.router.id
    }
  }

  /// The message router's question the user has not answered yet.
  static func openQuestion(_ items: [ThreadItem]?) -> Item? {
    guard let last = (items ?? []).last(where: { $0.item.mirror != true })?.item else { return nil }
    return last.kind == .assistant && !(last.choices ?? []).isEmpty ? last : nil
  }

  /// The start of a thread's latest user message, to name it where no title shows.
  static func quote(_ items: [ThreadItem]?, limit: Int = 40) -> String? {
    guard let last = items?.last(where: { $0.item.kind == .user && !$0.item.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }) else {
      return nil
    }
    let text = last.item.text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    return text.count > limit ? String(text.prefix(limit)) + "…" : text
  }
}
