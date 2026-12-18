import SwiftUI

/// A Mac that runs one conversation, shown the way the Mac shows it: every thread's messages
/// in one list in time order, a wavy line and the time where the list moves to another
/// thread, and one message field. What the user writes goes to the Mac's message router,
/// which places it in a thread or asks first; its question's answers are buttons. A row of
/// channels above the list switches to a channel: a conversation of its own, with its own
/// message router and instructions.
struct SingleConversationView: View {
  let hostId: String
  /// The channel shown, or nil for the Mac's main conversation.
  let channelId: String?
  /// Switches to a channel, or back to the main conversation with nil.
  var pick: (String?) -> Void
  @Environment(RemoteHub.self) private var hub
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var compose = ComposeDraft()
  @State private var focusRequest = 0
  @State private var expandedSteps: Set<String> = []
  @State private var atBottom = true
  @State private var loading = true
  @State private var showOwls = false
  @State private var error: String?
  @State private var notice: String?
  /// The inbox the first message made, until the Mac's event lists it.
  @State private var madeInbox: String?
  /// How many threads the list holds besides the inbox; scrolling near the top adds a page.
  @State private var limit = MergedConversation.page
  /// How many of them the list draws: a page joins only once all its threads have loaded,
  /// so the list grows once instead of thread by thread.
  @State private var shownLimit = MergedConversation.page
  /// The row that was on top when older threads were asked for, kept in place as they load.
  @State private var keepRow: String?
  /// The first page is drawn. The scroll view starts over then, so it opens at the end of
  /// the real conversation rather than of the loading spinner.
  @State private var ready = false

  private var store: HostStore? { hub.stores[hostId] }

  var body: some View {
    let (threads, more) = MergedConversation.threads(store?.routers ?? [], hostId: hostId, channelId: channelId, limit: limit)
    // The Mac's inbox, or the channel's: where this list's messages go.
    let inbox = threads.first(where: \.takesMessages)
    let items = store?.threadItems ?? [:]
    // Only threads whose items are here: one that joins (the router just started it) shows
    // once it has loaded, not as an empty run first.
    let shown = MergedConversation.threads(store?.routers ?? [], hostId: hostId, channelId: channelId, limit: shownLimit).threads
      .filter { items[$0.id] != nil }
    // The first threads show together once all have loaded, so the list does not grow row by
    // row under the user; older ones loaded later join the rows already there.
    let rows: [MergedRow] = loading && keepRow == nil
      ? []
      : MergedRow.build(MergedConversation.segments(shown, items: items), inbox: inbox, items: items)
    let working = threads.filter { !$0.takesMessages && $0.isRunning }
    let routing = inbox?.isRunning == true
    ScrollViewReader { proxy in
      ScrollView {
        ConversationStack {
          if more && !rows.isEmpty {
            // Reaching the top brings in the next page of older threads.
            ProgressView()
              .frame(maxWidth: .infinity)
              .onScrolledIntoView {
                guard !loading, keepRow == nil else { return }
                keepRow = rows.first?.id
                loading = true
                limit += MergedConversation.page
              }
          }
          if loading && keepRow == nil {
            ProgressView().frame(maxWidth: .infinity).padding(.top, 40)
          } else if rows.isEmpty {
            EmptyState(title: "Say what you need", message: "Each message goes to the thread it belongs to. When it is not clear which, you are asked first.")
          }
          ForEach(rows) { row in
            self.row(row).id(row.id)
          }
          ForEach(rows.isEmpty ? [Router]() : working) { router in
            workingRow(quote: MergedConversation.quote(items[router.id]))
          }
          if routing && !rows.isEmpty && working.isEmpty { routingRow }
          Color.clear.frame(height: 1).id("bottom").followingBottom($atBottom)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 16)
        // A plain stack is as wide as its widest row (a fixed-size status pill at the largest
        // text sizes can pass the screen's edge); the column keeps the screen's width and any
        // overflow runs off the trailing edge, as it does in a lazy stack.
        .containerRelativeFrame(.horizontal, alignment: .leading)
        .clipped()
      }
      .scrollDismissesKeyboard(.interactively)
      .opensAtEnd()
      .id(ready)
      .onChange(of: FollowKey(rows: rows, working: working.count, routing: routing)) {
        if atBottom && keepRow == nil { proxy.scrollTo("bottom", anchor: .bottom) }
      }
      // Older threads grow the list above what the user reads; it stays where it was.
      .onChange(of: rows.count) {
        if let keepRow { proxy.scrollTo(keepRow, anchor: .top) }
      }
      .onAppear { proxy.scrollTo("bottom", anchor: .bottom) }
      .jumpToLatest($atBottom, proxy: proxy)
      .dismissesKeyboardOnTap()
      // The first load done: open at the end.
      .onChange(of: loading) { _, now in
        guard !now, keepRow == nil else { return }
        atBottom = true
        Task { @MainActor in proxy.scrollTo("bottom", anchor: .bottom) }
      }
    }
    .safeAreaInset(edge: .top, spacing: 0) { head }
    .background(Theme.background)
    .navigationTitle("Threads")
    .toolbar(.hidden, for: .navigationBar)
    .withoutSystemTabBar()
    .dock { composer }
    // Loads again when a thread joins the list, such as one the router just started, and
    // once the Mac's snapshot is in: the tab can open from the mode the phone remembered,
    // before the Mac has listed any thread.
    .task(id: threads.map(\.id) + [store?.loaded == true ? "loaded" : "waiting"]) {
      guard store?.loaded == true else { return }
      // The page's threads load side by side; the list draws them together once all are in.
      let missing = threads.filter { items[$0.id] == nil }.map(\.id)
      let failure = await withTaskGroup(of: Error?.self) { group in
        for routerId in missing {
          group.addTask { @MainActor in
            do {
              try await hub.openThread(hostId, routerId)
              return nil
            } catch {
              return error
            }
          }
        }
        var first: Error?
        for await error in group where first == nil { first = error }
        return first
      }
      if let failure { error = describe(failure) }
      shownLimit = limit
      loading = false
      ready = true
      if keepRow != nil {
        // Lets the last rows lay out before the list lets go of the row it kept in place.
        try? await Task.sleep(nanoseconds: 300_000_000)
        keepRow = nil
      }
    }
    .onDisappear {
      for router in threads { hub.closeThread(hostId, router.id) }
    }
    // A channel archived or deleted, here or on the Mac, leaves for the main conversation.
    .onChange(of: channel?.id) { before, now in
      if before != nil && now == nil { pick(nil) }
    }
    .sheet(isPresented: $showOwls) {
      NavigationStack { AllOwlsView(hostIds: [hostId]).owltoDestinations() }
    }
    .errorToast($error)
    .noticeToast($notice)
  }

