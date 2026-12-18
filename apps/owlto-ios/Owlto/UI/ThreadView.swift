import SwiftUI

/// One thread with its Router: the conversation, the workers it sent out, and a composer.
struct ThreadView: View {
  let hostId: String
  let routerId: String
  @Environment(RemoteHub.self) private var hub
  @Environment(\.dismiss) private var dismiss
  @Environment(\.leaveThread) private var leaveThread
  @State private var draft = ""
  @State private var attachments: [PendingAttachment] = []
  @State private var quotes: [DraftQuote] = []
  @State private var focusRequest = 0
  @State private var error: String?
  @State private var notice: String?
  @State private var loading = true
  @State private var attention: AttentionItem?
  @State private var expandedSteps: Set<String> = []
  /// Whether the view sits at the thread's end and so follows it as it grows. Scrolling up
  /// lets go, as `useFollowScroll` does on the desktop, and offers a jump back (iOS 18 on;
  /// see `jumpToLatest`).
  @State private var atBottom = true
  /// The last title sent to the Mac, so the title field committing twice renames once.
  @State private var requestedTitle: String?
  /// An iPhone Duo half open and turned: the hinge runs across the thread.
  @State private var fold: FoldBelow?

  private var store: HostStore? { hub.stores[hostId] }
  private var router: Router? { store?.router(routerId) }

