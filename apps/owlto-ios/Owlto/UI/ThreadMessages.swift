import SwiftUI
import UIKit

/// A passage of the thread the user quoted, waiting above the composer. Mirrors `DraftQuote`
/// in the desktop's `router/quotes.ts`: the phone quotes a whole message, as a long press has
/// no partial selection to offer.
struct DraftQuote: Identifiable, Equatable {
  /// Characters kept from one message, and quotes one message can carry; `QUOTE_LIMIT` and
  /// `DRAFT_QUOTE_LIMIT` on the desktop.
  static let textLimit = 1200
  static let limit = 4

  let id = UUID()
  let text: String

  init(text: String) {
    self.text = String(text.prefix(Self.textLimit))
  }

  /// The message as sent: each quote as a Markdown blockquote, then the user's text, the way
  /// the desktop's `withQuotes` writes it, so the Mac and its agents read it the same.
  static func message(_ quotes: [DraftQuote], text: String) -> String {
    var parts = quotes.map { quote in
      quote.text.split(separator: "\n", omittingEmptySubsequences: false)
        .map { $0.trimmingCharacters(in: .whitespaces).isEmpty ? ">" : "> \($0)" }
        .joined(separator: "\n")
    }
    if !text.isEmpty { parts.append(text) }
    return parts.joined(separator: "\n\n")
  }
}

/// The quotes above the composer, each with a button to take it off.
struct QuoteStrip: View {
  @Binding var quotes: [DraftQuote]

  var body: some View {
    if !quotes.isEmpty {
      VStack(alignment: .leading, spacing: 6) {
        ForEach(quotes) { quote in
          HStack(alignment: .top, spacing: 8) {
            Rectangle().fill(Theme.connector).frame(width: 3).clipShape(Capsule())
            Text(quote.text)
              .font(.footnote)
              .foregroundStyle(Theme.secondary)
              .lineLimit(2)
              .frame(maxWidth: .infinity, alignment: .leading)
            Button {
              quotes.removeAll { $0.id == quote.id }
            } label: {
              Image(systemName: "xmark.circle.fill").foregroundStyle(Theme.tertiary)
            }
            .accessibilityLabel(Text("Remove quote"))
          }
          .fixedSize(horizontal: false, vertical: true)
          .accessibilityElement(children: .combine)
        }
      }
      .padding(.horizontal, 16)
      .padding(.bottom, 6)
    }
  }
}

/// A user's message: quoted blocks (lines starting with `>`) set apart with a bar, then the
/// text, as the desktop's `UserText` splits it.
struct UserMessageText: View {
  let text: String

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      ForEach(Array(Self.parts(text).enumerated()), id: \.offset) { _, part in
        if part.quote {
          HStack(alignment: .top, spacing: 8) {
            Rectangle().fill(Theme.connector).frame(width: 3).clipShape(Capsule())
            Text(MarkdownText.attributed(part.text)).foregroundStyle(Theme.secondary)
          }
          .fixedSize(horizontal: false, vertical: true)
        } else {
          Text(MarkdownText.attributed(part.text)).tint(Theme.link)
        }
      }
    }
  }

  struct Part: Equatable {
    var quote: Bool
    var text: String
  }

  /// Splits on quoted lines, the way the desktop's `messageParts` does, dropping blank edges.
  static func parts(_ text: String) -> [Part] {
    var parts: [Part] = []
    for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
      let quoted = line.hasPrefix(">")
      var body = Substring(line)
      if quoted {
        body = body.dropFirst()
        if body.hasPrefix(" ") { body = body.dropFirst() }
      }
      if let last = parts.last, last.quote == quoted {
        parts[parts.count - 1].text += "\n" + body
      } else {
        parts.append(Part(quote: quoted, text: String(body)))
      }
    }
    return parts.compactMap { part in
      let trimmed = part.text.trimmingCharacters(in: .newlines)
      return trimmed.isEmpty ? nil : Part(quote: part.quote, text: trimmed)
    }
  }
}

/// The files a message carried, by name. Their bytes stay on the Mac, which has no remote
/// method to read them back, so the phone shows chips rather than thumbnails.
struct MessageAttachmentChips: View {
  let attachments: [Item.MessageAttachment]

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      ForEach(attachments) { attachment in
        HStack(spacing: 6) {
          Image(systemName: attachment.mimeType.hasPrefix("image/") ? "photo" : "doc")
            .foregroundStyle(Theme.secondary)
          Text(attachment.name).font(.footnote).lineLimit(1).truncationMode(.middle)
          Text(ByteCountFormatter.string(fromByteCount: Int64(attachment.size), countStyle: .file))
            .font(.caption2)
            .foregroundStyle(Theme.tertiary)
        }
        .padding(.horizontal, 10)
        .frame(minHeight: 30)
        .background(Theme.fill, in: Capsule())
        .accessibilityElement(children: .combine)
      }
    }
  }
}

