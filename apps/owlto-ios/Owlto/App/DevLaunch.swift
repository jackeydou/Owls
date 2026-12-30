#if DEBUG
import SwiftUI

/// Debug-only launch arguments for driving the app from the command line against
/// `scripts/dev-host.mjs`, where nothing can tap the screen:
///
///   -OwltoDevPairAddress 127.0.0.1:47330 -OwltoDevPairCode ABCD-EFGH   pair on launch; several
///                                                                       Macs as comma-separated
///                                                                       addresses and codes
///   -OwltoDevTab threads|inbox|notes|settings                           open a tab, or Settings
///   -OwltoDevOpen thread|worker|sheet|owls|new|between                  open the first thread,
///                                                                       its first worker, the
///                                                                       first inbox item, the
///                                                                       list of owls that are out,
///                                                                       a new thread, or the asks
///                                                                       between devices
///   -OwltoDevThread <title>                                             with thread or worker:
///                                                                       the thread with this title
///   -skin standard|doodle                                               override the Style setting
///   -notesTab YES|NO                                                    override the Notes tab switch
///   -OwltoEphemeralDevices                                              start unpaired in an isolated store
enum DevLaunch {
  static var pendingOpen: String? = UserDefaults.standard.string(forKey: "OwltoDevOpen")
  static let pendingThread: String? = UserDefaults.standard.string(forKey: "OwltoDevThread")

  static func ephemeralDeviceStore() -> DeviceStore? {
    guard ProcessInfo.processInfo.arguments.contains("-OwltoEphemeralDevices"),
          let defaults = UserDefaults(suiteName: "app.owlto.mobile.ephemeral.\(UUID().uuidString)")
    else { return nil }
    return DeviceStore(defaults: defaults, keychainService: "app.owlto.mobile.ephemeral")
  }

  @MainActor
  static func run(hub: RemoteHub, nav: AppNav) async {
    let defaults = UserDefaults.standard
    if hub.hosts.isEmpty, let addresses = defaults.string(forKey: "OwltoDevPairAddress"), let codes = defaults.string(forKey: "OwltoDevPairCode") {
      for (address, code) in zip(addresses.split(separator: ","), codes.split(separator: ",")) {
        do {
          _ = try await hub.pair(address: String(address), code: String(code))
          hub.justPaired = nil
        } catch {
          print("DevLaunch pairing failed: \(describe(error))")
        }
      }
    }
    switch defaults.string(forKey: "OwltoDevTab") {
    case "inbox": nav.tab = .inbox
    case "notes": if defaults.bool(forKey: NotesTab.storageKey) { nav.tab = .notes }
    case "settings", "devices": nav.showSettings = true
    default: break
    }
  }
}
#endif