  var body: some View {
    let threadItems = store?.threadItems[routerId] ?? []
    let entries = TimelineEntry.build(threadItems)
    ScrollViewReader { proxy in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 18) {
          if loading && entries.isEmpty {
            ProgressView().frame(maxWidth: .infinity).padding(.top, 40)
          } else if entries.isEmpty {
            EmptyState(title: "Say what you need", message: "The Router splits the work and sends workers to your projects. Their results come back here.")
          }
          ForEach(Array(entries.enumerated()), id: \.element.id) { index, entry in
            TimelineRow(
              hostId: hostId,
              entry: entry,
              follows: index > 0 && entries[index - 1].continuesRouterTurn,
              expandedSteps: $expandedSteps,
              quote: addQuote,
              onError: { error = describe($0) }
            )
          }
          if router?.isRunning == true {
            workingRow
          } else if let failure = router?.error {
            RouterFailureRow(failure: failure)
          }
          Color.clear.frame(height: 1).id("bottom")
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 16)
      }
      .scrollDismissesKeyboard(.interactively)
      // Follows growth, not just new rows: a streaming reply grows its last item in place.
      .onChange(of: FollowKey(threadItems: threadItems, running: router?.isRunning == true, error: router?.error)) {
        if atBottom { proxy.scrollTo("bottom", anchor: .bottom) }
      }
      .onAppear { proxy.scrollTo("bottom", anchor: .bottom) }
      .jumpToLatest($atBottom, proxy: proxy)
      .dismissesKeyboardOnTap()
    }
    // The composer is content, not a toolbar: it stays horizontal at the bottom of the content
    // area even where the system moves the bars into a vertical column.
    // Across a fold the bar takes everything from the hinge down: the conversation stays on
    // the half that stands up, and the composer leads the half that lies flat, where a
    // keyboard then covers only what is under it.
    .bottomBar {
      VStack(spacing: 0) {
        if let fold {
          Color.clear.frame(height: fold.hinge)
        } else {
          banners
        }
        if hub.status(of: hostId) == .offline && hub.host(hostId)?.relay == nil {
          OfflineComposerBar(hostId: hostId)
        } else {
          Composer(
            text: $draft,
            placeholder: placeholder,
            sendLabel: "Send to the Router",
            send: send,
            onError: { error = describe($0) },
            attachments: $attachments,
            quotes: $quotes,
            focusRequest: focusRequest
          )
        }
        if fold != nil {
          FoldDeck(hostId: hostId, routerId: routerId, waiting: waiting, open: { attention = $0 }, onError: { error = $0 })
        }
      }
      .frame(height: fold?.below, alignment: .top)
    }
    .onGeometryChange(for: FoldBelow?.self, of: FoldBelow.of) { fold = $0 }
    .background(Theme.background)
    .navigationTitle(titleBinding)
    .navigationBarTitleDisplayMode(.inline)
    .deviceHeader(hostId: hostId)
    .toolbarTitleMenu {
      // The desktop renames by double-clicking the title; here the title's menu does it.
      RenameButton()
    }
    .toolbar {
      // A plain button rather than a "More" menu: the system folds it into its own overflow
      // menu when a vertical bar runs out of room.
      ToolbarItem(placement: .topBarTrailing) {
        Button {
          archive()
        } label: {
          Label("Archive thread", systemImage: "archivebox")
        }
      }
    }
    .task(id: routerId) {
      do {
        try await hub.openThread(hostId, routerId)
      } catch {
        self.error = describe(error)
      }
      loading = false
    }
    .onDisappear { hub.closeThread(hostId, routerId) }
    .sheet(item: $attention) { item in
      AttentionSheet(item: item)
    }
    .errorToast($error)
    .noticeToast($notice)
  }

  private var displayTitle: String { router?.title ?? String(localized: "New thread") }

  /// Says whose Router the message goes to when several Macs are paired.
  private var placeholder: LocalizedStringKey {
    guard hub.isMultiDevice, let name = hub.host(hostId)?.name else { return "Message the Router…" }
    return "Message the Router on \(name)…"
  }

  /// The title, renamed in place from the title menu; `renameThread` on the Mac.
  private var titleBinding: Binding<String> {
    Binding(get: { displayTitle }, set: { rename($0) })
  }

  /// What moves the thread's end: rows coming and going, the last one streaming, the Router
  /// starting or stopping, and a failure showing up.
  private struct FollowKey: Equatable {
    let count: Int
    let lastId: String?
    let lastLength: Int
    let lastStatus: String?
    let running: Bool
    let error: Failure?

    init(threadItems: [ThreadItem], running: Bool, error: Failure?) {
      count = threadItems.count
      lastId = threadItems.last?.item.id
      lastLength = threadItems.last.map { $0.item.text.count + $0.item.detail.count } ?? 0
      lastStatus = threadItems.last?.item.status
      self.running = running
      self.error = error
    }
  }

  private func addQuote(_ text: String) {
    guard quotes.count < DraftQuote.limit else {
      error = String(localized: "A message can quote up to 4 passages.")
      return
    }
    quotes.append(DraftQuote(text: text))
    focusRequest += 1
  }

  /// The Router's turn in progress, as the desktop draws it: the typing Router owl, a bubble of
  /// bouncing dots, and a Stop pill. The words stay for VoiceOver only.
  private var workingRow: some View {
    HStack(spacing: 10) {
      OwlAvatar(speaker: .router, working: true, size: 28)
      WorkingDots(speaker: .router)
      AsyncButton(action: interrupt, onError: { error = describe($0) }) {
        StopPill()
          .padding(.vertical, 8)
          .contentShape(Rectangle())
      }
      .buttonStyle(PressStyle())
      .accessibilityLabel(Text("Stop the Router"))
      Spacer(minLength: 0)
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(Text("Router is working…"))
  }

  /// What in this thread waits on the user, another Mac's ask included.
  private var waiting: [AttentionItem] {
    (store?.attention ?? []).filter { $0.routerId == routerId }
  }

  @ViewBuilder
  private var banners: some View {
    let items = waiting
    if let first = items.first {
      Button {
        attention = first
      } label: {
        AttentionRow(item: first, compact: true, extra: items.count - 1)
          .padding(10)
          .owlCard(Theme.warningTint, stroke: Theme.warningBorder)
      }
      .buttonStyle(.plain)
      .padding(.horizontal, 12)
      .padding(.bottom, 8)
    }
  }

  private func send() async throws {
    let text = DraftQuote.message(quotes, text: draft.trimmingCharacters(in: .whitespacesAndNewlines))
    guard !text.isEmpty || !attachments.isEmpty else { return }
    // Files go to the Mac first; the message then names what the Mac stored.
    let staged = try await PendingAttachment.stage(attachments, hub: hub, hostId: hostId)
    var params: [String: Any] = ["routerId": routerId, "commandId": UUID().uuidString.lowercased(), "text": text]
    if !staged.isEmpty { params["attachments"] = staged }
    let queued = try await hub.sendRouter(hostId, params)
    draft = ""
    attachments = []
    quotes = []
    // What the user just sent is what they want to see answered.
    atBottom = true
    if queued { notice = String(localized: "The Mac is offline. The message waits on the relay and is sent when the Mac is back.") }
  }

  private func interrupt() async throws {
    // `interruptRouter` takes the bare router id, not an object.
    try await hub.perform(hostId, "interruptRouter", routerId)
  }

  private func rename(_ value: String) {
    // `THREAD_TITLE_LIMIT` on the desktop.
    let title = String(value.trimmingCharacters(in: .whitespacesAndNewlines).prefix(120))
    guard !title.isEmpty, title != router?.title, title != requestedTitle else { return }
    requestedTitle = title
    Task {
      do {
        try await hub.perform(hostId, "renameThread", ["routerId": routerId, "title": title])
      } catch {
        requestedTitle = nil
        self.error = describe(error)
      }
    }
  }

  private func archive() {
    Task {
      do {
        try await hub.perform(hostId, "archiveThread", ["routerId": routerId, "archived": true])
        if let leaveThread { leaveThread() } else { dismiss() }
      } catch {
        self.error = describe(error)
      }
    }
  }
}

