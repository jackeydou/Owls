import SwiftUI
import UIKit

/// What a scanned QR code represents during pairing.
enum ScannedQR: Equatable {
  /// A valid `owlto://pair?...` invite from Owlto on a Mac.
  case invite(RemoteInvite)
  /// The install QR code from step 1 of the Mac's "Add device → iPhone" wizard.
  case installLink
  /// Any other QR code.
  case unrelated

  init(_ text: String) {
    if let invite = RemoteInvite(text) {
      self = .invite(invite)
      return
    }
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if trimmed.hasPrefix("https://owlto.dev/ios") || trimmed.hasPrefix("http://owlto.dev/ios") {
      self = .installLink
      return
    }
    self = .unrelated
  }
}

/// User-facing explanation and recovery guidance when pairing does not complete.
struct PairFailureNotice: Equatable {
  enum Kind: Equatable {
    case expiredOrInvalidCode(scanned: Bool)
    case macOffline
    case timeout
    case relayNetwork
    case localNetwork
    case versionMismatch
    case other(String)
  }

  let kind: Kind

  init(_ error: Error, scanned: Bool = true) {
    guard let remote = error as? RemoteError else {
      self.kind = .other(describe(error))
      return
    }
    switch remote {
    case .pairingFailed:
      self.kind = .expiredOrInvalidCode(scanned: scanned)
    case .unreachable(let detail) where detail == "relay_denied":
      // While pairing, a refused relay ticket is an expired or already-used pairing code.
      self.kind = .expiredOrInvalidCode(scanned: scanned)
    case .offline:
      self.kind = .macOffline
    case .timeout:
      self.kind = .timeout
    case .unreachable(let detail) where detail?.hasPrefix("relay_") == true:
      self.kind = .relayNetwork
    case .unreachable:
      self.kind = .localNetwork
    case .version:
      self.kind = .versionMismatch
    default:
      self.kind = .other(describe(remote))
    }
  }

  var title: String {
    switch kind {
    case .expiredOrInvalidCode(true):
      return String(localized: "QR code expired or invalid")
    case .expiredOrInvalidCode(false):
      return String(localized: "Pairing code did not work")
    case .macOffline:
      return String(localized: "Could not reach your Mac")
    case .timeout:
      return String(localized: "Connection timed out")
    case .relayNetwork:
      return String(localized: "Could not connect")
    case .localNetwork:
      return String(localized: "Could not reach your Mac on Wi-Fi")
    case .versionMismatch:
      return String(localized: "Update Owlto")
    case .other:
      return String(localized: "Could not connect")
    }
  }

  var message: String {
    switch kind {
    case .expiredOrInvalidCode(true):
      return String(localized: "Click New code on your Mac to refresh the QR code, then scan again.")
    case .expiredOrInvalidCode(false):
      return String(localized: "Check the code, or click New code on your Mac and try again.")
    case .macOffline:
      return String(localized: "Make sure your Mac is awake, connected to the internet, and running Owlto.")
    case .timeout:
      return String(localized: "Your Mac did not answer in time. Check your connection and try again.")
    case .relayNetwork:
      return String(localized: "Check that both your iPhone and Mac are connected to the internet, then try again.")
    case .localNetwork:
      return String(localized: "Connect your iPhone and Mac to the same Wi-Fi, and allow Local Network for Owlto in Settings.")
    case .versionMismatch:
      return String(localized: "Your Mac and iPhone run different versions of Owlto. Update both apps and try again.")
    case .other(let detail):
      return detail
    }
  }

  var offersSettings: Bool {
    if case .localNetwork = kind { return true }
    return false
  }
}

/// Parsing for the tucked manual fallback sheet (relay code, pasted invite, or LAN address + code).
enum ManualPairInput {
  static func target(primary: String, shortCode: String) -> PairTarget? {
    let trimmed = primary.trimmingCharacters(in: .whitespacesAndNewlines)
    if let invite = RemoteInvite(trimmed) { return .invite(invite) }
    if let relayCode = RelayCode(trimmed) { return .relayCode(relayCode) }
    guard RemoteAddress(trimmed) != nil, PairingCode.isValid(shortCode) else { return nil }
    return .address(trimmed, code: shortCode)
  }

