import SwiftUI

/// The asks between devices that the paired Macs report. On a narrow screen, one list of
/// "who → whom" rows, the asks waiting for approval first. Where there is room (an open
/// iPhone Duo, iPad), one lane per device, split where the two halves meet (the hinge), so
/// no card sits across it. Tapping an ask opens the thread that sent it.
struct BetweenDevicesView: View {
  var open: (ThreadRoute) -> Void
  @Environment(RemoteHub.self) private var hub
  @Environment(\.horizontalSizeClass) private var sizeClass
  @State private var scope: Scope = .underWay
  @State private var split = ColumnSplit(leading: 0, gap: 0)
  @State private var width: CGFloat = 0
  @State private var pairing = false

  enum Scope: Hashable { case underWay, all }

  var body: some View {
    let all = hub.askLinks
    let links = (scope == .underWay ? all.filter(\.status.isOpen) : all).sorted(by: Self.order)
    let open = all.filter(\.status.isOpen).count
    ScrollView {
      VStack(alignment: .leading, spacing: 14) {
        SegmentedPills(selection: $scope, options: [
          (.underWay, Text("Under way · \(open)")),
          (.all, Text("All"))
        ])
        .frame(maxWidth: 360)
        if sizeClass == .regular && width >= 700 {
          lanes(links)
        } else {
          rows(links)
        }
        ForEach(unpaired(all), id: \.self) { deviceId in
          unpairedCard(deviceId)
        }
      }
      .padding(.horizontal, 12)
      .padding(.top, 8)
      .padding(.bottom, 24)
    }
    .onGeometryChange(for: ColumnSplit.self, of: ColumnSplit.of) { split = $0 }
    .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
    .background(Theme.background)
    .navigationTitle("Between devices")
    .task(id: all.map(\.id)) { await hub.learnPeerNames() }
    .navigationBarTitleDisplayMode(.inline)
    .sheet(isPresented: $pairing) {
      NavigationStack { PairView(cancellable: true) }
    }
  }

  /// Asks waiting for approval first, then newest first.
  private static func order(_ a: PeerAskLink, _ b: PeerAskLink) -> Bool {
    let aWaits = a.status == .approval
    let bWaits = b.status == .approval
    if aWaits != bWaits { return aWaits }
    return (a.createdAt, a.id) > (b.createdAt, b.id)
  }

  // MARK: Narrow: one list

  @ViewBuilder
  private func rows(_ links: [PeerAskLink]) -> some View {
    if links.isEmpty {
      EmptyState(title: "No requests between devices", message: "When a Router asks another device for help, the request shows up here.")
    } else {
      VStack(spacing: 0) {
        ForEach(links) { link in
          Button {
            if let route = route(link) { open(route) }
          } label: {
            AskRow(link: link)
          }
          .buttonStyle(PressStyle())
          .disabled(route(link) == nil)
          Divider().overlay(Theme.border)
        }
      }
    }
  }

  // MARK: Wide: one lane per device

  /// The devices that take part, paired Macs first in pairing order, then the rest by id.
  private func devices(_ links: [PeerAskLink]) -> [String] {
    let paired = hub.hosts.map(\.deviceId)
    let others = Set(links.flatMap { [$0.fromDeviceId, $0.toDeviceId] }).subtracting(paired).sorted()
    return paired + others
  }

  private func lanes(_ links: [PeerAskLink]) -> some View {
    let all = devices(links)
    let leftCount = (all.count + 1) / 2
    // Halves meet on the hinge where there is one, else in the middle of the page.
    let leading = max(split.leading - 12, 0)
    return HStack(alignment: .top, spacing: split.gap + 16) {
      half(Array(all.prefix(leftCount)), links: links).frame(width: max(leading - 8, 0))
      half(Array(all.dropFirst(leftCount)), links: links).frame(maxWidth: .infinity)
    }
  }

  private func half(_ deviceIds: [String], links: [PeerAskLink]) -> some View {
    HStack(alignment: .top, spacing: 8) {
      ForEach(deviceIds, id: \.self) { deviceId in
        lane(deviceId, links: links.filter { $0.toDeviceId == deviceId })
          .frame(maxWidth: .infinity, alignment: .top)
      }
    }
  }