/// A line naming where a user item came from: a scheduled run or GitHub activity.
struct MessageOriginLabel: View {
  let systemImage: String
  let text: String
  var link: URL?

  var body: some View {
    HStack(spacing: 6) {
      Image(systemName: systemImage)
      if let link {
        Link(text, destination: link).tint(Theme.link)
      } else {
        Text(text)
      }
    }
    .font(.caption)
    .foregroundStyle(Theme.secondary)
  }
}

/// Content brought from another thread: the user's note, then the frozen copy under where it
/// came from.
struct ForwardedMessage: View {
  let item: Item

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      if !item.detail.isEmpty {
        UserMessageText(text: item.detail)
          .padding(.horizontal, 12)
          .padding(.vertical, 9)
          .owlCard(Theme.userBubble, shadow: 0)
      }
      VStack(alignment: .leading, spacing: 6) {
        Label {
          Text("From \(item.forward?.title ?? String(localized: "New thread"))")
        } icon: {
          Image(systemName: "arrowshape.turn.up.right")
        }
        .font(.caption)
        .foregroundStyle(Theme.secondary)
        Text(item.text).font(.subheadline)
        if let branch = item.forward?.branch { Chip(text: branch, monospaced: true) }
      }
      .padding(.leading, 10)
      .overlay(alignment: .leading) {
        Rectangle().fill(Theme.connector).frame(width: 3).clipShape(Capsule())
      }
    }
  }
}

/// Cross-device collaboration in a thread: a message, ask, or reply between this Mac's
/// Router and another Mac's, as the desktop's `PeerMessage` shows it. An ask this Mac sent
/// is a request card with its track; an ask that waits for the user carries Allow and
/// Decline.
struct PeerMessage: View {
  let item: Item
  let hostId: String
  var onError: (Error) -> Void
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    if let peer = item.peer {
      if peer.kind == "ask", peer.direction == "out" {
        let link = peer.askId.flatMap { id in hub.askLinks.first { $0.id == id } }
        PeerRequestCard(
          toDeviceId: peer.deviceId,
          text: item.text,
          status: link?.status ?? PeerAskStatus(item: peer.status) ?? .sent,
          open: Self.route(link, to: peer.deviceId, hub: hub)
        )
      } else {
        quote(peer)
      }
    }
  }

  private func quote(_ peer: Item.PeerRef) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 6) {
        DeviceGlyphView(icon: hub.icon(peer.deviceId), size: 14)
        Text(verbatim: [Self.label(peer), Self.status(peer)].compactMap { $0 }.joined(separator: " · "))
      }
      .font(.caption)
      .foregroundStyle(Theme.secondary)
      Text(item.text).font(.subheadline)
      if peer.kind == "ask", peer.direction == "in", peer.status == "approval", let askId = peer.askId {
        HStack(spacing: 10) {
          AsyncButton(action: { try await resolve(askId, allow: false) }, onError: onError) { Text("Decline") }
            .buttonStyle(OwltoButtonStyle(kind: .secondary, height: 40))
          AsyncButton(action: { try await resolve(askId, allow: true) }, onError: onError) { Text("Allow") }
            .buttonStyle(OwltoButtonStyle(height: 40))
        }
        .padding(.top, 2)
      }
    }
    .padding(.leading, 10)
    .overlay(alignment: .leading) {
      Rectangle().fill(hub.icon(peer.deviceId).tone.color.opacity(0.5)).frame(width: 3).clipShape(Capsule())
    }
  }

  private func resolve(_ askId: String, allow: Bool) async throws {
    try await hub.perform(hostId, "resolvePeerAsk", ["askId": askId, "allow": allow] as [String: Any])
  }

  /// The thread that shows the ask on the Mac it went to, when the phone is paired with that
  /// Mac and has its side of the ask.
  static func route(_ link: PeerAskLink?, to deviceId: String, hub: RemoteHub) -> ThreadRoute? {
    guard hub.host(deviceId) != nil, let routerId = link?.toRouterId else { return nil }
    return ThreadRoute(hostId: deviceId, routerId: routerId)
  }

  static func label(_ peer: Item.PeerRef) -> String {
    switch (peer.kind, peer.direction) {
    case ("reply", _): return String(localized: "Reply from \(peer.name)")
    case ("ask", "in"): return String(localized: "\(peer.name) asks")
    case ("ask", _): return String(localized: "Asked \(peer.name)")
    case (_, "in"): return String(localized: "Message from \(peer.name)")
    default: return String(localized: "Message to \(peer.name)")
    }
  }

  static func status(_ peer: Item.PeerRef) -> String? {
    guard peer.kind != "message", let status = PeerAskStatus(item: peer.status), !status.label.isEmpty else { return nil }
    return status.label
  }
}

