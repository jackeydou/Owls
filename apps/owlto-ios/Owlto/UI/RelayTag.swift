import StoreKit
import SwiftUI

/// Whether this build is a test build: an Xcode debug run or a TestFlight install. Test builds
/// tag each paired Mac with the relay it goes through, because a debug Mac and a released Mac
/// use different relays and a phone follows whichever relay the Mac's invite named. App Store
/// builds never show the tag.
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

/// Which relay a paired Mac is reached through, shown only in test builds (`TestBuild`).
struct RelayTag: View {
  let route: RelayRoute?
  @State private var visible = TestBuild.cached

  var body: some View {
    Group {
      if visible {
        Text(label)
          .font(OwlFont.monoBold)
          .foregroundStyle(Theme.secondary)
          .lineLimit(1)
          .padding(.horizontal, 6)
          .frame(minHeight: 20)
          .background(Theme.chip, in: Capsule())
      }
    }
    .task { visible = await TestBuild.resolve() }
  }

  private var label: String {
    guard let route else { return String(localized: "No relay") }
    let host = URL(string: route.url)?.host() ?? route.url
    switch host {
    case "relay.owlto.dev": return String(localized: "Prod relay")
    case "relay-debug.owlto.dev": return String(localized: "Debug relay")
    default: return host
    }
  }
}