  /// Shows the second 8-character code field only when `primary` looks like a network
  /// address rather than an empty field, a 12-character relay code, or an invite link.
  static func needsShortCode(_ primary: String) -> Bool {
    let trimmed = primary.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty, RemoteInvite(trimmed) == nil, RelayCode(trimmed) == nil else { return false }
    if trimmed.lowercased().hasPrefix("owlto:") { return false }
    if trimmed.contains(".") || trimmed.contains(":") || trimmed.contains("[") {
      return RemoteAddress(trimmed) != nil
    }
    let compact = PairingCode.normalize(trimmed)
    let maxCodeLength = RelayCode.rendezvousLength + PairingCode.length
    let looksLikePartialCode = compact.count <= maxCodeLength && trimmed.allSatisfy { character in
      if character == "-" || character.isWhitespace { return true }
      guard let upper = character.uppercased().first else { return false }
      return PairingCode.alphabet.contains(upper)
    }
    return !looksLikePartialCode && RemoteAddress(trimmed) != nil
  }
}

/// Pairs with a Mac by scanning the QR code shown in Owlto → Settings → Devices.
/// Manual code entry is tucked behind a low-emphasis fallback sheet for devices that cannot scan.
struct PairView: View {
  @Environment(RemoteHub.self) private var hub
  @Environment(\.dismiss) private var dismiss
  var onPaired: () -> Void = {}
  /// Shown as a sheet when adding another Mac, with a Cancel button.
  var cancellable = false

  private enum Phase: Equatable {
    case idle
    case connecting
    case failed(PairFailureNotice)
  }

  @State private var phase: Phase = .idle
  @State private var scanning = false
  @State private var manualEntry = false
  @State private var pendingManualEntry = false
  /// In the sheet from Devices, the safety code shows here instead of over the whole app.
  @State private var paired: PairResult?
  @ScaledMetric(relativeTo: .caption) private var stepBadgeSize: CGFloat = 24
  @Environment(\.skin) private var skin

  var body: some View {
    if let paired {
      SafetyCodeView(result: paired)
    } else {
      mainScreen
    }
  }

  private var isConnecting: Bool {
    phase == .connecting
  }

  private var hasFailure: Bool {
    if case .failed = phase { return true }
    return false
  }

  private var mainScreen: some View {
    ScrollView {
      VStack(spacing: 0) {
        heroBanner
        VStack(alignment: .leading, spacing: 20) {
          titleBlock
          macStepsCard
          statusCard
          actions
        }
        .padding(.horizontal, 24)
        .padding(.top, 4)
        .padding(.bottom, 28)
        .frame(maxWidth: 460, alignment: .leading)
        .frame(maxWidth: .infinity)
      }
    }
    .ignoresSafeArea(edges: .top)
    .background(Theme.background)
    .toolbar(.hidden, for: .navigationBar)
    .overlay(alignment: .topTrailing) {
      if cancellable {
        Button {
          dismiss()
        } label: {
          Image(systemName: "xmark")
            .font(.system(size: 14, weight: .bold))
            .foregroundStyle(Theme.foreground)
            .frame(width: 40, height: 40)
            .owlCard(Theme.card.opacity(0.92), radius: 20, shadow: 2)
        }
        .buttonStyle(PressStyle())
        .disabled(isConnecting)
        .accessibilityLabel(Text("Cancel"))
        .padding(.top, 12)
        .padding(.trailing, 16)
      }
    }
    .fullScreenCover(
      isPresented: $scanning,
      onDismiss: {
        if pendingManualEntry {
          pendingManualEntry = false
          manualEntry = true
        }
      }
    ) {
      NavigationStack {
        QRScannerView(
          onInvite: { invite in
            Task { await connect(.invite(invite), scanned: true) }
          },
          onManualFallback: {
            pendingManualEntry = true
            scanning = false
          }
        )
      }
    }
    .sheet(isPresented: $manualEntry) {
      NavigationStack {
        ManualPairSheet { result in
          manualEntry = false
          finish(result)
        }
      }
    }
  }

  private static let heroSky = Theme.dynamic(light: 0xFDF8EF, dark: 0x1A2332)

