import SwiftUI

struct ThreadRoute: Hashable {
  let hostId: String
  let routerId: String
}

/// A single-thread Mac's conversation to open on Threads: a channel, or nil for its main one.
struct ChannelRoute: Equatable {
  let hostId: String
  let channelId: String?
}

struct WorkerRoute: Hashable {
  let hostId: String
  let workerId: String
}

struct DiffRoute: Hashable {
  let title: String
  let diff: String
}

struct FileRoute: Hashable {
  let hostId: String
  let ref: String
  let routerId: String
  let workerId: String?
}

extension View {
  /// Where rows in any tab can lead.
  func owltoDestinations() -> some View {
    navigationDestination(for: ThreadRoute.self) { ThreadView(hostId: $0.hostId, routerId: $0.routerId).withoutSystemTabBar() }
      .navigationDestination(for: WorkerRoute.self) { WorkerView(hostId: $0.hostId, workerId: $0.workerId).withoutSystemTabBar() }
      .navigationDestination(for: DiffRoute.self) { DiffView(title: $0.title, diff: $0.diff).withoutSystemTabBar() }
      .navigationDestination(for: FileRoute.self) { FilePreviewView(route: $0).withoutSystemTabBar() }
  }
}


/// What the detail column shows: a thread, a new thread not yet sent, or the asks between
/// devices.
enum ThreadPick: Hashable {
  case thread(ThreadRoute)
  case draft
  case betweenDevices
}

/// The threads of the Mac the app shows, newest first, under the owls that are out and what
/// waits on the user. Where there is room (iPad, an open iPhone Duo) the selected thread sits
/// beside the list; on a compact width the split collapses into one stack. A Mac that runs one
/// conversation shows it the way the Mac does instead (`SingleConversationView`).
struct ThreadsView: View {
  @Environment(RemoteHub.self) private var hub
  @Environment(AppNav.self) private var nav
  @State private var selection: ThreadPick?
  /// The channel a single-thread Mac shows, or nil for its main conversation.
  @State private var channel: String?
  @State private var path = NavigationPath()
  @State private var split = ColumnSplit(leading: 0, gap: 0)
  /// An iPhone Duo half open and turned: an open thread then takes the whole width.
  @State private var fold: FoldBelow?
  @Environment(\.horizontalSizeClass) private var sizeClass
  @State private var columns = NavigationSplitViewVisibility.all
  @State private var error: String?
  @State private var showOwls = false
  @Environment(\.skin) private var skin

  var body: some View {
    Group {
      if let id = hub.selectedHost?.deviceId, hub.isSingleThread(id) {
        NavigationStack {
          // Each channel is its own list, drawn afresh when the user switches.
          SingleConversationView(hostId: id, channelId: channel) { channel = $0 }
            .id(channel)
            .owltoDestinations()
        }
        .id(id)
      } else {
        threadList
      }
    }
    .onChange(of: nav.newThreadTick) { selection = .draft }
    .onChange(of: nav.openThread) { _, route in
      guard let route else { return }
      selection = .thread(route)
      nav.openThread = nil
    }
    .onChange(of: nav.openChannel) { _, route in
      guard let route, route.hostId == hub.selectedHostId else { return }
      channel = route.channelId
      // Cleared on the next turn, so a switch of Mac handled after this one still sees it.
      DispatchQueue.main.async { nav.openChannel = nil }
    }
    // Another Mac's thread does not stay open beside this Mac's list.
    .onChange(of: hub.selectedHostId) {
      if case .thread(let route) = selection, route.hostId != hub.selectedHostId { selection = nil }
      if let route = nav.openChannel, route.hostId == hub.selectedHostId {
        channel = route.channelId
      } else {
        channel = nil
      }
    }
  }

