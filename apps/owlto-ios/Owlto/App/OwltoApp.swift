import SwiftUI

@main
struct OwltoApp: App {
  @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
  @State private var hub: RemoteHub = {
    #if DEBUG
    if let store = DevLaunch.ephemeralDeviceStore() {
      return RemoteHub(deviceStore: store)
    }
    #endif
    return RemoteHub()
  }()
  @State private var notes = NotesStore()
  @Environment(\.scenePhase) private var scenePhase

  var body: some Scene {
    WindowGroup {
      RootView()
        .environment(hub)
        .environment(notes)
        .tint(Theme.accent)
        .onAppear { PushRegistration.onToken = { [hub] token in hub.setPushToken(token) } }
    }
    .onChange(of: scenePhase, initial: true) { _, phase in
      switch phase {
      case .active: hub.activate()
      case .background: hub.deactivate()
      default: break
      }
    }
  }
}

struct RootView: View {
  @Environment(RemoteHub.self) private var hub
  @State private var nav = AppNav()
  @AppStorage(Skin.storageKey) private var skin: Skin = .standard
  @AppStorage(ColorMode.storageKey) private var colorMode: ColorMode = .system
  @AppStorage(NotesTab.storageKey) private var notesTab = false

  enum Tab: Hashable {
    case threads, inbox, notes
  }

  var body: some View {
    // Before any child resolves a color: Theme's UIColors read `Skin.current`, and UIKit
    // bars read their appearance when created. The id then rebuilds every view for a new
    // skin; `nav` lives out here, so the tab in front and an open Settings stay.
    let _ = Skin.activate(skin)
    @Bindable var nav = nav
    content
      .id(skin)
      .environment(\.skin, skin)
      .modifier(SkinInk(skin: skin))
      .environment(nav)
      // A link to a note, in a message or in another note, opens it on Notes.
      .environment(\.openURL, OpenURLAction { url in
        guard let id = NoteLink.noteId(from: url) else { return .systemAction }
        guard notesTab else { return .discarded }
        nav.tab = .notes
        nav.openNote = id
        return .handled
      })
      .onChange(of: colorMode, initial: true) { _, mode in mode.apply() }
      .onChange(of: notesTab, initial: true) { _, on in
        if !on && nav.tab == .notes { nav.tab = .threads }
      }
      .sheet(isPresented: Binding(get: { hub.justPaired != nil }, set: { if !$0 { hub.justPaired = nil } })) {
        if let result = hub.justPaired { SafetyCodeView(result: result) }
      }
      .sheet(isPresented: $nav.showSettings) {
        NavigationStack { SettingsView() }
          .id(skin)
          .environment(\.skin, skin)
          .modifier(SkinInk(skin: skin))
          .environment(nav)
      }
    #if DEBUG
      .task { await DevLaunch.run(hub: hub, nav: nav) }
    #endif
  }

  @ViewBuilder
  private var content: some View {
    @Bindable var nav = nav
    if hub.hosts.isEmpty {
      NavigationStack { PairView(onPaired: { nav.tab = .threads }) }
    } else {
      // A tab view keeps every tab alive and takes the ones behind out of the way, for touch
      // and for accessibility. Its own bar stays hidden: each tab's first page carries the dock.
      TabView(selection: $nav.tab) {
        page(.threads) { ThreadsView() }
        page(.inbox) { NavigationStack { InboxView() } }
        if notesTab { page(.notes) { NotesView() } }
      }
      .sideDock()
    }
  }

  private func page<Content: View>(_ tab: Tab, @ViewBuilder content: () -> Content) -> some View {
    content()
      .withoutSystemTabBar()
      .tag(tab)
  }
}
