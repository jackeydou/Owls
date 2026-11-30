import SwiftUI

struct ThreadRoute: Hashable {
  let hostId: String
  let routerId: String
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

/// The selected Mac's threads, newest first, under the owls that are out and what waits on the
/// user. Where there is room (iPad, an open iPhone Duo) the selected thread sits beside the
/// list; on a compact width the split collapses into one stack.
struct ThreadsView: View {
  @Environment(RemoteHub.self) private var hub
  @Environment(AppNav.self) private var nav
  @State private var selection: ThreadRoute?
  @State private var path = NavigationPath()
  @State private var sidebarWidth: CGFloat = 0
  @State private var columns = NavigationSplitViewVisibility.all
  @State private var error: String?
  @State private var showOwls = false
  @Environment(\.skin) private var skin

  var body: some View {
    NavigationSplitView(columnVisibility: $columns) {
      Group {
        if let host = hub.selectedHost, let store = hub.stores[host.deviceId] {
          list(host: host, store: store)
        }
      }
      // The list has its own header (the device switcher, Settings, and the title), so the
      // bar stays out of the way; the title still names the back button.
      .navigationTitle("Threads")
      .toolbar(.hidden, for: .navigationBar)
      .withoutSystemTabBar()
      .dock()
      // An ideal, not a fixed width: when the detail column's vertical bar leaves too little
      // room, the system narrows the list to keep both columns side by side.
      .navigationSplitViewColumnWidth(min: 300, ideal: min(max(sidebarWidth, 300), 520), max: 520)
    } detail: {
      NavigationStack(path: $path) {
        Group {
          if let selection {
            ThreadView(hostId: selection.hostId, routerId: selection.routerId)
              .id(selection)
          } else {
            EmptyState(title: "Pick a thread", message: "Its conversation and the workers it sent out show up here.")
          }
        }
        .withoutSystemTabBar()
        .owltoDestinations()
      }
      .environment(\.leaveThread, LeaveThreadAction { selection = nil })
    }
    .navigationSplitViewStyle(.balanced)
    .onGeometryChange(for: CGFloat.self, of: Self.hingeOffset) { sidebarWidth = $0 }
    .onChange(of: selection) { path = NavigationPath() }
    .onChange(of: hub.selectedHostId) { selection = nil }
    .onChange(of: nav.newThreadTick) { Task { await createThread() } }
    .sheet(isPresented: $showOwls) {
      if let host = hub.selectedHost {
        NavigationStack { AllOwlsView(hostId: host.deviceId).owltoDestinations() }
      }
    }
    .errorToast($error)
    #if DEBUG
    .onChange(of: hub.selectedStore?.threads.count ?? 0) { _, count in
      guard count > 0, let open = DevLaunch.pendingOpen, open == "thread" || open == "worker" || open == "owls",
            let host = hub.selectedHost, let store = hub.stores[host.deviceId], let first = store.threads.first else { return }
      DevLaunch.pendingOpen = nil
      if open == "owls" {
        showOwls = true
        return
      }
      selection = ThreadRoute(hostId: host.deviceId, routerId: first.id)
      if open == "worker", let worker = store.workers(in: first.id).last {
        Task { @MainActor in path.append(WorkerRoute(hostId: host.deviceId, workerId: worker.id)) }
      }
    }
    #endif
  }

  /// Where the list column should end: on an iPhone Duo's hinge when it runs top to bottom
  /// (active or not, so the columns do not jump as the device folds), else halfway across.
  private static func hingeOffset(_ proxy: GeometryProxy) -> CGFloat {
    if #available(iOS 27.1, *),
       let hinge = proxy.reservedRegions(kind: .division, options: .includeInactive)
         .first(where: { $0.frame.height > $0.frame.width }) {
      return hinge.frame.midX
    }
    return proxy.size.width / 2
  }

