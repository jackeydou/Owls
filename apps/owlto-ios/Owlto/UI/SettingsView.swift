import SwiftUI

/// Settings, opened from the top right of every tab: the paired Macs (which one is shown, who
/// is online, pairing or removing one), the app's style and theme, the optional tabs, and this
/// phone's identity.
/// Only two Macs show at once; the rest fold under "Other devices".
struct SettingsView: View {
  @Environment(RemoteHub.self) private var hub
  @Environment(\.dismiss) private var dismiss
  @State private var pairing = false
  @State private var removing: PairedHost?
  @State private var showOthers = false
  @AppStorage(Skin.storageKey) private var skin: Skin = .night
  @AppStorage(ColorMode.storageKey) private var colorMode: ColorMode = .system
  @AppStorage(NotesTab.storageKey) private var notesTab = false

  var body: some View {
    let hosts = ordered
    ScrollView {
      VStack(alignment: .leading, spacing: 12) {
        HStack(alignment: .center) {
          Text("Settings")
            .displayFont(.largeTitle.weight(.bold), size: 38, relativeTo: .largeTitle)
            .accessibilityAddTraits(.isHeader)
          Spacer(minLength: 8)
          Button {
            dismiss()
          } label: {
            Image(systemName: "xmark")
              .font(.system(size: 14, weight: .bold))
              .foregroundStyle(Theme.foreground)
              .frame(width: 44, height: 44)
              .owlCard(Theme.card, radius: 22, shadow: 2)
          }
          .buttonStyle(PressStyle())
          .accessibilityLabel(Text("Close"))
        }

        label("Devices")
        if let current = hosts.first { currentCard(current) }
        if hosts.count > 1 {
          deviceRow(hosts[1], fill: Theme.card, radius: 26, titleSize: 19)
        }
        if hosts.count > 2 { others(Array(hosts.dropFirst(2))) }
        Button {
          pairing = true
        } label: {
          Label("Add a Mac", systemImage: "plus")
            .font(.body.weight(.semibold))
            .foregroundStyle(Theme.foreground)
            .frame(maxWidth: .infinity, minHeight: 52)
            .overlay(Capsule().strokeBorder(Theme.connector, lineWidth: 2))
            .contentShape(Capsule())
        }
        .buttonStyle(PressStyle())

        label("Style").padding(.top, 10)
        HStack(spacing: 10) {
          ForEach(Skin.allCases) { option in styleTile(option) }
        }

        label("Theme").padding(.top, 10)
        SegmentedPills(selection: $colorMode, options: ColorMode.allCases.map { ($0, Text($0.label)) })

        label("Features").padding(.top, 10)
        Toggle(isOn: $notesTab) {
          Label("Notes", systemImage: "doc.text")
            .font(.body.weight(.semibold))
            .foregroundStyle(Theme.foreground)
        }
        .tint(Theme.primary)
        .padding(.horizontal, 16)
        .frame(minHeight: 52)
        .owlCard(Theme.card, radius: 20)

        label("This phone").padding(.top, 10)
        VStack(spacing: 0) {
          LabeledContent("Name", value: hub.phoneName).padding(.horizontal, 16).frame(minHeight: 48)
          Divider().overlay(Theme.border).padding(.leading, 16)
          LabeledContent("Device ID") {
            Text(hub.phoneDeviceId).font(.footnote.monospaced()).textSelection(.enabled)
          }
          .padding(.horizontal, 16)
          .frame(minHeight: 48)
        }
        .owlCard(Theme.card, radius: 20)
        Text("To cut this phone off, remove it on the Mac in Owlto → Settings → Devices.")
          .font(.footnote)
          .foregroundStyle(Theme.secondary)
          .padding(.horizontal, 4)
      }
      .padding(.horizontal, 16)
      .padding(.top, 16)
      .padding(.bottom, 32)
    }
    .background(Theme.background)
    .navigationTitle("Settings")
    .toolbar(.hidden, for: .navigationBar)
    .sheet(isPresented: $pairing) {
      NavigationStack { PairView(cancellable: true) }
    }
    .confirmationDialog(
      Text("Remove \(removing?.name ?? "")?"),
      isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
      titleVisibility: .visible
    ) {
      Button("Remove", role: .destructive) {
        if let removing { hub.remove(removing.deviceId) }
        removing = nil
      }
    } message: {
      Text("This phone forgets the Mac and must pair again to use it. Nothing on the Mac is deleted.")
    }
  }