/// An avatar and name leading a message, as the desktop thread lays out turns.
struct SpeakerRow<Content: View>: View {
  let speaker: OwlSpeaker
  let name: String
  var working = false
  /// Continues the same speaker's turn, so the avatar and name are not repeated.
  var follows = false
  @ViewBuilder var content: () -> Content
  @Environment(\.skin) private var skin

  var body: some View {
    HStack(alignment: .top, spacing: 10) {
      if follows {
        Color.clear.frame(width: 28, height: 1)
      } else {
        OwlAvatar(speaker: speaker, working: working, size: 28)
      }
      VStack(alignment: .leading, spacing: 4) {
        if !follows {
          if skin == .night {
            Text(name).font(OwlFont.monoBold).tracking(1.2).textCase(.uppercase).foregroundStyle(Theme.secondary)
              .frame(minHeight: 28, alignment: .leading)
          } else {
            Text(name).font(.footnote.weight(.semibold)).frame(minHeight: 28, alignment: .leading)
          }
        }
        content()
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

/// One worker the Router sent out: its owl, typing while it runs, and how it is doing.
struct DispatchRow: View {
  let hostId: String
  let worker: Worker
  let pending: Int
  /// The worker's project, shown under its name on Night Shift's card.
  var project: String?
  @Environment(\.skin) private var skin

  @ViewBuilder
  var body: some View {
    if skin == .night {
      NavigationLink(value: WorkerRoute(hostId: hostId, workerId: worker.id)) {
        HStack(spacing: 12) {
          OwlAvatar(speaker: OwlSpeaker(worker.provider), working: worker.isWorking, size: 40)
          VStack(alignment: .leading, spacing: 6) {
            Text(worker.label).font(.subheadline.weight(.semibold)).lineLimit(1).foregroundStyle(Theme.foreground)
            HStack(spacing: 8) {
              StatusText(worker.stateLabel(pendingRequests: pending), tone: worker.tone(pendingRequests: pending))
              if let project, !project.isEmpty {
                Text(project).font(OwlFont.mono).lineLimit(1).foregroundStyle(Theme.secondary)
              }
            }
          }
          Spacer(minLength: 8)
          Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Theme.secondary)
        }
        .padding(.leading, 12)
        .padding(.trailing, 14)
        .padding(.vertical, 12)
        .owlCard(Theme.card, radius: 20, stroke: pending > 0 ? Theme.moon : nil)
      }
      .buttonStyle(PressStyle())
      .accessibilityLabel(Text("\(worker.label), \(worker.stateLabel(pendingRequests: pending))"))
    } else {
      plain
    }
  }

  private var plain: some View {
    NavigationLink(value: WorkerRoute(hostId: hostId, workerId: worker.id)) {
      HStack(spacing: 8) {
        Image(systemName: "arrow.turn.down.right").font(.caption).foregroundStyle(Theme.connector)
        OwlAvatar(speaker: OwlSpeaker(worker.provider), working: worker.isWorking, size: 24)
        Text(worker.label).font(.subheadline.weight(skin == .doodle ? .bold : .medium)).lineLimit(1).foregroundStyle(Theme.foreground)
        Spacer(minLength: 8)
        StatusText(worker.stateLabel(pendingRequests: pending), tone: worker.tone(pendingRequests: pending))
      }
      .padding(.vertical, 8)
      .padding(.horizontal, 8)
      .background(pending > 0 ? (skin == .doodle ? Theme.elevated : Theme.fill) : .clear, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
      .overlay {
        if pending > 0 && skin == .doodle {
          RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Theme.border, lineWidth: 1.5)
        }
      }
    }
    .accessibilityLabel(Text("\(worker.label), \(worker.stateLabel(pendingRequests: pending))"))
  }
}

/// A vertical line down the leading edge, for the dashed flight path beside dispatched workers.
struct DashedRail: Shape {
  func path(in rect: CGRect) -> Path {
    var path = Path()
    path.move(to: CGPoint(x: rect.midX, y: rect.minY))
    path.addLine(to: CGPoint(x: rect.midX, y: rect.maxY))
    return path
  }
}

/// The thread's items grouped the way the desktop shows them: a user message, a Router turn,
/// one line per batch of dispatched workers, and the Router's steps folded into one line that
/// opens. Tool calls are hidden, as the desktop's `entriesOf` hides them.
struct TimelineEntry: Identifiable {
  enum Kind {
    case user(Item)
    case forward(Item)
    case peer(Item)
    case directed(Item)
    case router([Item])
    case dispatch([String])
    case steps([Item])
  }

  let id: String
  let kind: Kind

  /// Whether a Router message right after this entry belongs to the same Router turn.
  var continuesRouterTurn: Bool {
    switch kind {
    case .router, .dispatch, .steps: return true
    case .user, .forward, .peer, .directed: return false
    }
  }

  static func build(_ threadItems: [ThreadItem]) -> [TimelineEntry] {
    var entries: [TimelineEntry] = []
    var routerItems: [Item] = []
    var dispatch: [String] = []
    var steps: [Item] = []

    func flush() {
      if let first = steps.first {
        entries.append(TimelineEntry(id: "steps-\(first.id)", kind: .steps(steps)))
        steps = []
      }
      if !routerItems.isEmpty {
        entries.append(TimelineEntry(id: "router-\(routerItems[0].id)", kind: .router(routerItems)))
        routerItems = []
      }
      if !dispatch.isEmpty {
        entries.append(TimelineEntry(id: "dispatch-\(dispatch[0])", kind: .dispatch(dispatch)))
        dispatch = []
      }
    }

    for entry in threadItems {
      let item = entry.item
      switch item.kind {
      case .forward:
        flush()
        entries.append(TimelineEntry(id: item.id, kind: .forward(item)))
      case .peer:
        flush()
        entries.append(TimelineEntry(id: item.id, kind: .peer(item)))
      case .user:
        flush()
        if item.workerId != nil && item.automation == nil && item.github == nil {
          entries.append(TimelineEntry(id: item.id, kind: .directed(item)))
        } else {
          entries.append(TimelineEntry(id: item.id, kind: .user(item)))
        }
      case .assistant, .notice:
        if !dispatch.isEmpty || !steps.isEmpty { flush() }
        if !item.text.isEmpty { routerItems.append(item) }
      case .worker:
        if let id = item.workerId {
          if !routerItems.isEmpty || !steps.isEmpty {
            let pendingDispatch = dispatch
            dispatch = []
            flush()
            dispatch = pendingDispatch
          }
          dispatch.append(id)
        }
      case .tool:
        continue
      case .reasoning, .command, .files, .plan, .unknown:
        if item.text.isEmpty && item.detail.isEmpty { continue }
        if !routerItems.isEmpty || !dispatch.isEmpty {
          let pending = steps
          steps = []
          flush()
          steps = pending
        }
        steps.append(item)
      }
    }
    flush()
    return entries
  }
}

/// The outlined Stop pill after the Router's working dots, the desktop's `router-working-stop`.
/// Doodle inks its outline and bolds the label.
private struct StopPill: View {
  @Environment(\.skin) private var skin

  var body: some View {
    let doodle = skin == .doodle
    HStack(spacing: 5) {
      Image(systemName: "stop.fill").font(.system(size: 8, weight: .bold))
      Text("Stop").font(.caption.weight(doodle ? .bold : .medium))
    }
    .foregroundStyle(doodle ? Theme.foreground : Theme.secondary)
    .frame(height: 24)
    .padding(.horizontal, 9)
    .background(doodle ? Theme.elevated : .clear, in: Capsule())
    .overlay(Capsule().strokeBorder(Theme.border, lineWidth: doodle ? 1.5 : 1))
  }
}

extension View {
  /// A round button at the bottom of a message list, shown while its end (the row with id
  /// "bottom") is off screen, that scrolls back there and follows the list again. From
  /// iOS 18 it also owns `atBottom`: the user's scrolling sets it, and while it holds the list
  /// stays on its end as content grows. Apply it to the `ScrollView` itself.
  @ViewBuilder
  func jumpToLatest(_ atBottom: Binding<Bool>, proxy: ScrollViewProxy) -> some View {
    if #available(iOS 18.0, *) {
      modifier(JumpToLatestByEdge(atBottom: atBottom, proxy: proxy))
    } else {
      modifier(JumpToLatest(atBottom: atBottom) { proxy.scrollTo("bottom", anchor: .bottom) })
    }
  }
}

extension View {
  /// A tap anywhere in the view puts the keyboard away, alongside whatever the tap does.
  func dismissesKeyboardOnTap() -> some View {
    simultaneousGesture(TapGesture().onEnded {
      UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    })
  }
}

/// Jumps by the scroll view's bottom edge rather than to a row: in a long lazy list,
/// `ScrollViewProxy.scrollTo` aims at estimated row heights and can stop short of the end.
/// The jump is not animated: an animated scroll across rows that are not laid out yet lands
/// on blank space until the list is touched again. Once the last rows have laid out, the
/// list settles on its end row.
///
/// It also keeps the list on its end while `atBottom` holds. Only the user's own scrolling
/// lets go of the end; the end coming back on screen any other way takes it again. Content
/// that grows under the end (a new message, a streaming reply, a card that grows, the
/// keyboard taking room) is not the user letting go, so the list scrolls down to show it
/// instead of leaving it below the screen.
@available(iOS 18.0, *)
private struct JumpToLatestByEdge: ViewModifier {
  @Binding var atBottom: Bool
  let proxy: ScrollViewProxy
  @State private var position = ScrollPosition()
  /// The user's finger, or the fling it left, moves the list.
  @State private var userScrolling = false

  func body(content: Content) -> some View {
    content
      .scrollPosition($position)
      .onScrollPhaseChange { _, phase in
        switch phase {
        case .tracking, .interacting, .decelerating: userScrolling = true
        case .idle, .animating: userScrolling = false
        @unknown default: userScrolling = false
        }
      }
      .onScrollGeometryChange(for: EndGap.self, of: EndGap.init) { old, new in
        if userScrolling {
          atBottom = new.distance <= EndGap.slack
        } else if !atBottom {
          // The end came back on screen without a scroll (the keyboard went away, content got
          // shorter): the list is at its end again, so it follows again.
          if new.distance <= EndGap.slack { atBottom = true }
        } else if new.distance > 0.5,
                  new.contentHeight != old.contentHeight || new.containerHeight != old.containerHeight {
          position.scrollTo(edge: .bottom)
        }
      }
      .modifier(JumpToLatest(atBottom: $atBottom) {
        position.scrollTo(edge: .bottom)
        Task { @MainActor in
          await Task.yield()
          proxy.scrollTo("bottom", anchor: .bottom)
        }
      })
  }
}

/// How far the scroll view's end is below the screen, and the sizes that move it.
@available(iOS 18.0, *)
private struct EndGap: Equatable {
  /// A list scrolled to within this of its end still counts as at the end.
  static let slack: CGFloat = 24
  let distance: CGFloat
  let contentHeight: CGFloat
  let containerHeight: CGFloat

  init(_ geometry: ScrollGeometry) {
    // `containerSize` leaves out the content insets (the bars over the list), while
    // `contentOffset` and `visibleRect` span the whole scroll view, so measure the end
    // against the visible rect.
    let end = geometry.contentSize.height + geometry.contentInsets.bottom
    distance = max(0, end - geometry.visibleRect.maxY)
    contentHeight = geometry.contentSize.height
    containerHeight = geometry.containerSize.height
  }
}

private struct JumpToLatest: ViewModifier {
  @Binding var atBottom: Bool
  /// Jumps to the end.
  let scroll: () -> Void

  func body(content: Content) -> some View {
    content
      .overlay(alignment: .bottom) {
        if !atBottom {
          Button {
            atBottom = true
            scroll()
          } label: {
            RoundIcon(systemName: "arrow.down", size: 36, iconSize: 13)
              .shadow(color: .black.opacity(0.1), radius: 6, y: 2)
              .contentShape(Circle())
          }
          .buttonStyle(PressStyle())
          .accessibilityLabel(Text("Jump to latest"))
          .padding(.bottom, 10)
          .transition(.opacity)
        }
      }
      .animation(.easeOut(duration: 0.15), value: atBottom)
  }
}