  private var head: some View {
    let roost = store.map { Roost(store: $0) }
    return VStack(spacing: 10) {
      DeviceHead()
      if let roost, !roost.owls.isEmpty {
        SlimRoost(roost: roost) { showOwls = true }
      }
      if let store {
        ChannelStrip(store: store, selected: channelId, pick: pick, onError: { error = describe($0) })
      }
    }
    .padding(.horizontal, 16)
    .padding(.top, 4)
    .padding(.bottom, 8)
    .background(Theme.background)
  }

  @ViewBuilder
  private var composer: some View {
    if hub.status(of: hostId) == .offline && hub.host(hostId)?.relay == nil {
      OfflineComposerBar(hostId: hostId)
    } else {
      @Bindable var compose = compose
      Composer(
        text: $compose.text,
        placeholder: placeholder,
        sendLabel: "Send",
        send: { try await send(compose.text) },
        onError: { error = describe($0) },
        attachments: $compose.attachments,
        quotes: $compose.quotes,
        focusRequest: focusRequest
      )
    }
  }

  private var placeholder: LocalizedStringKey {
    if let name = channel?.channel?.name { return "Message #\(name)" }
    guard let name = hub.host(hostId)?.name else { return "Message the Router…" }
    return "Message \(name)…"
  }

  /// The channel shown, while the Mac lists it.
  private var channel: Router? {
    channelId.flatMap { id in store?.channels.first { $0.id == id } }
  }

  @ViewBuilder
  private func row(_ row: MergedRow) -> some View {
    switch row.kind {
    case .divider(let at):
      ThreadDivider(at: at)
    case .entry(let entry, let follows):
      TimelineRow(
        hostId: hostId,
        entry: entry,
        follows: follows,
        expandedSteps: $expandedSteps,
        quote: addQuote,
        onError: { error = describe($0) }
      )
    case .choices(let choices):
      QuestionChoices(choices: choices) { choice in
        try await send(choice, typed: false)
      } onError: { error = describe($0) }
      .padding(.leading, 38)
    case .failure(let failure):
      RouterFailureRow(failure: failure)
    }
  }

