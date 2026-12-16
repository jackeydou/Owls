import SwiftUI

/// Whether a Mac is connected: green online, amber connecting, gray away.
struct DeviceStatusDot: View {
  let status: RemoteHub.LinkStatus
  var size: CGFloat = 7
  @Environment(\.skin) private var skin

  var body: some View {
    Circle()
      .fill(Self.color(status))
      .frame(width: skin == .doodle ? size + 2 : size, height: skin == .doodle ? size + 2 : size)
      .overlay { if skin == .doodle { Circle().stroke(Theme.border, lineWidth: 1.5) } }
      .accessibilityHidden(true)
  }

  static func color(_ status: RemoteHub.LinkStatus) -> Color {
    switch status {
    case .online: return Theme.successDot
    case .connecting: return Theme.warningDot
    case .offline: return Theme.connector
    }
  }
}

/// A thread's Mac across the top of the thread, where the system keeps its bars in a column
/// at the side and decides itself where the title goes, so a subtitle cannot be counted on:
/// the Mac's glyph and name over a line in the Mac's color.
struct DeviceStrip: View {
  let hostId: String
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    HStack(spacing: 8) {
      DeviceGlyphView(icon: hub.icon(hostId), size: 16)
      Text(hub.host(hostId)?.name ?? "").font(.footnote.weight(.semibold)).lineLimit(1)
      Spacer(minLength: 0)
    }
    .foregroundStyle(Theme.foreground)
    .padding(.horizontal, 16)
    .frame(height: 40)
    .background(Theme.background)
    .overlay(alignment: .bottom) { DeviceLine(hostId: hostId) }
    .accessibilityElement(children: .combine)
  }
}

/// The 2-point line in a Mac's color under a thread's header, as the desktop draws one
/// across the top of the main area for a thread on another device.
struct DeviceLine: View {
  let hostId: String
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    Rectangle().fill(hub.icon(hostId).tone.color).frame(height: 2).accessibilityHidden(true)
  }
}

extension View {
  /// Names a thread's Mac when several are paired: under the title where the bars run across
  /// the top, with a line in the Mac's color along the bar's bottom edge; where the system
  /// keeps its bars in a column at the side, as a strip across the top of the page.
  func deviceHeader(hostId: String) -> some View {
    modifier(DeviceHeader(hostId: hostId))
  }
}

private struct DeviceHeader: ViewModifier {
  let hostId: String
  @Environment(RemoteHub.self) private var hub

  func body(content: Content) -> some View {
    if hub.isMultiDevice {
      BarEdgeReader { edge in
        content
          .safeAreaInset(edge: .top, spacing: 0) {
            if edge != nil {
              DeviceStrip(hostId: hostId)
            } else {
              DeviceLine(hostId: hostId)
            }
          }
          .deviceSubtitle(edge == nil ? hub.host(hostId)?.name : nil)
      }
    } else {
      content
    }
  }
}

private extension View {
  @ViewBuilder
  func deviceSubtitle(_ name: String?) -> some View {
    if #available(iOS 26.0, *), let name {
      navigationSubtitle(Text(verbatim: name))
    } else {
      self
    }
  }
}

/// In place of a thread's composer while its Mac is away and nothing can carry a message to
/// it: the thread stays readable as last synced.
struct OfflineComposerBar: View {
  let hostId: String
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    HStack(spacing: 10) {
      DeviceGlyphView(icon: hub.icon(hostId), size: 16)
      Text("\(hub.host(hostId)?.name ?? "") is offline. You can continue when it is back.")
        .font(.footnote)
        .foregroundStyle(Theme.secondary)
        .frame(maxWidth: .infinity, alignment: .leading)
      Button {
        hub.reconnect(hostId)
      } label: {
        Text("Retry").font(.footnote.weight(.semibold)).frame(minHeight: 44)
      }
      .foregroundStyle(Theme.foreground)
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 6)
    .owlCard(Theme.card, radius: 22, shadow: 0)
    .padding(.horizontal, 12)
    .padding(.bottom, 8)
  }
}