  /// Full-bleed edge-to-edge banner extending behind the top status bar and fading smoothly
  /// into `Theme.background` along its bottom edge, with no card frame or side margins.
  private var heroBanner: some View {
    ZStack(alignment: .bottom) {
      Self.heroSky
      Image("PairHero")
        .resizable()
        .interpolation(.high)
        .aspectRatio(1179.0 / 874.0, contentMode: .fit)
        .frame(maxWidth: 520)
      LinearGradient(
        stops: [
          .init(color: .clear, location: 0.0),
          .init(color: Theme.background.opacity(0.55), location: 0.55),
          .init(color: Theme.background, location: 1.0)
        ],
        startPoint: .top,
        endPoint: .bottom
      )
      .frame(height: 52)
    }
    .frame(maxWidth: .infinity)
    .background(alignment: .top) {
      // Extends the sky color upward during downward rubber-band overscroll.
      Self.heroSky
        .frame(height: 400)
        .offset(y: -400)
    }
    .accessibilityHidden(true)
  }

  private var titleBlock: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text("Connect your Mac")
        .displayFont(.title.bold(), size: 32, relativeTo: .title)
        .accessibilityAddTraits(.isHeader)
      Text("Follow tasks, reply to messages, and approve requests from Owlto on your Mac.")
        .font(.body)
        .foregroundStyle(Theme.secondary)
    }
  }

  private var macStepsCard: some View {
    VStack(alignment: .leading, spacing: 14) {
      SectionLabel("On your Mac")
      step(1, "Open Owlto → Settings → Devices.")
      step(2, "Click Pair an iPhone (or Add device → iPhone) to show the QR code.")
    }
    .padding(18)
    .frame(maxWidth: .infinity, alignment: .leading)
    .owlCard(skin == .doodle ? Theme.elevated : Theme.card, radius: 20)
  }

  @ViewBuilder
  private var statusCard: some View {
    switch phase {
    case .idle:
      EmptyView()
    case .connecting:
      HStack(spacing: 14) {
        ProgressView()
          .controlSize(.regular)
        VStack(alignment: .leading, spacing: 3) {
          Text("Connecting to your Mac…")
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Theme.foreground)
          Text("Keep the QR code open on your Mac.")
            .font(.footnote)
            .foregroundStyle(Theme.secondary)
        }
      }
      .padding(16)
      .frame(maxWidth: .infinity, alignment: .leading)
      .owlCard(Theme.fill, radius: 16, shadow: 0)
      .accessibilityElement(children: .combine)
    case .failed(let notice):
      VStack(alignment: .leading, spacing: 10) {
        HStack(alignment: .top, spacing: 10) {
          Image(systemName: "exclamationmark.triangle.fill")
            .foregroundStyle(Theme.danger)
            .accessibilityHidden(true)
          VStack(alignment: .leading, spacing: 4) {
            Text(notice.title)
              .font(.subheadline.weight(.semibold))
              .foregroundStyle(Theme.foreground)
            Text(notice.message)
              .font(.footnote)
              .foregroundStyle(Theme.secondary)
          }
        }
        if notice.offersSettings {
          Button("Open Settings") {
            if let url = URL(string: UIApplication.openSettingsURLString) {
              UIApplication.shared.open(url)
            }
          }
          .font(.footnote.weight(.semibold))
          .foregroundStyle(Theme.foreground)
          .padding(.leading, 28)
        }
      }
      .padding(16)
      .frame(maxWidth: .infinity, alignment: .leading)
      .owlCard(Theme.dangerTint, radius: 16, stroke: Theme.danger.opacity(0.3), shadow: 0)
    }
  }

  private var actions: some View {
    VStack(spacing: 8) {
      Button {
        scanning = true
      } label: {
        if isConnecting {
          HStack(spacing: 10) {
            ProgressView().tint(Theme.onPrimary)
            Text("Connecting…")
          }
        } else {
          Label(
            hasFailure ? "Scan QR code again" : "Scan QR code",
            systemImage: "qrcode.viewfinder"
          )
        }
      }
      .buttonStyle(OwltoButtonStyle(height: 52))
      .disabled(isConnecting)

      Button {
        manualEntry = true
      } label: {
        Text("Can’t scan the QR code?")
          .font(.footnote.weight(.medium))
          .foregroundStyle(Theme.secondary)
          .frame(maxWidth: .infinity, minHeight: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(PressStyle())
      .disabled(isConnecting)
    }
  }

  private func connect(_ target: PairTarget, scanned: Bool) async {
    guard !isConnecting else { return }
    phase = .connecting
    do {
      let result = try await hub.pair(target)
      phase = .idle
      finish(result)
    } catch {
      UINotificationFeedbackGenerator().notificationOccurred(.error)
      phase = .failed(PairFailureNotice(error, scanned: scanned))
    }
  }

  private func finish(_ result: PairResult) {
    onPaired()
    if cancellable {
      hub.justPaired = nil
      paired = result
    }
  }

  @ViewBuilder
  private func step(_ number: Int, _ text: LocalizedStringKey) -> some View {
    let badgeSize = max(22, stepBadgeSize)
    HStack(alignment: .top, spacing: 12) {
      if skin == .doodle {
        let colors = [Theme.doodleCoral, Theme.doodleIndigo, Theme.doodleTeal]
        Text(verbatim: "\(number)")
          .font(.caption.weight(.bold))
          .foregroundStyle(Theme.background)
          .frame(width: badgeSize, height: badgeSize)
          .background(colors[(number - 1) % colors.count], in: Circle())
      } else {
        Text(verbatim: "\(number)")
          .font(.caption.weight(.bold))
          .foregroundStyle(Theme.background)
          .frame(width: badgeSize, height: badgeSize)
          .background(Theme.accent, in: Circle())
      }
      Text(text)
        .font(.subheadline)
        .foregroundStyle(Theme.foreground)
    }
    .accessibilityElement(children: .combine)
  }
}

/// Low-emphasis fallback sheet for Simulator, unavailable camera, or remote Macs where
/// scanning a screen with the camera is not possible.
private struct ManualPairSheet: View {
  @Environment(RemoteHub.self) private var hub
  @Environment(\.dismiss) private var dismiss
  @Environment(\.skin) private var skin
  var onPaired: (PairResult) -> Void

  private enum Field { case primary, shortCode }

  @State private var primary = ""
  @State private var shortCode = ""
  @State private var notice: PairFailureNotice?
  @FocusState private var field: Field?

  private var needsShortCode: Bool {
    ManualPairInput.needsShortCode(primary)
  }

  private var target: PairTarget? {
    ManualPairInput.target(primary: primary, shortCode: shortCode)
  }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        Text("On your Mac’s pairing window, find “Can’t scan?” and enter the code shown there.")
          .font(.subheadline)
          .foregroundStyle(Theme.secondary)

        labeled("Pairing code", focused: field == .primary) {
          TextField("XXXX-XXXX-XXXX", text: $primary)
            .font(.body.monospaced())
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .keyboardType(.asciiCapable)
            .focused($field, equals: .primary)
            .submitLabel(needsShortCode ? .next : .go)
            .onSubmit {
              if needsShortCode { field = .shortCode }
            }
        }

        if needsShortCode {
          labeled("8-character code on your Mac", focused: field == .shortCode) {
            TextField("ABCD-EFGH", text: $shortCode)
              .font(.title3.monospaced())
              .textInputAutocapitalization(.characters)
              .autocorrectionDisabled()
              .keyboardType(.asciiCapable)
              .focused($field, equals: .shortCode)
              .submitLabel(.go)
          }
        }

        if let notice {
          VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top, spacing: 10) {
              Image(systemName: "exclamationmark.triangle.fill")
                .foregroundStyle(Theme.danger)
                .accessibilityHidden(true)
              VStack(alignment: .leading, spacing: 3) {
                Text(notice.title)
                  .font(.footnote.weight(.semibold))
                  .foregroundStyle(Theme.foreground)
                Text(notice.message)
                  .font(.footnote)
                  .foregroundStyle(Theme.secondary)
              }
            }
            if notice.offersSettings {
              Button("Open Settings") {
                if let url = URL(string: UIApplication.openSettingsURLString) {
                  UIApplication.shared.open(url)
                }
              }
              .font(.footnote.weight(.semibold))
              .foregroundStyle(Theme.foreground)
              .padding(.leading, 26)
            }
          }
          .padding(14)
          .frame(maxWidth: .infinity, alignment: .leading)
          .owlCard(Theme.dangerTint, radius: 14, stroke: Theme.danger.opacity(0.3), shadow: 0)
        }

        AsyncButton(action: pair, onError: { notice = PairFailureNotice($0, scanned: false) }) {
          Text("Connect")
        }
        .buttonStyle(OwltoButtonStyle())
        .disabled(target == nil)

        Text("If your Mac is on the same Wi-Fi without internet relay, enter its address first to reveal the short code field.")
          .font(.footnote)
          .foregroundStyle(Theme.tertiary)
      }
      .padding(20)
      .frame(maxWidth: 460, alignment: .leading)
      .frame(maxWidth: .infinity)
    }
    .background(Theme.background)
    .scrollDismissesKeyboard(.interactively)
    .navigationTitle("Enter pairing code")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .cancellationAction) {
        Button("Cancel") { dismiss() }
      }
    }
    .onAppear { field = .primary }
  }

  private func pair() async throws {
    notice = nil
    field = nil
    guard let target else { throw RemoteError.invalidAddress }
    let result = try await hub.pair(target)
    onPaired(result)
  }

  private func labeled<Content: View>(_ title: LocalizedStringKey, focused: Bool, @ViewBuilder content: () -> Content) -> some View {
    let doodle = skin == .doodle
    let shape = HandDrawnRect(radius: 10)
    return VStack(alignment: .leading, spacing: 6) {
      Text(title)
        .font(.footnote.weight(doodle ? .semibold : .medium))
        .foregroundStyle(Theme.secondary)
      content()
        .padding(.horizontal, 14)
        .frame(minHeight: 48)
        .owlCard(Theme.elevated, radius: 10, stroke: Theme.border, shadow: 0)
        .overlay {
          if doodle && focused {
            shape.strokeBorder(Theme.doodleAmber, lineWidth: 1.5)
              .background(shape.stroke(Theme.doodleAmber.opacity(0.3), lineWidth: 5))
          }
        }
        .tint(doodle ? Theme.doodleAmber : nil)
    }
  }
}