  /// A thread at work, named by the start of the user's latest message there.
  private func workingRow(quote: String?) -> some View {
    HStack(spacing: 10) {
      OwlAvatar(speaker: .router, working: true, size: 28)
      WorkingDots(speaker: .router)
      if let quote {
        Text(verbatim: quote).font(.footnote).foregroundStyle(Theme.secondary).lineLimit(1)
      }
      Spacer(minLength: 0)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text("Router is working…"))
    .accessibilityValue(Text(verbatim: quote ?? ""))
  }

  /// The message router placing the user's message, drawn as any Router at work.
  private var routingRow: some View {
    HStack(spacing: 10) {
      OwlAvatar(speaker: .router, working: true, size: 28)
      WorkingDots(speaker: .router)
      Spacer(minLength: 0)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text("Router is working…"))
  }

  private func addQuote(_ text: String) {
    guard compose.quotes.count < DraftQuote.limit else {
      error = String(localized: "A message can quote up to 4 passages.")
      return
    }
    compose.quotes.append(DraftQuote(text: text))
    focusRequest += 1
  }

  /// Sends to the channel's inbox, or to the Mac's, which the Mac makes on the first message:
  /// a thread without a project is the inbox on a Mac that runs one conversation. A picked
  /// answer goes alone, leaving the draft as it is.
  private func send(_ value: String, typed: Bool = true) async throws {
    let body = typed ? DraftQuote.message(compose.quotes, text: value.trimmingCharacters(in: .whitespacesAndNewlines)) : value
    guard !body.isEmpty || (typed && !compose.attachments.isEmpty) else { return }
    let inboxId: String
    if let channelId {
      inboxId = channelId
    } else if let id = store?.inbox?.id ?? madeInbox {
      inboxId = id
    } else {
      let router: Router = try await hub.request(hostId, "createThread", ["projectId": NSNull()])
      madeInbox = router.id
      inboxId = router.id
    }
    var params: [String: Any] = ["routerId": inboxId, "commandId": UUID().uuidString.lowercased(), "text": body]
    if typed {
      let staged = try await PendingAttachment.stage(compose.attachments, hub: hub, hostId: hostId)
      if !staged.isEmpty { params["attachments"] = staged }
    }
    let queued = try await hub.sendRouter(hostId, params)
    if typed { compose.clear() }
    atBottom = true
    if queued { notice = String(localized: "The Mac is offline. The message waits on the relay and is sent when the Mac is back.") }
  }

  /// What moves the list's end: rows coming and going, the last one streaming, and threads
  /// starting or stopping.
  private struct FollowKey: Equatable {
    let count: Int
    let lastId: String?
    let lastLength: Int
    let working: Int
    let routing: Bool

    init(rows: [MergedRow], working: Int, routing: Bool) {
      count = rows.count
      lastId = rows.last?.id
      lastLength = rows.last?.length ?? 0
      self.working = working
      self.routing = routing
    }
  }
}

/// What the message field holds. The field stands in the dock's bar, which the dock modifier
/// draws apart from this page, so a `@State` string bound into it did not reach the field when
/// the page cleared it after a send. An observed object does: the field reads it directly and
/// redraws whenever it changes, wherever it is drawn.
@MainActor
@Observable
private final class ComposeDraft {
  var text = ""
  var attachments: [PendingAttachment] = []
  var quotes: [DraftQuote] = []

  func clear() {
    text = ""
    attachments = []
    quotes = []
  }
}

/// One row of the merged list.
struct MergedRow: Identifiable {
  enum Kind {
    case divider(at: String)
    case entry(TimelineEntry, follows: Bool)
    case choices([String])
    case failure(Failure)
  }

  let id: String
  let kind: Kind
  /// How much text the row holds, so a streaming reply keeps the list at its end.
  var length = 0