  private var threadList: some View {
    NavigationSplitView(columnVisibility: $columns) {
      Group {
        if !hub.hosts.isEmpty { list }
      }
      // The list has its own header (the devices, Settings, and the title), so the bar
      // stays out of the way; the title still names the back button.
      .navigationTitle("Threads")
      .toolbar(.hidden, for: .navigationBar)
      // Side by side the list has no bar of its own to hold a toggle; collapsed, the same
      // item is the thread's way back, so it stays. With the list put away (a thread across
      // a fold, the asks between devices), it is the way back to the list.
      .toolbar(removing: sizeClass == .regular && columns != .detailOnly ? .sidebarToggle : nil)
      .withoutSystemTabBar()
      .dock()
      // An ideal, not a fixed width: when the detail column's vertical bar leaves too little
      // room, the system narrows the list to keep both columns side by side. While the hinge
      // is active the system itself ends the list on it and starts the thread past it.
      .navigationSplitViewColumnWidth(min: 300, ideal: min(max(split.leading, 300), 520), max: 520)
    } detail: {
      NavigationStack(path: $path) {
        Group {
          switch selection {
          case .thread(let route):
            ThreadView(hostId: route.hostId, routerId: route.routerId)
              .id(route)
          case .draft:
            NewThreadView { selection = .thread($0) }
          case .betweenDevices:
            BetweenDevicesView { selection = .thread($0) }
          case nil:
            EmptyState(title: "Pick a thread", message: "Its conversation and the workers it sent out show up here.")
          }
        }
        .withoutSystemTabBar()
        .owltoDestinations()
      }
      .environment(\.leaveThread, LeaveThreadAction { selection = nil })
    }
    .navigationSplitViewStyle(.balanced)
    .onGeometryChange(for: ColumnSplit.self, of: ColumnSplit.of) { split = $0 }
    .onGeometryChange(for: FoldBelow?.self, of: FoldBelow.of) { fold = $0 }
    .onChange(of: selection) {
      path = NavigationPath()
      updateColumns()
    }
    .onChange(of: fold) { updateColumns() }
    .onChange(of: sizeClass) { updateColumns() }
    .sheet(isPresented: $showOwls) {
      NavigationStack { AllOwlsView(hostIds: hub.shownDeviceIds).owltoDestinations() }
    }
    .errorToast($error)
    #if DEBUG
    .onChange(of: hub.shownThreads.count) { _, count in
      guard count > 0, let open = DevLaunch.pendingOpen else { return }
      switch open {
      case "new":
        selection = .draft
      case "between":
        selection = .betweenDevices
      case "owls":
        showOwls = true
      case "thread", "worker":
        let threads = hub.shownThreads
        let first = threads.first { $0.router.title == DevLaunch.pendingThread } ?? threads[0]
        selection = .thread(ThreadRoute(hostId: first.hostId, routerId: first.id))
        if open == "worker", let worker = hub.stores[first.hostId]?.workers(in: first.id).last {
          Task { @MainActor in path.append(WorkerRoute(hostId: first.hostId, workerId: worker.id)) }
        }
      default:
        return
      }
      DevLaunch.pendingOpen = nil
    }
    #endif
  }

  /// The list steps aside for a thread across a fold, where the conversation stands above the
  /// hinge and the composer lies below it, and for the asks between devices, whose lanes
  /// need the width. Anything else shows both columns.
  private func updateColumns() {
    guard sizeClass == .regular else { return }
    let wide: Bool
    switch selection {
    case .thread: wide = fold != nil
    case .betweenDevices: wide = true
    case .draft, nil: wide = false
    }
    columns = wide ? .detailOnly : .all
  }

  @ViewBuilder
  private var list: some View {
    let threads = hub.shownThreads
    let waiting = hub.shownAttention
    let links = hub.askLinks
    // Each thread's newest ask that is still under way, for its second line.
    let openAsks = Dictionary(
      links.filter(\.status.isOpen).map { ("\($0.fromDeviceId)/\($0.fromRouterId ?? "")", $0) },
      uniquingKeysWith: { newest, _ in newest }
    )
    let roost = Roost(stores: hub.shownDeviceIds.compactMap { hub.stores[$0] })
    let loaded = hub.shownDeviceIds.contains { hub.stores[$0]?.loaded == true }
    let peerWaiting = waiting.filter(\.isPeerAsk).count
    List(selection: $selection) {
      Section {
        DeviceHead()
        .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 0, trailing: 16))
        HStack(alignment: .firstTextBaseline, spacing: 10) {
          Text("Threads").displayFont(.largeTitle.weight(.bold), size: 38, relativeTo: .largeTitle)
          Text(verbatim: "\(threads.count)").font(OwlFont.mono(13, relativeTo: .footnote)).foregroundStyle(Theme.secondary)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
        .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 8, trailing: 16))
        if let host = hub.selectedHost, hub.status(of: host.deviceId) != .online {
          ConnectionBanner(host: host)
            .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 12, trailing: 16))
        }
        if !roost.owls.isEmpty {
          RoostPanel(roost: roost) { showOwls = true }
            .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 12, trailing: 16))
        }
        if let first = waiting.first {
          NeedsYouStrip(count: waiting.count, item: first)
            .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 8, trailing: 16))
        }
        if !links.isEmpty {
          NavigationLink(value: ThreadPick.betweenDevices) {
            BetweenDevicesRow(links: links, waiting: peerWaiting)
          }
          .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 8, trailing: 16))
        }
      }
      .listRowSeparator(.hidden)
      .skinnedRow()
      if threads.isEmpty && loaded {
        EmptyState(title: "No threads yet", message: "Start one and the Router will send workers to your projects.") {
          Button {
            nav.newThreadTick += 1
          } label: {
            Label("New thread", systemImage: "plus")
          }
          .buttonStyle(OwltoButtonStyle(height: 44))
          .frame(maxWidth: 220)
        }
        .listRowSeparator(.hidden)
        .skinnedRow()
      }
      ForEach(groups(threads), id: \.title) { group in
        Section {
          ForEach(group.threads) { thread in
            row(thread, ask: openAsks["\(thread.hostId)/\(thread.id)"])
          }
        } header: {
          SectionLabel(verbatim: group.title)
        }
      }
    }
    .listStyle(.plain)
    .skinnedList()
    .buttonStyle(.borderless)
    .refreshable {
      for id in hub.shownDeviceIds { hub.reconnect(id) }
    }
  }

  private func row(_ thread: FleetThread, ask: PeerAskLink?) -> some View {
    let route = ThreadRoute(hostId: thread.hostId, routerId: thread.id)
    return NavigationLink(value: ThreadPick.thread(route)) {
      ThreadRow(
        router: thread.router,
        store: hub.stores[thread.hostId],
        ask: ask
      )
      // A Mac that is away keeps its threads in the list as last synced: quieter, still open.
      .opacity(hub.status(of: thread.hostId) == .offline ? 0.45 : 1)
    }
    .swipeActions {
      AsyncButton(action: {
        try await hub.perform(thread.hostId, "archiveThread", ["routerId": thread.id, "archived": true])
        if selection == .thread(route) { selection = nil }
      }, onError: { error = describe($0) }) {
        Label("Archive", systemImage: "archivebox")
      }
      .tint(Theme.secondary)
    }
    .listRowInsets(EdgeInsets(top: 4, leading: 20, bottom: 4, trailing: 16))
    .listRowSeparator(skin == .doodle ? .hidden : .automatic)
    .skinnedRow()
  }

  private struct ThreadGroup: Identifiable {
    let title: String
    let threads: [FleetThread]
    var id: String { title }
  }

  private func groups(_ threads: [FleetThread]) -> [ThreadGroup] {
    let calendar = Calendar.current
    var today: [FleetThread] = []
    var yesterday: [FleetThread] = []
    var earlier: [FleetThread] = []
    for thread in threads {
      let date = RelativeTime.date(thread.router.updatedAt) ?? .distantPast
      if calendar.isDateInToday(date) { today.append(thread) } else if calendar.isDateInYesterday(date) { yesterday.append(thread) } else { earlier.append(thread) }
    }
    return [
      ThreadGroup(title: String(localized: "Today"), threads: today),
      ThreadGroup(title: String(localized: "Yesterday"), threads: yesterday),
      ThreadGroup(title: String(localized: "Earlier"), threads: earlier)
    ].filter { !$0.threads.isEmpty }
  }
}