/// The Router's steps between messages, folded into a count that opens to one line per step,
/// the way the desktop shows each activity as one quiet line.
struct StepsRow: View {
  let items: [Item]
  @Binding var expanded: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Button {
        withAnimation(.easeOut(duration: 0.15)) { expanded.toggle() }
      } label: {
        HStack(spacing: 4) {
          Text("^[\(items.count) step](inflect: true)")
          Image(systemName: "chevron.right")
            .font(.caption2.weight(.semibold))
            .rotationEffect(.degrees(expanded ? 90 : 0))
        }
        .font(.caption)
        .foregroundStyle(Theme.tertiary)
        .frame(minHeight: 28)
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityValue(Text(expanded ? "Expanded" : "Collapsed"))
      .accessibilityHint(Text(expanded ? "Hides the steps" : "Shows the steps"))
      if expanded {
        ForEach(items) { item in
          StepLine(item: item)
        }
      }
    }
  }
}

private struct StepLine: View {
  let item: Item

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 8) {
      Image(systemName: icon).font(.caption).foregroundStyle(Theme.secondary).frame(width: 16)
      (Text(verb).foregroundStyle(Theme.secondary) + Text(verbatim: " ") + Text(preview).font(item.kind == .command ? .caption.monospaced() : .caption))
        .font(.caption)
        .lineLimit(3)
      Spacer(minLength: 0)
      if item.status == "failed" {
        Text("Failed").font(.caption2).foregroundStyle(Theme.danger)
      } else if item.isRunning {
        ProgressView().controlSize(.mini)
      }
    }
    .accessibilityElement(children: .combine)
    .contextMenu {
      if !item.text.isEmpty {
        Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = item.text }
      }
    }
  }

  private var preview: String {
    let lines = item.text.split(separator: "\n").map(String.init)
    if item.kind == .files, lines.count > 1 {
      return String(localized: "\(lines[0]) and ^[\(lines.count - 1) more file](inflect: true)")
    }
    return lines.first ?? item.detail
  }

  private var icon: String {
    switch item.kind {
    case .command: return "terminal"
    case .files: return "doc.text"
    case .reasoning: return "point.topleft.down.to.point.bottomright.curvepath"
    case .plan: return "list.bullet.rectangle"
    default: return "info.circle"
    }
  }

  private var verb: String {
    let running = item.isRunning
    switch item.kind {
    case .command: return running ? String(localized: "Running") : String(localized: "Ran")
    case .files: return running ? String(localized: "Editing") : String(localized: "Edited")
    case .reasoning: return running ? String(localized: "Thinking") : String(localized: "Thought")
    case .plan: return running ? String(localized: "Updating plan") : String(localized: "Updated plan")
    default: return String(localized: "Notice")
    }
  }
}

/// A Router turn that failed: what went wrong, under the thread, as the desktop shows it.
struct RouterFailureRow: View {
  let failure: Failure

  var body: some View {
    HStack(alignment: .top, spacing: 10) {
      Image(systemName: "exclamationmark.circle.fill").foregroundStyle(Theme.danger)
      Text(failure.message.isEmpty ? String(localized: "The Router stopped with an error.") : failure.message)
        .font(.subheadline)
        .frame(maxWidth: .infinity, alignment: .leading)
        .textSelection(.enabled)
    }
    .padding(12)
    .owlCard(Theme.dangerTint, stroke: Theme.danger.opacity(0.35), shadow: 0)
    .accessibilityElement(children: .combine)
  }
}

extension View {
  /// The long-press actions on a finished message: Copy, as the desktop's action row has, and
  /// Quote, which waits above the composer as the desktop's selection Quote does.
  func messageActions(text: String, quote: ((String) -> Void)?) -> some View {
    contextMenu {
      if !text.isEmpty {
        Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = text }
        if let quote {
          Button("Quote", systemImage: "text.quote") { quote(text) }
        }
        ShareLink(item: text)
      }
    }
  }
}