  @ViewBuilder
  private func list(host: PairedHost, store: HostStore) -> some View {
    let threads = store.threads
    let roost = Roost(store: store)
    let waiting = hub.attention.filter { $0.hostId == store.deviceId }
    List(selection: $selection) {
      Section {
        HStack(spacing: 8) {
          DevicePicker()
          Spacer(minLength: 8)
          SettingsButton()
        }
        .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 0, trailing: 16))
        HStack(alignment: .firstTextBaseline, spacing: 10) {
          Text("Threads").displayFont(.largeTitle.weight(.bold), size: 38, relativeTo: .largeTitle)
          Text(verbatim: "\(threads.count)").font(OwlFont.mono(13, relativeTo: .footnote)).foregroundStyle(Theme.secondary)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
        .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 8, trailing: 16))
        if hub.status(of: host.deviceId) != .online {
          ConnectionBanner(host: host)
            .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 12, trailing: 16))
        }
        if !roost.owls.isEmpty {
          RoostPanel(roost: roost, store: store) { showOwls = true }
            .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 12, trailing: 16))
        }
        if let first = waiting.first {
          NeedsYouStrip(count: waiting.count, item: first)
            .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 8, trailing: 16))
        }
      }
      .listRowSeparator(.hidden)
      .skinnedRow()
      if threads.isEmpty && store.loaded {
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
          ForEach(group.threads) { router in
            NavigationLink(value: ThreadRoute(hostId: host.deviceId, routerId: router.id)) {
              ThreadRow(router: router, store: store)
            }
            .swipeActions {
              AsyncButton(action: {
                try await hub.perform(host.deviceId, "archiveThread", ["routerId": router.id, "archived": true])
                if selection?.routerId == router.id { selection = nil }
              }, onError: { error = describe($0) }) {
                Label("Archive", systemImage: "archivebox")
              }
              .tint(Theme.secondary)
            }
            .listRowInsets(EdgeInsets(top: 4, leading: 20, bottom: 4, trailing: 16))
            .listRowSeparator(skin == .doodle ? .hidden : .automatic)
            .skinnedRow()
          }
        } header: {
          SectionLabel(verbatim: group.title)
        }
      }
    }
    .listStyle(.plain)
    .skinnedList()
    .buttonStyle(.borderless)
    .refreshable { hub.reconnect(host.deviceId) }
  }

  /// Starts a thread with no project, so the Router names a project for each worker it sends.
  private func createThread() async {
    guard let host = hub.selectedHost, !nav.creatingThread else { return }
    nav.creatingThread = true
    defer { nav.creatingThread = false }
    do {
      let router: Router = try await hub.request(host.deviceId, "createThread", ["projectId": NSNull()])
      selection = ThreadRoute(hostId: host.deviceId, routerId: router.id)
    } catch {
      self.error = describe(error)
    }
  }

  private struct ThreadGroup: Identifiable {
    let title: String
    let threads: [Router]
    var id: String { title }
  }

  private func groups(_ threads: [Router]) -> [ThreadGroup] {
    let calendar = Calendar.current
    var today: [Router] = []
    var yesterday: [Router] = []
    var earlier: [Router] = []
    for router in threads {
      let date = RelativeTime.date(router.updatedAt) ?? .distantPast
      if calendar.isDateInToday(date) { today.append(router) } else if calendar.isDateInYesterday(date) { yesterday.append(router) } else { earlier.append(router) }
    }
    return [
      ThreadGroup(title: String(localized: "Today"), threads: today),
      ThreadGroup(title: String(localized: "Yesterday"), threads: yesterday),
      ThreadGroup(title: String(localized: "Earlier"), threads: earlier)
    ].filter { !$0.threads.isEmpty }
  }
}

/// A thread in two lines: its title, then when it last moved and the Router's last message.
/// The owls beside it are the workers that are running or waiting on the user.
struct ThreadRow: View {
  let router: Router
  let store: HostStore
  @Environment(\.skin) private var skin

  private static let shown = 2

  var body: some View {
    let owls = Roost(store: store).owls.filter { $0.worker.routerId == router.id }
    HStack(spacing: 12) {
      VStack(alignment: .leading, spacing: 3) {
        Text(router.title ?? String(localized: "New thread"))
          .font(.callout.weight(skin == .doodle ? .heavy : .semibold))
          .lineLimit(1)
          .foregroundStyle(Theme.foreground)
        (Text(RelativeTime.compact(router.updatedAt)).font(OwlFont.mono)
          + Text(verbatim: (router.preview ?? "").isEmpty ? "" : " · \(router.preview ?? "")"))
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
  }
}

/// Which Mac's threads to show: the Mac's name at the top left, opening a menu of every paired Mac.
struct DevicePicker: View {
  @Environment(RemoteHub.self) private var hub
  @Environment(\.skin) private var skin
  /// Show only the icon and status dot even in a horizontal bar.
  var iconOnly = false

  var body: some View {
    Menu {
      Picker("Show the Router on", selection: Binding(get: { hub.selectedHost?.deviceId ?? "" }, set: { hub.selectedHostId = $0 })) {
        ForEach(hub.hosts) { host in
          Text(host.name).tag(host.deviceId)
        }
      }
    } label: {
      if let host = hub.selectedHost {
        VerticalBarReader { vertical in
          // A vertical bar has a fixed narrow width: keep the icon and status dot, and let the
          // thread list show the name.
          if vertical || iconOnly {
            Image(systemName: "desktopcomputer")
              .overlay(alignment: .topTrailing) {
                statusDot(host).offset(x: 3, y: -2)
              }
          } else {
            HStack(spacing: 8) {
              statusDot(host)
              Text(host.name).lineLimit(1).displayFont(.headline, size: 18, relativeTo: .headline)
              Image(systemName: "chevron.down").font(.caption2.weight(.bold))
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
          }
        }
        .foregroundStyle(Theme.foreground)
      }
    }
    .accessibilityLabel(Text("Device: \(hub.selectedHost?.name ?? "")"))
  }

  private func statusDot(_ host: PairedHost) -> some View {
    Circle()
      .fill(Self.color(hub.status(of: host.deviceId)))
      .frame(width: skin == .doodle ? 9 : 7, height: skin == .doodle ? 9 : 7)
      .overlay { if skin == .doodle { Circle().stroke(Theme.border, lineWidth: 1.5) } }
  }

  static func color(_ status: RemoteHub.LinkStatus) -> Color {
    switch status {
    case .online: return Theme.successDot
    case .connecting: return Theme.warningDot
    case .offline: return Theme.connector
    }
  }
}
