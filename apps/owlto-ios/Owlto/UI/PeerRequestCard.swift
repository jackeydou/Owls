import SwiftUI

/// An ask this thread's Mac sent another Mac: an arrow and the other Mac, the task, and a
/// five-step track (sent, delivered, approved, in progress, replied). Once the reply is in,
/// it folds to one line with a check. Where the phone is paired with the other Mac, a link
/// opens the thread that shows the ask there.
struct PeerRequestCard: View {
  let toDeviceId: String
  let text: String
  let status: PeerAskStatus
  /// The thread on the other Mac, when the phone is paired with it and knows that side.
  var open: ThreadRoute?
  /// Kept to one line of task, for the fold.
  var compact = false
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    let name = hub.deviceName(toDeviceId) ?? String(localized: "another device")
    if status == .done {
      HStack(spacing: 6) {
        Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.successDot)
        DeviceGlyphView(icon: hub.icon(toDeviceId), size: 14)
        Text("\(name) replied").fontWeight(.semibold)
        Text(verbatim: "· \(text)").foregroundStyle(Theme.secondary)
        Spacer(minLength: 0)
        if let open { openLink(open, name: name, compact: true) }
      }
      .font(.footnote)
      .lineLimit(1)
      .accessibilityElement(children: .combine)
    } else {
      VStack(alignment: .leading, spacing: 10) {
        HStack(spacing: 6) {
          Image(systemName: "arrow.up.right").font(.caption2.weight(.bold))
          Text("Asked")
          DeviceGlyphView(icon: hub.icon(toDeviceId), size: 14)
          Text(name).fontWeight(.semibold).foregroundStyle(Theme.foreground)
          Spacer(minLength: 0)
          if compact, let open { openLink(open, name: name, compact: true) }
        }
        .font(.caption)
        .foregroundStyle(Theme.secondary)
        Text(text)
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(Theme.foreground)
          .lineLimit(compact ? 1 : 6)
        PeerTrack(status: status)
        if !compact, let open { openLink(open, name: name, compact: false) }
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 14)
      .frame(maxWidth: .infinity, alignment: .leading)
      .owlCard(Theme.card, radius: 18, shadow: 0)
      .accessibilityElement(children: .combine)
    }
  }

  private func openLink(_ route: ThreadRoute, name: String, compact: Bool) -> some View {
    NavigationLink(value: route) {
      if compact {
        Label("Open", systemImage: "arrow.up.forward.square")
          .font(.caption.weight(.semibold))
          .frame(minHeight: 32)
      } else {
        HStack(spacing: 4) {
          Text("Open the thread on \(name)")
          Image(systemName: "chevron.right").font(.caption2.weight(.bold))
        }
        .font(.footnote.weight(.semibold))
        .frame(minHeight: 32)
      }
    }
    .foregroundStyle(Theme.link)
  }
}

/// The five steps an ask goes through, each a short bar over its name: done steps green, the
/// step the ask waits at amber, one it stopped at red.
struct PeerTrack: View {
  let status: PeerAskStatus

  private static var steps: [String] {
    [
      String(localized: "Sent"),
      String(localized: "Delivered"),
      String(localized: "Approved"),
      String(localized: "In progress"),
      String(localized: "Replied")
    ]
  }

  var body: some View {
    let done = status.stepsDone
    // Where the five names do not fit, the bars stay and one line says where the ask is.
    ViewThatFits(in: .horizontal) {
      VStack(spacing: 4) {
        bars(done: done)
        HStack(alignment: .top, spacing: 4) {
          ForEach(Array(Self.steps.enumerated()), id: \.offset) { index, name in
            Text(name)
              .font(.caption2)
              .foregroundStyle(index < done ? Theme.foreground : Theme.secondary)
              .lineLimit(1)
              .fixedSize()
              .frame(maxWidth: .infinity)
          }
        }
      }
      VStack(alignment: .leading, spacing: 4) {
        bars(done: done)
        Text(status.label).font(.caption2).foregroundStyle(Theme.secondary).lineLimit(1)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(status.label))
  }

  private func bars(done: Int) -> some View {
    HStack(spacing: 4) {
      ForEach(0..<Self.steps.count, id: \.self) { index in
        Capsule().fill(color(index, done: done)).frame(height: 4).frame(maxWidth: .infinity)
      }
    }
  }

  private func color(_ index: Int, done: Int) -> Color {
    if index == status.stoppedStep { return Theme.dangerDot }
    if index < done { return Theme.successDot }
    if index == done && status.isOpen { return status == .approval ? Theme.moon : Theme.connector }
    return Theme.border
  }
}

/// The way into the asks between devices, on Threads: how many are under way and how many
/// wait for the user.
struct BetweenDevicesRow: View {
  let links: [PeerAskLink]
  let waiting: Int

  var body: some View {
    let open = links.filter(\.status.isOpen).count
    HStack(spacing: 12) {
      Image(systemName: "arrow.left.arrow.right")
        .font(.system(size: 14, weight: .semibold))
        .foregroundStyle(Theme.foreground)
        .frame(width: 32, height: 32)
        .background(Theme.raised, in: Circle())
      VStack(alignment: .leading, spacing: 2) {
        Text("Between devices").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.foreground)
        (Text("^[\(open) request](inflect: true) under way")
          + (waiting > 0 ? Text(verbatim: " · ") + Text("\(waiting) waiting for you").foregroundStyle(Theme.warning) : Text(verbatim: "")))
          .font(.caption)
          .foregroundStyle(Theme.secondary)
          .lineLimit(1)
      }
      Spacer(minLength: 8)
    }
    .padding(10)
    .owlCard(Theme.card, radius: 18, shadow: 0)
  }
}

/// Another Mac's ask that waits for the user on the Mac at `hostId`: where it shows up there,
/// Allow and Decline (`resolvePeerAsk`, sent to that Mac), and the way to its thread.
struct PeerAskDecision: View {
  let hostId: String
  let ask: PeerAskSummary
  var onError: (String) -> Void
  /// Called once the answer went through, such as to close a sheet.
  var done: (() -> Void)?
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      if let title = hub.stores[hostId]?.router(ask.routerId)?.title {
        Text("In the thread “\(title)”").font(.subheadline).foregroundStyle(Theme.secondary)
      }
      HStack(spacing: 10) {
        AsyncButton(role: .destructive, action: { try await resolve(false) }, onError: { onError(describe($0)) }) { Text("Decline") }
          .buttonStyle(OwltoButtonStyle(kind: .secondary, height: 52))
        AsyncButton(action: { try await resolve(true) }, onError: { onError(describe($0)) }) { Text("Allow") }
          .buttonStyle(OwltoButtonStyle(height: 52))
      }
      NavigationLink(value: ThreadRoute(hostId: hostId, routerId: ask.routerId)) {
        Text("Open the thread ›").font(.footnote.weight(.semibold)).frame(minHeight: 44)
      }
      .foregroundStyle(Theme.foreground)
    }
  }

  private func resolve(_ allow: Bool) async throws {
    try await hub.perform(hostId, "resolvePeerAsk", ["askId": ask.id, "allow": allow] as [String: Any])
    await hub.loadAsks(hostId)
    done?()
  }

  /// "Who → whom", by name where the phone knows it.
  static func route(hub: RemoteHub, from: String, to: String) -> String {
    let unknown = String(localized: "another device")
    return "\(hub.deviceName(from) ?? unknown) → \(hub.deviceName(to) ?? unknown)"
  }
}