/// A thread in two lines: its title, then when it last moved and the Router's last message.
/// With several Macs paired, the second line starts with the Mac's glyph; an ask the thread
/// sent that is still under way takes the place of the message. The owls beside it are the
/// workers that are running or waiting on the user.
struct ThreadRow: View {
  let router: Router
  let store: HostStore?
  /// The Mac to mark the row with; nil with one Mac paired.
  var device: String?
  var ask: PeerAskLink?
  @Environment(RemoteHub.self) private var hub
  @Environment(\.skin) private var skin

  private static let shown = 2

  var body: some View {
    let owls = store.map { Roost(store: $0).owls.filter { $0.worker.routerId == router.id } } ?? []
    HStack(spacing: 12) {
      VStack(alignment: .leading, spacing: 3) {
        Text(router.title ?? String(localized: "New thread"))
          .font(.callout.weight(skin == .doodle ? .heavy : .semibold))
          .lineLimit(1)
          .foregroundStyle(Theme.foreground)
        HStack(spacing: 5) {
          if let device { DeviceGlyphView(icon: hub.icon(device), size: 14) }
          Text(RelativeTime.compact(router.updatedAt)).font(OwlFont.mono)
          if let ask {
            Text(verbatim: "·")
            Image(systemName: "arrow.up.right").font(.caption2.weight(.bold))
            DeviceGlyphView(icon: hub.icon(ask.toDeviceId), size: 13)
            Text(verbatim: [hub.deviceName(ask.toDeviceId) ?? "", ask.status.label].filter { !$0.isEmpty }.joined(separator: " · "))
          } else if let preview = router.preview, !preview.isEmpty {
            Text(verbatim: "· \(preview)")
          }
        }
        .font(.footnote)
        .foregroundStyle(Theme.secondary)
        .lineLimit(1)
      }
      Spacer(minLength: 8)
      if router.status == "failed" {
        Image(systemName: "exclamationmark.circle.fill").foregroundStyle(Theme.dangerDot)
          .accessibilityLabel(Text("Failed"))
      }
      if !owls.isEmpty {
        HStack(spacing: -8) {
          ForEach(owls.prefix(Self.shown)) { owl in
            OwlAvatar(speaker: OwlSpeaker(owl.worker.provider), working: owl.worker.isWorking, size: 28)
              .padding(2)
              .background(owl.needsYou ? Theme.moon : Theme.background, in: Circle())
          }
          if owls.count > Self.shown {
            Text(verbatim: "+\(owls.count - Self.shown)")
              .font(OwlFont.monoBold)
              .foregroundStyle(Theme.background)
              .frame(minWidth: 28, minHeight: 28)
              .background(Theme.accent, in: Circle())
              .padding(2)
              .background(Theme.background, in: Circle())
          }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("^[\(owls.count) worker](inflect: true)"))
      }
    }
    .padding(.vertical, 4)
    .accessibilityElement(children: .combine)
    .accessibilityValue(Text(verbatim: device.flatMap { hub.host($0)?.name } ?? ""))
  }
}
