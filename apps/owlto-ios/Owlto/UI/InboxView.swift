import SwiftUI

/// Everything waiting on the user on the Mac the app shows; the device chip at the top
/// switches Macs and marks one with something waiting. The first one is a card that can be
/// answered where it stands; the rest wait under it, and tapping one opens a sheet with the
/// details and the buttons.
struct InboxView: View {
  @Environment(RemoteHub.self) private var hub
  @State private var selected: AttentionItem?
  @State private var error: String?
  @State private var split = ColumnSplit(leading: 0, gap: 0)
  @Environment(\.horizontalSizeClass) private var sizeClass

  var body: some View {
    let items = hub.shownAttention
    ScrollView {
      VStack(alignment: .leading, spacing: 12) {
        DeviceHead()
        PageHeader(title: "Needs You", count: items.isEmpty ? nil : items.count, settings: false)
        if sizeClass == .regular, items.count > 1, split.leading > 24 {
          // Room for two: a card on each side of the middle (an iPhone Duo's hinge), each
          // answered where it stands.
          HStack(alignment: .top, spacing: split.gap + 16) {
            column(items, offset: 0).frame(width: split.leading - 24)
            column(items, offset: 1).frame(maxWidth: .infinity)
          }
        } else if let first = items.first {
          DecisionCard(item: first, hostName: hostName(first), open: { selected = first }, onError: { error = $0 })
            // Room for the owl that looks over the card's top edge.
            .padding(.top, 56)
        } else {
          EmptyState(speaker: .dreaming, title: "Nothing needs you", message: "When a worker asks for approval or has a question, it shows up here.")
        }
        if items.count > 1, !(sizeClass == .regular && split.leading > 24) {
          SectionLabel("Next up").padding(.top, 10).padding(.horizontal, 4)
          ForEach(items.dropFirst()) { item in
            Button {
              selected = item
            } label: {
              AttentionRow(item: item, compact: true, hostName: hostName(item))
                .padding(12)
                .owlCard(Theme.card, radius: 20)
            }
            .buttonStyle(PressStyle())
          }
        }
      }
      .padding(.horizontal, 16)
      .padding(.top, 4)
      .padding(.bottom, 24)
    }
    .onGeometryChange(for: ColumnSplit.self, of: ColumnSplit.of) { split = $0 }
    .background(Theme.background)
    .navigationTitle("Needs You")
    .toolbar(.hidden, for: .navigationBar)
    .withoutSystemTabBar()
    .dock()
    .sheet(item: $selected) { AttentionSheet(item: $0) }
    .owltoDestinations()
    .errorToast($error)
    #if DEBUG
    .onChange(of: items.count, initial: true) { _, count in
      guard count > 0, DevLaunch.pendingOpen == "sheet" else { return }
      DevLaunch.pendingOpen = nil
      selected = items.first
    }
    #endif
  }

  /// Every other card, starting at `offset`.
  private func column(_ items: [AttentionItem], offset: Int) -> some View {
    VStack(spacing: 12) {
      ForEach(Array(items.enumerated()).filter { $0.offset % 2 == offset }.map(\.element)) { item in
        DecisionCard(item: item, hostName: hostName(item), open: { selected = item }, onError: { error = $0 })
          .padding(.top, 56)
      }
    }
  }

  /// The list is one Mac's, which the chip above names.
  private func hostName(_ item: AttentionItem) -> String? { nil }
}