  /// The segments' entries with a divider between threads, the router's open question's
  /// answers under it, and each thread's failure after its last run.
  static func build(_ segments: [MergedConversation.Segment], inbox: Router?, items: [String: [ThreadItem]]) -> [MergedRow] {
    let question = inbox.flatMap { MergedConversation.openQuestion(items[$0.id]) }
    var rows: [MergedRow] = []
    let divided = MergedConversation.dividers(segments)
    for (index, segment) in segments.enumerated() {
      if divided[index] { rows.append(MergedRow(id: "divider-\(segment.id)", kind: .divider(at: segment.at))) }
      let entries = TimelineEntry.build(segment.items)
      for (position, entry) in entries.enumerated() {
        let follows = position > 0 && entries[position - 1].continuesRouterTurn
        rows.append(MergedRow(id: "\(segment.router.id)/\(entry.id)", kind: .entry(entry, follows: follows), length: entry.length))
        if let question, segment.router.id == inbox?.id, entry.contains(question.id), let choices = question.choices {
          rows.append(MergedRow(id: "choices-\(question.id)", kind: .choices(choices)))
        }
      }
      if segment.last, !segment.router.isRunning, let failure = segment.router.error {
        rows.append(MergedRow(id: "failure-\(segment.router.id)", kind: .failure(failure)))
      }
    }
    return rows
  }
}

private extension TimelineEntry {
  func contains(_ itemId: String) -> Bool {
    switch kind {
    case .user(let item), .forward(let item), .peer(let item), .directed(let item): return item.id == itemId
    case .router(let items), .steps(let items): return items.contains { $0.id == itemId }
    case .dispatch: return false
    }
  }

  var length: Int {
    switch kind {
    case .user(let item), .forward(let item), .peer(let item), .directed(let item): return item.text.count
    case .router(let items), .steps(let items): return items.reduce(0) { $0 + $1.text.count + $1.detail.count }
    case .dispatch(let ids): return ids.count
    }
  }
}

/// Where the list moves to another thread: a wavy line on each side of the time, no title.
struct ThreadDivider: View {
  let at: String

  var body: some View {
    HStack(spacing: 10) {
      Wave().stroke(Theme.connector, style: StrokeStyle(lineWidth: 1.5, lineCap: .round)).frame(height: 6)
      Text(verbatim: label).font(OwlFont.mono).foregroundStyle(Theme.secondary).fixedSize()
      Wave().stroke(Theme.connector, style: StrokeStyle(lineWidth: 1.5, lineCap: .round)).frame(height: 6)
    }
    .padding(.vertical, 4)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text("Another thread, \(label)"))
  }

  private var label: String {
    guard let date = RelativeTime.date(at) else { return "" }
    if Calendar.current.isDateInToday(date) {
      return date.formatted(date: .omitted, time: .shortened)
    }
    return date.formatted(.dateTime.month(.abbreviated).day().hour().minute())
  }
}

/// A sine line across its frame, one bump every 8 points, as the desktop's divider draws it.
private struct Wave: Shape {
  func path(in rect: CGRect) -> Path {
    var path = Path()
    let period: CGFloat = 8
    let amplitude = rect.height / 2
    path.move(to: CGPoint(x: rect.minX, y: rect.midY))
    var x: CGFloat = 0
    while x <= rect.width {
      path.addLine(to: CGPoint(x: rect.minX + x, y: rect.midY - amplitude * sin(x / period * 2 * .pi)))
      x += 1
    }
    return path
  }
}

/// The message router's open question's answers, each sent as the reply when tapped.
struct QuestionChoices: View {
  let choices: [String]
  var choose: (String) async throws -> Void
  var onError: (Error) -> Void

  var body: some View {
    FlowChoices {
      ForEach(choices, id: \.self) { choice in
        AsyncButton(action: { try await choose(choice) }, onError: onError) {
          Text(verbatim: choice)
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Theme.foreground)
            .lineLimit(2)
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 14)
            .frame(minHeight: 40)
            .owlCard(Theme.background, radius: 20, stroke: Theme.border, shadow: 0)
            .frame(minHeight: 44)
        }
        .buttonStyle(PressStyle())
      }
    }
  }
}

