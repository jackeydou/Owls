import SwiftUI

/// The top left of Threads: how many Macs the list spans and how many are away, or, with
/// one Mac paired, that Mac's name and whether it is connected.
struct DeviceSummary: View {
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    HStack(spacing: 8) {
      if hub.isMultiDevice {
        let offline = hub.offlineCount
        (Text("^[\(hub.hosts.count) device](inflect: true)")
          + Text(verbatim: offline > 0 ? " · " : "")
          + (offline > 0 ? Text("\(offline) offline") : Text(verbatim: "")))
          .displayFont(.headline, size: 18, relativeTo: .headline)
          .lineLimit(1)
      } else if let host = hub.hosts.first {
        DeviceStatusDot(status: hub.status(of: host.deviceId))
        Text(host.name).lineLimit(1).displayFont(.headline, size: 18, relativeTo: .headline)
      }
    }
    .frame(minHeight: 44)
    .foregroundStyle(Theme.foreground)
    .accessibilityElement(children: .combine)
  }
}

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

/// Which Macs the merged list shows: All, then one chip per Mac. Several can be on at once;
/// the choice is saved on this phone. Where names do not fit, the chips keep only the glyph,
/// and the name stays in the accessibility label.
struct DeviceFilterBar: View {
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    ViewThatFits(in: .horizontal) {
      row(named: true)
      row(named: false)
      ScrollView(.horizontal, showsIndicators: false) { row(named: false) }
    }
  }

  private func row(named: Bool) -> some View {
    let shown = Set(hub.shownDeviceIds)
    return HStack(spacing: 8) {
      chip(on: !hub.isFiltered, label: Text("All"), accessibility: Text("All devices")) {
        hub.showAllDevices()
      } content: {
        Text("All").font(.subheadline.weight(.medium))
      }
      ForEach(hub.hosts) { host in
        let on = hub.isFiltered && shown.contains(host.deviceId)
        chip(on: on, label: Text(host.name), accessibility: Text(host.name)) {
          hub.toggleShown(host.deviceId)
        } content: {
          HStack(spacing: 6) {
            DeviceGlyphView(icon: hub.icon(host.deviceId), size: 16)
            if named { Text(host.name).font(.subheadline.weight(.medium)).lineLimit(1).fixedSize() }
          }
        }
        .overlay(alignment: .topTrailing) {
          if hub.status(of: host.deviceId) != .online {
            DeviceStatusDot(status: hub.status(of: host.deviceId))
              .padding(2)
              .background(on ? Theme.accent : Theme.card, in: Circle())
              .offset(x: -3, y: 3)
          }
        }
      }
    }
  }

  private func chip<Content: View>(
    on: Bool,
    label: Text,
    accessibility: Text,
    action: @escaping () -> Void,
    @ViewBuilder content: () -> Content
  ) -> some View {
    Button(action: action) {
      content()
        .foregroundStyle(on ? Theme.background : Theme.foreground)
        .padding(.horizontal, 12)
        .frame(minWidth: 44, minHeight: 36)
        .background(on ? Theme.accent : Theme.card, in: Capsule())
        .contentShape(Capsule())
    }
    .buttonStyle(PressStyle())
    .frame(minHeight: 44)
    .accessibilityLabel(accessibility)
    .accessibilityAddTraits(on ? .isSelected : [])
  }
}

/// The Mac a new thread starts on, at the bottom left of its composer: a chip that opens a
/// menu of the paired Macs. A Mac that cannot be reached is shown but cannot be picked.
struct DeviceChoiceChip: View {
  @Binding var deviceId: String?
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    Menu {
      Section("Start on which device") {
        ForEach(hub.hosts) { host in
          let offline = hub.status(of: host.deviceId) == .offline
          Button {
            deviceId = host.deviceId
          } label: {
            if host.deviceId == deviceId {
              Label(host.name, systemImage: "checkmark")
            } else if offline {
              Text("\(host.name) · Offline")
            } else {
              Text(host.name)
            }
          }
          .disabled(offline)
        }
      }
    } label: {
      HStack(spacing: 6) {
        if let deviceId {
          DeviceGlyphView(icon: hub.icon(deviceId), size: 15)
          Text(hub.host(deviceId)?.name ?? "").font(.footnote.weight(.semibold)).lineLimit(1)
        }
        Image(systemName: "chevron.down").font(.caption2.weight(.bold))
      }
      .foregroundStyle(Theme.foreground)
      .padding(.horizontal, 10)
      .frame(minHeight: 32)
      .background(Theme.card, in: Capsule())
      .frame(minHeight: 44)
      .contentShape(Rectangle())
    }
    .accessibilityLabel(Text("Device: \(deviceId.flatMap { hub.host($0)?.name } ?? "")"))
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