/// The request at the head of the inbox, large enough to decide on: who asks, what for, the
/// command or change itself, and the answers. A question opens the sheet, where its options are.
struct DecisionCard: View {
  let item: AttentionItem
  var hostName: String?
  /// The asker's owl looking over the card's top edge; it needs room above the card.
  var showsOwl = true
  var open: () -> Void
  var onError: (String) -> Void
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack(alignment: .top) {
        Spacer(minLength: 0)
        StatusText(item.kindLabel, color: item.tint, tint: item.tintFill, font: .caption.weight(.semibold))
      }
      SectionLabel(verbatim: meta)
      Text(heading).displayFont(.title2.weight(.semibold), size: 24, relativeTo: .title2).foregroundStyle(Theme.foreground)
      switch item {
      case .request(let hostId, let worker, let sessionId, let request, _):
        requestBody(hostId: hostId, worker: worker, sessionId: sessionId, request: request)
      case .batch(let hostId, let router, let batch):
        batchBody(hostId: hostId, router: router, batch: batch)
      case .peerAsk(let hostId, let ask):
        PeerAskDecision(hostId: hostId, ask: ask, onError: onError)
      }
    }
    .padding(20)
    .frame(maxWidth: .infinity, alignment: .leading)
    .owlCard(Theme.card, radius: 28)
    // Behind the card, so only the owl's head shows over the edge.
    .background(alignment: .topLeading) {
      if showsOwl { OwlAvatar(speaker: item.speaker, size: 84).offset(x: 22, y: -56) }
    }
  }

  private var meta: String {
    let who: String
    switch item {
    case .request(_, let worker, _, _, _):
      let agent = worker.provider?.displayName ?? String(localized: "Agent")
      // The worker's name is the heading when the request has no title of its own.
      who = heading == worker.label ? agent : "\(agent) · \(worker.label)"
    case .batch(_, let router, _):
      who = router.title ?? String(localized: "New thread")
    case .peerAsk(let hostId, let ask):
      // Who asks whom: the other Mac, then the Mac the ask runs on.
      return PeerAskDecision.route(hub: hub, from: ask.deviceId, to: hostId)
    }
    return [who, hostName ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")
  }

  private var heading: String {
    switch item {
    case .request(_, _, _, let request, _):
      if request.kind == .question, let question = request.questions.first { return question.question }
      // A title that only repeats the kind says nothing the pill does not.
      if case .request(_, let worker, _, _, _) = item, request.title.isEmpty || request.title == item.kindLabel {
        return worker.label
      }
      return request.title
    case .batch(_, _, let batch):
      return String(localized: "\(batch.events) events were not confirmed")
    case .peerAsk(_, let ask):
      return ask.title
    }
  }

  @ViewBuilder
  private func requestBody(hostId: String, worker: Worker, sessionId: String, request: AgentRequest) -> some View {
    if request.kind == .question {
      Button(action: open) { Text("Choose an answer") }
        .buttonStyle(OwltoButtonStyle())
    } else {
      if !request.detail.isEmpty && request.detail != request.title {
        Text(request.detail)
          .font(request.kind == .command ? .footnote.monospaced() : .subheadline)
          .foregroundStyle(request.kind == .command ? Theme.onNight : Theme.foreground)
          .lineLimit(8)
          .textSelection(.enabled)
          .padding(12)
          .frame(maxWidth: .infinity, alignment: .leading)
          .background(request.kind == .command ? Theme.night : Theme.background, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
      }
      HStack(spacing: 10) {
        AsyncButton(role: .destructive, action: { try await respond(hostId, sessionId, request, "decline") }, onError: { onError(describe($0)) }) { Text("Decline") }
          .buttonStyle(OwltoButtonStyle(kind: .secondary, height: 52))
        AsyncButton(action: { try await respond(hostId, sessionId, request, "accept") }, onError: { onError(describe($0)) }) { Text("Allow") }
          .buttonStyle(OwltoButtonStyle(height: 52))
      }
      HStack {
        NavigationLink(value: WorkerRoute(hostId: hostId, workerId: worker.id)) {
          Text("View context ›").font(.footnote.weight(.semibold)).frame(minHeight: 44)
        }
        Spacer(minLength: 8)
        AsyncButton(action: { try await respond(hostId, sessionId, request, "cancel") }, onError: { onError(describe($0)) }) {
          Text("Stop the turn").font(.footnote.weight(.semibold)).frame(minHeight: 44)
        }
      }
      .foregroundStyle(Theme.foreground)
    }
  }

  @ViewBuilder
  private func batchBody(hostId: String, router: Router, batch: UnknownBatch) -> some View {
    Text("Owlto restarted on the Mac before the Router confirmed it got these events. Resending may show the Router a message twice; dropping means it never learns about them.")
      .font(.subheadline)
      .foregroundStyle(Theme.secondary)
    HStack(spacing: 10) {
      AsyncButton(action: { try await resolve(hostId, router, batch, "ignore") }, onError: { onError(describe($0)) }) { Text("Drop") }
        .buttonStyle(OwltoButtonStyle(kind: .secondary, height: 52))
      AsyncButton(action: { try await resolve(hostId, router, batch, "retry") }, onError: { onError(describe($0)) }) { Text("Resend") }
        .buttonStyle(OwltoButtonStyle(height: 52))
    }
    NavigationLink(value: ThreadRoute(hostId: hostId, routerId: router.id)) {
      Text("Open the thread ›").font(.footnote.weight(.semibold)).frame(minHeight: 44)
    }
    .foregroundStyle(Theme.foreground)
  }

  private func respond(_ hostId: String, _ sessionId: String, _ request: AgentRequest, _ decision: String) async throws {
    try await hub.perform(hostId, "respond", ["sessionId": sessionId, "requestId": request.id, "decision": decision])
  }

  private func resolve(_ hostId: String, _ router: Router, _ batch: UnknownBatch, _ decision: String) async throws {
    try await hub.perform(hostId, "resolveBatch", ["routerId": router.id, "batchId": batch.id, "decision": decision])
  }
}

extension AttentionItem {
  var speaker: OwlSpeaker {
    switch self {
    case .request(_, let worker, _, _, _): return OwlSpeaker(worker.provider)
    case .batch, .peerAsk: return .router
    }
  }

  var kindLabel: String {
    switch self {
    case .request(_, _, _, let request, _):
      switch request.kind {
      case .command: return String(localized: "Run a command")
      case .files: return String(localized: "Change files")
      case .permissions: return String(localized: "Permissions")
      case .question: return String(localized: "Has a question")
      case .unknown: return String(localized: "Needs you")
      }
    case .batch: return String(localized: "Delivery unknown")
    case .peerAsk: return String(localized: "Request from another device")
    }
  }

  var summary: String {
    switch self {
    case .request(_, _, _, let request, _):
      if request.kind == .question, let question = request.questions.first { return question.question }
      return request.detail.isEmpty ? request.title : request.detail
    case .batch(_, _, let batch):
      return String(localized: "\(batch.events) events: resend or drop?")
    case .peerAsk:
      return String(localized: "Waiting for approval")
    }
  }

  var threadTitle: String {
    switch self {
    case .request(_, let worker, _, _, _): return worker.label
    case .batch(_, let router, _): return router.title ?? String(localized: "New thread")
    case .peerAsk(_, let ask): return ask.title
    }
  }

  var tint: Color {
    switch self {
    case .request(_, _, _, let request, _): return request.kind == .question ? Theme.info : Theme.warning
    case .batch: return Theme.secondary
    case .peerAsk: return Theme.warning
    }
  }

  /// The fill behind `kindLabel` in Doodle's outlined pill.
  var tintFill: Color {
    switch self {
    case .request(_, _, _, let request, _): return request.kind == .question ? Theme.infoTint : Theme.warningTint
    case .batch: return Theme.chip
    case .peerAsk: return Theme.warningTint
    }
  }

  var dot: Color {
    switch self {
    case .request(_, _, _, let request, _): return request.kind == .question ? Theme.infoDot : Theme.warningDot
    case .batch: return Theme.connector
    case .peerAsk: return Theme.warningDot
    }
  }
}

/// A short row: who, what kind, one line of what.
struct AttentionRow: View {
  let item: AttentionItem
  var compact = false
  var extra = 0
  var hostName: String?
  @Environment(\.skin) private var skin

  var body: some View {
    HStack(spacing: 12) {
      OwlAvatar(speaker: item.speaker, size: compact ? 32 : 40).statusBadge(item.dot, size: compact ? 10 : 12)
      VStack(alignment: .leading, spacing: 3) {
        HStack(alignment: .firstTextBaseline) {
          Text(item.threadTitle).font((compact ? Font.subheadline : .body).weight(skin == .doodle ? .heavy : .semibold)).lineLimit(1)
          Spacer(minLength: 8)
          if let hostName { Text(hostName).font(.caption).foregroundStyle(Theme.tertiary) }
          if extra > 0 { Text("+\(extra)").font(.caption.weight(.semibold)).foregroundStyle(Theme.secondary) }
        }
        (Text(item.kindLabel).foregroundStyle(item.tint).fontWeight(.semibold) + Text(" · ") + Text(item.summary))
          .font(compact ? .caption : .subheadline)
          .foregroundStyle(Theme.secondary)
          .lineLimit(1)
      }
      Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Theme.tertiary)
    }
    .padding(.vertical, compact ? 0 : 6)
    .contentShape(Rectangle())
  }
}

