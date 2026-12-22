import StoreKit
import SwiftUI

/// Whether this build is a test build: an Xcode debug run or a TestFlight install. Test builds
/// tag each paired Mac with the relay it goes through, because a debug Mac and a released Mac
/// use different relays and a phone follows whichever relay the Mac's invite named. App Store
/// builds show the tag only for a relay someone deployed themselves.
enum TestBuild {
  /// Nil until StoreKit has answered once in this launch.
  @MainActor private static var known: Bool?

  @MainActor static var cached: Bool { known ?? debug }

  @MainActor static func resolve() async -> Bool {
    if let known { return known }
    let value = await check()
    known = value
    return value
  }

  private static var debug: Bool {
    #if DEBUG
    return true
    #else
    return false
    #endif
  }

  /// TestFlight installs run in the App Store's sandbox environment; App Store installs run
  /// in production. When StoreKit cannot tell, the tag stays hidden.
  private static func check() async -> Bool {
    if debug { return true }
    guard let result = try? await AppTransaction.shared else { return false }
    switch result.unsafePayloadValue.environment {
    case .sandbox, .xcode: return true
    default: return false
    }
  }
}

/// Which relay a paired Mac is reached through. A relay someone deployed themselves always
/// shows, by its name (or host name), so the user can tell which server their Mac goes
/// through; the Owlto relays show only in test builds (`TestBuild`).
struct RelayTag: View {
  let route: RelayRoute?
  @State private var testBuild = TestBuild.cached

  /// The Owlto relays; any other host is one the user deployed.
  static let owltoHosts: Set<String> = ["relay.owlto.dev", "relay-debug.owlto.dev"]

  private var host: String? {
    guard let route else { return nil }
    return URL(string: route.url)?.host() ?? route.url
  }

  private var custom: Bool {
    guard let host else { return false }
    return !Self.owltoHosts.contains(host)
  }

  var body: some View {
    Group {
      if testBuild || custom {
        Text(label)
          .font(OwlFont.monoBold)
          .foregroundStyle(Theme.secondary)
          .lineLimit(1)
          .padding(.horizontal, 6)
          .frame(minHeight: 20)
          .background(Theme.chip, in: Capsule())
      }
    }
    .task { testBuild = await TestBuild.resolve() }
  }

  private var label: String {
    guard let route, let host else { return String(localized: "No relay") }
    switch host {
    case "relay.owlto.dev": return String(localized: "Prod relay")
    case "relay-debug.owlto.dev": return String(localized: "Debug relay")
    default: return route.name ?? host
    }
  }
}
