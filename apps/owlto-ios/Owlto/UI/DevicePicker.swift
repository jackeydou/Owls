import SwiftUI

/// The top of Threads and Needs You: the Mac the app shows, which opens the list of
/// devices, and Settings.
struct DeviceHead: View {
  var body: some View {
    HStack(spacing: 8) {
      DeviceChip()
      Spacer(minLength: 8)
      SettingsButton()
    }
  }
}

/// The Mac the app shows and sends to: its glyph, its name, whether it is connected. Tapping
/// it opens the devices. A dot in moon amber says another Mac has something waiting.
struct DeviceChip: View {
  @Environment(RemoteHub.self) private var hub
  @Environment(AppNav.self) private var nav
  @Environment(\.skin) private var skin
  @State private var picking = false

  var body: some View {
    if let host = hub.selectedHost {
      Button {
        picking = true
      } label: {
        HStack(spacing: 8) {
          DeviceGlyphView(icon: hub.icon(host.deviceId), size: 16)
          Text(host.name).font(.callout.weight(.semibold)).lineLimit(1)
          DeviceStatusDot(status: hub.status(of: host.deviceId))
          Image(systemName: "chevron.down").font(.caption2.weight(.bold)).foregroundStyle(Theme.secondary)
        }
        .foregroundStyle(Theme.foreground)
        .padding(.leading, 12)
        .padding(.trailing, 14)
        .frame(minHeight: 44)
        .owlCard(Theme.card, radius: 22, shadow: 0)
        .overlay(alignment: .topTrailing) {
          if hub.waitingElsewhere {
            Circle().fill(Theme.moon).frame(width: 10, height: 10)
              .overlay(Circle().stroke(Theme.background, lineWidth: 2))
              .offset(x: 2, y: -2)
          }
        }
        .contentShape(Capsule())
      }
      .buttonStyle(PressStyle())
      .accessibilityLabel(Text("Device: \(host.name)"))
      .accessibilityHint(Text("Switch devices"))
      .sheet(isPresented: $picking) {
        DeviceSheet()
          .presentationDetents([.medium, .large])
          .environment(nav)
          .environment(\.skin, skin)
      }
    }
  }
}

/// Every paired Mac, to pick the one the app shows. A Mac that runs one conversation is one
/// row; a Mac that runs separate threads has a + for a new thread on it and its latest
/// threads under it. A Mac that cannot be reached is shown gray.
struct DeviceSheet: View {
  @Environment(RemoteHub.self) private var hub
  @Environment(AppNav.self) private var nav
  @Environment(\.dismiss) private var dismiss
  @State private var pairing = false

  /// Threads a separate-threads Mac lists under its row.
  private static let threads = 3

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 10) {
        HStack {
          Text("Devices").displayFont(.title2.weight(.bold), size: 26, relativeTo: .title2)
            .accessibilityAddTraits(.isHeader)
          Spacer(minLength: 8)
          Button {
            dismiss()
          } label: {
            Image(systemName: "xmark")
              .font(.system(size: 14, weight: .bold))
              .foregroundStyle(Theme.foreground)
              .frame(width: 44, height: 44)
              .owlCard(Theme.card, radius: 22, shadow: 0)
          }
          .buttonStyle(PressStyle())
          .accessibilityLabel(Text("Close"))
        }
        .padding(.bottom, 4)
        ForEach(hub.hosts) { host in
          device(host)
        }
        Button {
          pairing = true
        } label: {
          Label("Connect another Mac", systemImage: "plus")
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Theme.foreground)
            .frame(maxWidth: .infinity, minHeight: 48)
            .owlCard(Theme.background, radius: 24, stroke: Theme.border, shadow: 0, dashed: true)
        }
        .buttonStyle(PressStyle())
        .padding(.top, 6)
      }
      .padding(16)
    }
    .background(Theme.background)
    .sheet(isPresented: $pairing) {
      NavigationStack { PairView(cancellable: true) }
    }
  }

  private func device(_ host: PairedHost) -> some View {
    let id = host.deviceId
    let status = hub.status(of: id)
    let offline = status == .offline
    let current = id == hub.selectedHost?.deviceId
    let single = hub.isSingleThread(id)
    let waiting = hub.stores[id]?.attention.count ?? 0
    let threads = single ? [] : Array((hub.stores[id]?.threads ?? []).filter { $0.deviceId == nil || $0.deviceId == id }.prefix(Self.threads))
    return VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 8) {
        Button {
          hub.show(id)
          dismiss()
        } label: {
          HStack(spacing: 12) {
            DeviceGlyphView(icon: hub.icon(id), size: 22)
            VStack(alignment: .leading, spacing: 2) {
              Text(host.name).font(.body.weight(.semibold)).lineLimit(1)
              HStack(spacing: 6) {
                DeviceStatusDot(status: status)
                Text(statusLabel(status)).font(OwlFont.mono).foregroundStyle(Theme.secondary)
                RelayTag(route: host.relay)
              }
            }
            Spacer(minLength: 8)
            if waiting > 0 {
              Text(verbatim: "\(waiting)")
                .font(OwlFont.monoBold)
                .foregroundStyle(Theme.onMoon)
                .padding(.horizontal, 6)
                .frame(minWidth: 20, minHeight: 20)
                .background(Theme.moon, in: Capsule())
                .accessibilityLabel(Text("\(waiting) waiting on you"))
            }
            if current {
              Image(systemName: "checkmark").font(.body.weight(.bold)).foregroundStyle(Theme.foreground)
            }
          }
          .foregroundStyle(Theme.foreground)
          .frame(minHeight: 48)
          .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
        .accessibilityAddTraits(current ? .isSelected : [])
        if !single {
          Button {
            hub.show(id)
            nav.tab = .threads
            nav.newThreadTick += 1
            dismiss()
          } label: {
            Image(systemName: "plus")
              .font(.system(size: 15, weight: .bold))
              .foregroundStyle(Theme.foreground)
              .frame(width: 40, height: 40)
              .owlCard(Theme.background, radius: 20, shadow: 0)
              .frame(width: 44, height: 44)
          }
          .buttonStyle(PressStyle())
          .disabled(offline)
          .accessibilityLabel(Text("New thread on \(host.name)"))
        }
      }
      ForEach(threads) { router in
        Button {
          hub.show(id)
          nav.tab = .threads
          nav.openThread = ThreadRoute(hostId: id, routerId: router.id)
          dismiss()
        } label: {
          HStack(spacing: 8) {
            Text(router.title ?? String(localized: "New thread")).font(.subheadline).lineLimit(1)
            Spacer(minLength: 8)
            Text(RelativeTime.compact(router.updatedAt)).font(OwlFont.mono).foregroundStyle(Theme.secondary)
          }
          .foregroundStyle(Theme.foreground)
          .padding(.leading, 34)
          .frame(minHeight: 40)
          .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
      }
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 6)
    .owlCard(current ? Theme.card : Theme.background, radius: 20, stroke: current ? nil : Theme.border.opacity(0.6), shadow: 0)
    .opacity(offline ? 0.5 : 1)
  }

  private func statusLabel(_ status: RemoteHub.LinkStatus) -> LocalizedStringKey {
    switch status {
    case .online: return "Online"
    case .connecting: return "Connecting"
    case .offline: return "Offline"
    }
  }
}