/// The details of one item and every way to answer it.
struct AttentionSheet: View {
  let item: AttentionItem
  @Environment(RemoteHub.self) private var hub
  @Environment(\.dismiss) private var dismiss
  @State private var error: String?
  @State private var answers: [String: String] = [:]
  @Environment(\.skin) private var skin

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 18) {
          header
          switch item {
          case .request(let hostId, let worker, let sessionId, let request, _):
            requestBody(hostId: hostId, worker: worker, sessionId: sessionId, request: request)
          case .batch(let hostId, let router, let batch):
            batchBody(hostId: hostId, router: router, batch: batch)
          case .peerAsk(let hostId, let ask):
            PeerAskDecision(hostId: hostId, ask: ask, onError: { error = $0 }, done: { dismiss() })
          }
          if let error {
            Label(error, systemImage: "exclamationmark.circle").font(.footnote).foregroundStyle(Theme.danger)
          }
        }
        .padding(20)
      }
      .background(skin == .doodle ? Theme.background : Theme.elevated)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button {
            dismiss()
          } label: {
            Image(systemName: "xmark")
          }
          .accessibilityLabel(Text("Close"))
        }
      }
      .owltoDestinations()
    }
    .presentationDetents([.medium, .large])
    .presentationDragIndicator(.visible)
  }

  private var header: some View {
    HStack(spacing: 12) {
      OwlAvatar(speaker: item.speaker, size: 48)
      VStack(alignment: .leading, spacing: 4) {
        StatusText(item.kindLabel, color: item.tint, tint: item.tintFill, font: .caption.weight(.semibold))
        Text(heading).displayFont(.title3.weight(.semibold), size: 22, relativeTo: .title3)
        Text(meta).font(.footnote).foregroundStyle(Theme.secondary).lineLimit(1)
      }
    }
  }

  private var heading: String {
    switch item {
    case .request(_, let worker, _, let request, _):
      let agent = worker.provider?.displayName ?? String(localized: "Agent")
      return request.kind == .question ? String(localized: "\(agent) has a question") : String(localized: "\(agent) needs approval")
    case .batch(_, _, let batch):
      return String(localized: "\(batch.events) events were not confirmed")
    case .peerAsk(let hostId, let ask):
      return PeerAskDecision.route(hub: hub, from: ask.deviceId, to: hostId)
    }
  }

  private var meta: String {
    let host = hub.hosts.first { $0.deviceId == item.hostId }?.name ?? ""
    return [item.threadTitle, host].filter { !$0.isEmpty }.joined(separator: " · ")
  }

  @ViewBuilder
  private func requestBody(hostId: String, worker: Worker, sessionId: String, request: AgentRequest) -> some View {
    if request.kind == .question {
      ForEach(request.questions) { question in
        VStack(alignment: .leading, spacing: 10) {
          if !question.header.isEmpty { Text(question.header).font(.caption.weight(.semibold)).foregroundStyle(Theme.tertiary) }
          Text(question.question).font(.body)
          if let options = question.options, !options.isEmpty {
            ForEach(options, id: \.label) { option in
              let chosen = answers[question.id] == option.label
              Button {
                answers[question.id] = option.label
              } label: {
                HStack(alignment: .top, spacing: 10) {
                  Image(systemName: chosen ? "largecircle.fill.circle" : "circle").foregroundStyle(chosen ? Theme.accent : Theme.tertiary)
                  VStack(alignment: .leading, spacing: 2) {
                    Text(option.label).font(.subheadline.weight(.medium))
                    if !option.description.isEmpty { Text(option.description).font(.caption).foregroundStyle(Theme.secondary) }
                  }
                  Spacer(minLength: 0)
                }
                .padding(12)
                .owlCard(chosen && skin == .doodle ? Theme.fill : Theme.elevated, stroke: chosen ? Theme.accent : Theme.border, shadow: chosen ? 3 : 0)
              }
              .buttonStyle(.plain)
            }
          }
          answerField(question)
        }
      }
      HStack(spacing: 10) {
        AsyncButton(action: { try await respond(hostId, sessionId, request, "decline") }, onError: { error = describe($0) }) { Text("Skip") }
          .buttonStyle(OwltoButtonStyle(kind: .secondary))
        AsyncButton(action: { try await respond(hostId, sessionId, request, "accept", answers: request.questions) }, onError: { error = describe($0) }) { Text("Answer") }
          .buttonStyle(OwltoButtonStyle())
          .disabled(request.questions.contains { (answers[$0.id] ?? "").trimmingCharacters(in: .whitespaces).isEmpty })
      }
    } else {
      if !request.title.isEmpty && request.title != request.detail {
        Text(request.title).font(.subheadline.weight(.medium))
      }
      if !request.detail.isEmpty {
        Text(request.detail)
          .font(request.kind == .command ? .footnote.monospaced() : .subheadline)
          .textSelection(.enabled)
          .padding(12)
          .frame(maxWidth: .infinity, alignment: .leading)
          .owlCard(Theme.code, radius: 10)
      }
      VStack(spacing: 10) {
        AsyncButton(action: { try await respond(hostId, sessionId, request, "accept") }, onError: { error = describe($0) }) { Text("Allow") }
          .buttonStyle(OwltoButtonStyle())
        HStack(spacing: 10) {
          AsyncButton(action: { try await respond(hostId, sessionId, request, "cancel") }, onError: { error = describe($0) }) { Text("Stop the turn") }
            .buttonStyle(OwltoButtonStyle(kind: .secondary, height: 44))
          AsyncButton(role: .destructive, action: { try await respond(hostId, sessionId, request, "decline") }, onError: { error = describe($0) }) { Text("Decline") }
            .buttonStyle(OwltoButtonStyle(kind: .danger, height: 44))
        }
      }
    }
    NavigationLink(value: WorkerRoute(hostId: hostId, workerId: worker.id)) {
      Text("View context ›").font(.footnote.weight(.semibold))
    }
  }

  @ViewBuilder
  private func answerField(_ question: Question) -> some View {
    let binding = Binding(get: { answers[question.id] ?? "" }, set: { answers[question.id] = $0 })
    let placeholder = question.options?.isEmpty == false ? String(localized: "Or type another answer…") : String(localized: "Your answer")
    Group {
      if question.isSecret == true {
        SecureField(placeholder, text: binding)
      } else {
        TextField(placeholder, text: binding, axis: .vertical)
      }
    }
    .padding(12)
    .owlCard(Theme.elevated, stroke: Theme.border, shadow: 0)
    .tint(skin == .doodle ? Theme.doodleAmber : nil)
  }

  private func respond(_ hostId: String, _ sessionId: String, _ request: AgentRequest, _ decision: String, answers questions: [Question] = []) async throws {
    error = nil
    var params: [String: Any] = ["sessionId": sessionId, "requestId": request.id, "decision": decision]
    if !questions.isEmpty {
      params["answers"] = Dictionary(uniqueKeysWithValues: questions.map { ($0.id, [answers[$0.id] ?? ""]) })
    }
    try await hub.perform(hostId, "respond", params)
    dismiss()
  }

  @ViewBuilder
  private func batchBody(hostId: String, router: Router, batch: UnknownBatch) -> some View {
    Text("Owlto restarted on the Mac before the Router confirmed it got these events. Resending may show the Router a message twice; dropping means it never learns about them.")
      .font(.subheadline)
    HStack(spacing: 10) {
      AsyncButton(action: { try await resolve(hostId, router, batch, "ignore") }, onError: { error = describe($0) }) { Text("Drop") }
        .buttonStyle(OwltoButtonStyle(kind: .secondary))
      AsyncButton(action: { try await resolve(hostId, router, batch, "retry") }, onError: { error = describe($0) }) { Text("Resend") }
        .buttonStyle(OwltoButtonStyle())
    }
    NavigationLink(value: ThreadRoute(hostId: hostId, routerId: router.id)) {
      Text("Open the thread ›").font(.footnote.weight(.semibold))
    }
  }

  private func resolve(_ hostId: String, _ router: Router, _ batch: UnknownBatch, _ decision: String) async throws {
    error = nil
    try await hub.perform(hostId, "resolveBatch", ["routerId": router.id, "batchId": batch.id, "decision": decision])
    dismiss()
  }
}