/// Shown right after pairing: the six digits both screens show. Matching digits mean nobody
/// sat between the phone and the Mac; different ones mean the pairing should be undone.
struct SafetyCodeView: View {
  @Environment(RemoteHub.self) private var hub
  @Environment(\.dismiss) private var dismiss
  let result: PairResult

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        Image(systemName: "checkmark.shield.fill")
          .font(.largeTitle)
          .foregroundStyle(Theme.success)
          .accessibilityHidden(true)
        Text("Paired with \(result.host.name)")
          .displayFont(.title2.bold(), size: 26, relativeTo: .title2)
          .accessibilityAddTraits(.isHeader)
        Text("Check that the Mac shows the same safety code:")
          .font(.subheadline)
          .foregroundStyle(Theme.secondary)
        Text(formatted)
          .font(OwlFont.mono(38, relativeTo: .largeTitle, bold: true))
          .lineLimit(1)
          .minimumScaleFactor(0.6)
          .padding(.vertical, 18)
          .padding(.horizontal, 20)
          .frame(maxWidth: .infinity)
          .owlCard(Theme.card, radius: 20, shadow: 0)
          .accessibilityLabel(Text(result.safetyCode.map(String.init).joined(separator: " ")))
        Text("If the numbers differ, someone may be in the middle. Remove the Mac and pair again.")
          .font(.footnote)
          .foregroundStyle(Theme.tertiary)
      }
      .padding(24)
      .frame(maxWidth: 460, alignment: .leading)
      .frame(maxWidth: .infinity)
    }
    .background(Theme.background)
    .bottomBar {
      VStack(spacing: 10) {
        Button {
          hub.justPaired = nil
          dismiss()
        } label: {
          Text("They match")
        }
        .buttonStyle(OwltoButtonStyle())
        Button(role: .destructive) {
          hub.remove(result.host.deviceId)
          hub.justPaired = nil
          dismiss()
        } label: {
          Text("Remove it")
        }
        .buttonStyle(OwltoButtonStyle(kind: .danger))
      }
      .padding(.horizontal, 24)
      .padding(.top, 8)
      .padding(.bottom, 16)
      .frame(maxWidth: 460)
      .frame(maxWidth: .infinity)
      .background(Theme.background)
    }
    .interactiveDismissDisabled()
  }

  private var formatted: String {
    "\(result.safetyCode.prefix(3)) \(result.safetyCode.suffix(3))"
  }
}