/// Lays its views out in rows, wrapping to the next row when one does not fit.
private struct FlowChoices: Layout {
  var spacing: CGFloat = 8

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? .infinity
    var x: CGFloat = 0
    var y: CGFloat = 0
    var row: CGFloat = 0
    var widest: CGFloat = 0
    for view in subviews {
      let size = view.sizeThatFits(ProposedViewSize(width: width, height: nil))
      if x > 0 && x + size.width > width {
        y += row + spacing
        x = 0
        row = 0
      }
      x += size.width + spacing
      widest = max(widest, x - spacing)
      row = max(row, size.height)
    }
    return CGSize(width: min(widest, width), height: y + row)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    var x = bounds.minX
    var y = bounds.minY
    var row: CGFloat = 0
    for view in subviews {
      let size = view.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
      if x > bounds.minX && x + size.width > bounds.maxX {
        y += row + spacing
        x = bounds.minX
        row = 0
      }
      view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
      x += size.width + spacing
      row = max(row, size.height)
    }
  }
}

/// The owls that are out, as a slim strip of night sky over the conversation; it opens the
/// list of every owl.
struct SlimRoost: View {
  let roost: Roost
  var open: () -> Void

  private static let shown = 3

  var body: some View {
    Button(action: open) {
      HStack(spacing: 10) {
        HStack(spacing: -8) {
          ForEach(roost.owls.prefix(Self.shown)) { owl in
            OwlAvatar(speaker: OwlSpeaker(owl.worker.provider), working: owl.worker.isWorking, size: 26)
              .padding(2)
              .background(owl.needsYou ? Theme.moon : Theme.onNight, in: Circle())
          }
        }
        Text("\(roost.owls.count) owls at work")
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(Theme.onNight)
          .lineLimit(1)
        Spacer(minLength: 8)
        HStack(spacing: 4) {
          Text("All")
          Image(systemName: "chevron.right").font(.caption2.weight(.bold))
        }
        .font(.footnote.weight(.semibold))
        .foregroundStyle(Theme.onNight)
        .padding(.horizontal, 10)
        .frame(height: 28)
        .background(Theme.nightRaised, in: Capsule())
      }
      .padding(.leading, 10)
      .padding(.trailing, 8)
      .frame(minHeight: 48)
      .background(Theme.night)
      .overlay(alignment: .topTrailing) {
        Circle().fill(Theme.moon).frame(width: 36, height: 36).offset(x: 10, y: -18).accessibilityHidden(true)
      }
      .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
      .contentShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
    }
    .buttonStyle(PressStyle())
    .accessibilityLabel(Text("\(roost.owls.count) owls at work"))
    .accessibilityHint(Text("Shows every owl"))
  }
}

private extension View {
  /// Keeps `atBottom` in step with whether the list's end is on screen, from iOS 18.
  @ViewBuilder
  func followingBottom(_ atBottom: Binding<Bool>) -> some View {
    if #available(iOS 18.0, *) {
      onScrollVisibilityChange(threshold: 0.01) { visible in
        atBottom.wrappedValue = visible
      }
    } else {
      self
    }
  }
}

private extension View {
  /// Opens a scroll view at the end of its content instead of scrolling there after the
  /// first draw. Only the first offset: growth later leaves the reader where they are.
  @ViewBuilder
  func opensAtEnd() -> some View {
    if #available(iOS 18.0, *) {
      defaultScrollAnchor(.bottom, for: .initialOffset)
    } else {
      self
    }
  }
}

/// The conversation's column. From iOS 18 a plain stack: every row is laid out, so opening at
/// the end or jumping there lands exactly on the last rows. A lazy stack guesses the height of
/// rows it has not drawn (on a phone, three to four times too tall) and shows blank space at
/// the guessed end until the list is scrolled. Pages are small (`MergedConversation.page`
/// threads each), so drawing them all is cheap. Before iOS 18 there is no scroll visibility
/// to page by, so the lazy stack stays.
private struct ConversationStack<Content: View>: View {
  @ViewBuilder var content: Content

  var body: some View {
    if #available(iOS 18.0, *) {
      VStack(alignment: .leading, spacing: 18) { content }
    } else {
      LazyVStack(alignment: .leading, spacing: 18) { content }
    }
  }
}

private extension View {
  /// Runs `action` when the view scrolls onto the screen. In a plain stack `onAppear` fires
  /// for every row at once, so from iOS 18 this reads scroll visibility instead.
  @ViewBuilder
  func onScrolledIntoView(_ action: @escaping () -> Void) -> some View {
    if #available(iOS 18.0, *) {
      onScrollVisibilityChange(threshold: 0.01) { visible in
        if visible { action() }
      }
    } else {
      onAppear(perform: action)
    }
  }
}