  /// The Mac that is shown first, then the others in the order they were paired.
  private var ordered: [PairedHost] {
    guard let selected = hub.selectedHost else { return hub.hosts }
    return [selected] + hub.hosts.filter { $0.deviceId != selected.deviceId }
  }

  private func label(_ title: LocalizedStringKey) -> some View {
    SectionLabel(title).padding(.horizontal, 4)
  }

  /// The Mac whose threads the app shows, on the night sky.
  private func currentCard(_ host: PairedHost) -> some View {
    let status = hub.status(of: host.deviceId)
    let working = hub.stores[host.deviceId]?.workers.filter(\.isWorking).count ?? 0
    return VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 8) {
        Circle().fill(DeviceStatusDot.color(status)).frame(width: 8, height: 8)
        Text(statusLine(host, status)).font(OwlFont.mono).tracking(0.6).lineLimit(1)
      }
      .foregroundStyle(Theme.onNightMuted)
      Text(host.name).displayFont(.title2.weight(.bold), size: 24, relativeTo: .title2).foregroundStyle(Theme.onNight)
      if working > 0 {
        Text("\(working) working").font(OwlFont.mono).foregroundStyle(Theme.onNightMuted)
      }
      if status == .offline, let error = hub.lastError[host.deviceId] {
        Text(describe(error)).font(.caption).foregroundStyle(Theme.onNightMuted).lineLimit(3)
      }
    }
    .padding(.horizontal, 20)
    .padding(.vertical, 18)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Theme.night)
    .overlay(alignment: .topTrailing) {
      Circle().fill(Theme.moon).frame(width: 80, height: 80).offset(x: 20, y: -24).accessibilityHidden(true)
    }
    .clipShape(RoundedRectangle(cornerRadius: 28, style: .continuous))
    .contentShape(RoundedRectangle(cornerRadius: 28, style: .continuous))
    .contextMenu { actions(host) }
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isSelected)
  }

  /// A Mac that is not shown first: tapping it shows that Mac in the app.
  private func deviceRow(_ host: PairedHost, fill: Color, radius: CGFloat, titleSize: CGFloat) -> some View {
    let status = hub.status(of: host.deviceId)
    return Button {
      hub.selectedHostId = host.deviceId
    } label: {
      HStack(spacing: 12) {
        Circle().fill(DeviceStatusDot.color(status)).frame(width: 8, height: 8)
        VStack(alignment: .leading, spacing: 2) {
          HStack(spacing: 6) {
            Text(host.name).displayFont(.headline, size: titleSize, relativeTo: .headline).lineLimit(1)
            RelayTag(route: host.relay)
          }
          Text(statusLine(host, status)).font(OwlFont.mono).foregroundStyle(Theme.secondary).lineLimit(1)
        }
        Spacer(minLength: 8)
        Text("Show")
          .font(.subheadline.weight(.semibold))
          .padding(.horizontal, 14)
          .frame(height: 32)
          .background(Theme.raised, in: Capsule())
      }
      .foregroundStyle(Theme.foreground)
      .padding(.leading, 20)
      .padding(.trailing, 16)
      .frame(minHeight: 64)
      .owlCard(fill, radius: radius)
      .contentShape(Rectangle())
    }
    .buttonStyle(PressStyle())
    .contextMenu { actions(host) }
  }

  /// Every Mac past the first two, folded away until asked for.
  private func others(_ hosts: [PairedHost]) -> some View {
    VStack(spacing: 0) {
      Button {
        withAnimation(.easeOut(duration: 0.2)) { showOthers.toggle() }
      } label: {
        HStack(spacing: 10) {
          Text("Other devices").font(.body.weight(.semibold))
          Text(verbatim: "\(hosts.count)")
            .font(OwlFont.monoBold)
            .padding(.horizontal, 6)
            .frame(minWidth: 22, minHeight: 22)
            .background(Theme.chip, in: Capsule())
          Spacer(minLength: 8)
          Image(systemName: showOthers ? "chevron.up" : "chevron.down")
            .font(.caption.weight(.bold))
            .frame(width: 28, height: 28)
            .background(Theme.raised, in: Circle())
        }
        .foregroundStyle(Theme.foreground)
        .padding(.leading, 20)
        .padding(.trailing, 16)
        .frame(minHeight: 52)
        .contentShape(Rectangle())
      }
      .buttonStyle(PressStyle())
      .accessibilityValue(showOthers ? Text("Expanded") : Text("Collapsed"))
      if showOthers {
        VStack(spacing: 4) {
          ForEach(hosts) { deviceRow($0, fill: Theme.background, radius: 18, titleSize: 17) }
        }
        .padding(.horizontal, 8)
        .padding(.bottom, 8)
      }
    }
    .owlCard(Theme.card, radius: 26)
  }

  @ViewBuilder
  private func actions(_ host: PairedHost) -> some View {
    Button("Reconnect", systemImage: "arrow.clockwise") { hub.reconnect(host.deviceId) }
    Button("Remove", systemImage: "trash", role: .destructive) { removing = host }
  }

  /// A small picture of each style over its name.
  private func styleTile(_ option: Skin) -> some View {
    let selected = option == skin
    return Button {
      skin = option
    } label: {
      VStack(alignment: .leading, spacing: 8) {
        StylePreview(skin: option).frame(height: 64)
        Text(option.label)
          .font(.subheadline.weight(selected ? .bold : .semibold))
          .lineLimit(1)
          .minimumScaleFactor(0.8)
          .padding(.horizontal, 4)
      }
      .foregroundStyle(Theme.foreground)
      .padding(8)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(Theme.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
      .overlay {
        if selected { RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(Theme.foreground, lineWidth: 2) }
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(PressStyle())
    .accessibilityAddTraits(selected ? .isSelected : [])
  }

  private func statusLine(_ host: PairedHost, _ status: RemoteHub.LinkStatus) -> String {
    let place = host.address ?? String(localized: "through the relay")
    switch status {
    case .online:
      switch hub.paths[host.deviceId] {
      case .relay: return String(localized: "Online · through the relay")
      default: return String(localized: "Online · direct · \(place)")
      }
    case .connecting: return String(localized: "Connecting · \(place)")
    case .offline:
      if let seen = host.lastSeenAt {
        let formatter = RelativeDateTimeFormatter()
        return String(localized: "Offline · last connected \(formatter.localizedString(for: seen, relativeTo: Date()))")
      }
      return String(localized: "Offline · \(place)")
    }
  }
}

/// A style's page, ink, and accent as a thumbnail. The colors are each style's own light-mode
/// values, fixed here so every tile looks the same whichever style is on.
private struct StylePreview: View {
  let skin: Skin

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 14, style: .continuous)
    VStack(alignment: .leading, spacing: 5) {
      Spacer(minLength: 0)
      Capsule().fill(color(ink)).frame(width: 48, height: 6)
      Capsule().fill(color(accent)).frame(width: 30, height: 6)
    }
    .padding(10)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .background(color(page))
    .overlay(alignment: .topTrailing) {
      if skin == .night { Circle().fill(Theme.moon).frame(width: 34, height: 34).offset(x: 10, y: -12) }
    }
    .clipShape(shape)
    .overlay {
      if skin == .doodle { shape.strokeBorder(color(0x151515), lineWidth: 2) }
    }
    .accessibilityHidden(true)
  }

  private var page: UInt32 {
    switch skin {
    case .standard: return 0xFFFFFF
    case .doodle: return 0xFFFAF0
    case .night: return 0x151A36
    }
  }

  private var ink: UInt32 {
    switch skin {
    case .standard: return 0x1A1C1F
    case .doodle: return 0x151515
    case .night: return 0xF4F1E6
    }
  }

  private var accent: UInt32 {
    switch skin {
    case .standard: return 0xB4B4B4
    case .doodle: return 0xFFB000
    case .night: return 0xAEB4D0
    }
  }

  private func color(_ hex: UInt32) -> Color { Color(UIColor(hex: hex)) }
}