  /// One device's lane: its name, then the asks sent to it, each saying who asked.
  private func lane(_ deviceId: String, links: [PeerAskLink]) -> some View {
    let paired = hub.host(deviceId) != nil
    let away = paired && hub.status(of: deviceId) == .offline
    return VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 6) {
        DeviceGlyphView(icon: hub.icon(deviceId), size: 16)
        Text(hub.deviceName(deviceId) ?? String(localized: "another device")).font(.footnote.weight(.semibold)).lineLimit(1)
        if paired { DeviceStatusDot(status: hub.status(of: deviceId)) }
      }
      .frame(minHeight: 32)
      if links.isEmpty && paired {
        Text("Nothing asked of it").font(.caption).foregroundStyle(Theme.secondary).padding(.bottom, 4)
      }
      ForEach(links) { link in
        Button {
          if let route = route(link) { open(route) }
        } label: {
          LaneCard(link: link)
        }
        .buttonStyle(PressStyle())
        .disabled(route(link) == nil)
      }
      if !paired {
        Button {
          pairing = true
        } label: {
          Text("Pair \(hub.deviceName(deviceId) ?? String(localized: "another device"))")
            .font(.footnote.weight(.semibold))
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(OwltoButtonStyle(kind: .secondary, height: 44))
      }
    }
    .padding(8)
    .frame(maxWidth: .infinity, alignment: .topLeading)
    .owlCard(away || !paired ? Theme.fill : Theme.card, radius: 16, stroke: away ? Theme.border : nil, shadow: 0, dashed: away)
  }

  // MARK: Devices the phone is not paired with

  private func unpaired(_ links: [PeerAskLink]) -> [String] {
    guard !(sizeClass == .regular && width >= 700) else { return [] }
    let paired = Set(hub.hosts.map(\.deviceId))
    return Set(links.flatMap { [$0.fromDeviceId, $0.toDeviceId] }).subtracting(paired).sorted()
  }

  private func unpairedCard(_ deviceId: String) -> some View {
    let name = hub.deviceName(deviceId) ?? String(localized: "another device")
    return HStack(alignment: .top, spacing: 12) {
      DeviceGlyphView(icon: hub.icon(deviceId), size: 20).padding(.top, 2)
      VStack(alignment: .leading, spacing: 4) {
        Text("\(name) is not paired with this phone").font(.subheadline.weight(.semibold))
        Text("You can see what other devices ask it, not its own threads.").font(.footnote).foregroundStyle(Theme.secondary)
      }
      Spacer(minLength: 8)
      Button("Pair") { pairing = true }
        .buttonStyle(OwltoButtonStyle(kind: .secondary, height: 36))
        .frame(width: 72)
    }
    .padding(14)
    .owlCard(Theme.card, radius: 18, shadow: 0)
  }

  /// The thread that sent the ask, else the one that shows it, on a Mac the phone is paired
  /// with.
  private func route(_ link: PeerAskLink) -> ThreadRoute? {
    if hub.host(link.fromDeviceId) != nil, let routerId = link.fromRouterId {
      return ThreadRoute(hostId: link.fromDeviceId, routerId: routerId)
    }
    if hub.host(link.toDeviceId) != nil, let routerId = link.toRouterId {
      return ThreadRoute(hostId: link.toDeviceId, routerId: routerId)
    }
    return nil
  }
}

/// One ask in the narrow list: who asked whom, the task, and how far it got. An ask waiting
/// for a device that is away is drawn dashed.
private struct AskRow: View {
  let link: PeerAskLink
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    let queued = link.status == .sent
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 5) {
        device(link.fromDeviceId)
        Image(systemName: "arrow.right")
          .font(.caption2.weight(.bold))
          .foregroundStyle(queued ? Theme.tertiary : Theme.secondary)
        device(link.toDeviceId)
        Spacer(minLength: 8)
        StatusText(link.status.label, tone: tone)
      }
      Text(link.title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.foreground).lineLimit(2)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    .padding(.horizontal, 8)
    .padding(.vertical, 12)
    .background {
      if queued {
        RoundedRectangle(cornerRadius: 12, style: .continuous)
          .strokeBorder(Theme.border, style: StrokeStyle(lineWidth: 1, dash: [4, 3]))
      }
    }
    .contentShape(Rectangle())
    .accessibilityElement(children: .combine)
  }

  private var tone: Tone {
    switch link.status {
    case .approval: return .waiting
    case .running: return .working
    case .done: return .done
    case .declined, .failed, .cancelled: return .failed
    case .sent, .delivered, .unknown: return .idle
    }
  }

  private func device(_ deviceId: String) -> some View {
    HStack(spacing: 4) {
      DeviceGlyphView(icon: hub.icon(deviceId), size: 14)
      Text(hub.deviceName(deviceId) ?? String(localized: "another device")).font(.caption.weight(.medium)).lineLimit(1)
    }
    .foregroundStyle(Theme.foreground)
  }
}

/// One ask on its device's lane: who asked, the task, and its track.
private struct LaneCard: View {
  let link: PeerAskLink
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 4) {
        Text("From").foregroundStyle(Theme.secondary)
        DeviceGlyphView(icon: hub.icon(link.fromDeviceId), size: 12)
        Text(hub.deviceName(link.fromDeviceId) ?? String(localized: "another device")).lineLimit(1)
      }
      .font(.caption)
      Text(link.title).font(.footnote.weight(.semibold)).lineLimit(2).foregroundStyle(Theme.foreground)
      PeerTrack(status: link.status)
    }
    .padding(10)
    .frame(maxWidth: .infinity, alignment: .leading)
    .owlCard(Theme.background, radius: 12, stroke: link.status == .approval ? Theme.moon : Theme.border, shadow: 0)
    .accessibilityElement(children: .combine)
  }
}
