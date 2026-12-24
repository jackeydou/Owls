import SwiftUI

/// Where the app is: the tab in front, whether Settings is up, and the dock's requests to the
/// tab that owns them. The dock's one round button starts a thread or a note depending on the
/// tab, so the tabs listen for a tick instead of the dock reaching into their state.
@MainActor
@Observable
final class AppNav {
  var tab: RootView.Tab = .threads
  var showSettings = false
  var newThreadTick = 0
  var newNoteTick = 0
  /// A thread to open on Threads, picked somewhere else (the devices sheet).
  var openThread: ThreadRoute?
  /// A single-thread Mac's channel to open on Threads, picked in the devices sheet.
  var openChannel: ChannelRoute?
  /// A note to open on Notes, by id, from a link tapped in a message or another note.
  var openNote: String?
  /// A thread is being created on the Mac; the dock's button spins meanwhile.
  var creatingThread = false
}

/// Whether the Notes tab shows, set in Settings and kept on this phone. Off by default, like
/// Notes on the Mac (Settings → Features); not read from a Mac, since the phone's notes come
/// from iCloud and its Macs may disagree.
enum NotesTab {
  static let storageKey = "notesTab"
}

extension View {
  /// The dock at the bottom of a tab's first page. It belongs to that page, not to the window,
  /// so a page pushed over it (a thread, a worker, a note) covers it with its own bottom bar,
  /// and beside a split view's detail it stays under the list.
  func dock(hidden: Bool = false) -> some View {
    modifier(DockInset(hidden: hidden, accessory: EmptyView()))
  }

  /// The dock with `accessory`, such as a message field, standing right above it. Both share
  /// one blurred backdrop, so the page never shows through between them or under the dock.
  func dock<Accessory: View>(hidden: Bool = false, @ViewBuilder above accessory: () -> Accessory) -> some View {
    modifier(DockInset(hidden: hidden, accessory: accessory()))
  }

  /// For the root of the tabs: where the system keeps its bars in a column at the side (an
  /// iPhone Duo in most poses), the dock stands in that column, where the tab bar it replaces
  /// would be, and the pages drop their own.
  func sideDock() -> some View {
    modifier(SideDockHost())
  }

  /// For every page inside the tab view: the system tab bar stays hidden; the dock replaces it.
  func withoutSystemTabBar() -> some View {
    toolbar(.hidden, for: .tabBar)
  }
}

private struct DockInset<Accessory: View>: ViewModifier {
  let hidden: Bool
  let accessory: Accessory
  @Environment(\.sideDock) private var sideDock
  /// The keyboard is up. The dock then stays at the bottom of the screen under it, as a tab
  /// bar does, and only the accessory (a message field) rides on top of the keyboard.
  @State private var keyboardUp = false

  func body(content: Content) -> some View {
    let showsDock = !hidden && !sideDock && !keyboardUp
    GeometryReader { proxy in
      let bar = VStack(spacing: 0) {
        accessory
        if showsDock { Dock() }
      }
      // The dock sinks into the home indicator's strip instead of standing on top of it.
      .padding(.bottom, showsDock ? -Self.tuck(proxy.safeAreaInsets.bottom) : 0)
      // The round button for a new thread or note floats at the bottom right, just above the
      // dock, outside the bar: an overlay inside the bar's safe area ends where the bar starts.
      let page = content.overlay(alignment: .bottomTrailing) {
        if showsDock {
          NewButton()
            .padding(.trailing, 16)
            .padding(.bottom, 12)
        }
      }
      if #available(iOS 26.0, *) {
        // The system's scroll edge effect: the page blurs and fades progressively under the
        // bar, with no band of its own, as the system's own bars do.
        page
          .safeAreaBar(edge: .bottom, spacing: 0) { bar }
          .scrollEdgeEffectStyle(.soft, for: .bottom)
      } else {
        page.safeAreaInset(edge: .bottom, spacing: 0) {
          bar.background { BottomBackdrop() }
        }
      }
    }
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
      withAnimation(.easeOut(duration: 0.25)) { keyboardUp = true }
    }
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
      withAnimation(.easeOut(duration: 0.25)) { keyboardUp = false }
    }
  }

  /// How far the dock reaches into the bottom safe area: what is left keeps it clear of the
  /// home indicator. None while the keyboard is up (the inset is then the keyboard's height)
  /// or where the screen has no home indicator.
  private static func tuck(_ inset: CGFloat) -> CGFloat {
    inset > 0 && inset < 60 ? max(0, inset - 18) : 0
  }
}

/// Before iOS 26, which has no scroll edge effect: a frosted-glass backdrop for what stands
/// at the bottom of a page, one even layer from a
/// little above what it holds down through the bottom safe area: the page scrolling under it
/// shows through as blurred color, not as readable text. SwiftUI's materials carry a gray
/// tint that reads as a gray band on a white page, so this uses UIKit's plain light or dark
/// blur, with a little of the page's own color over it (the Doodle skin's paper is cream).
struct BottomBackdrop: View {
  /// How far above its content the backdrop begins.
  static let lead: CGFloat = 12
  @Environment(\.colorScheme) private var colorScheme

  var body: some View {
    Blur(style: colorScheme == .dark ? .dark : .light)
      .overlay(Theme.background.opacity(0.3))
      .padding(.top, -Self.lead)
      .ignoresSafeArea(.container, edges: .bottom)
      .allowsHitTesting(false)
  }
}

/// A UIKit blur of what lies behind the view.
private struct Blur: UIViewRepresentable {
  let style: UIBlurEffect.Style

  func makeUIView(context: Context) -> UIVisualEffectView {
    UIVisualEffectView(effect: UIBlurEffect(style: style))
  }

  func updateUIView(_ view: UIVisualEffectView, context: Context) {
    view.effect = UIBlurEffect(style: style)
  }
}

private struct SideDockHost: ViewModifier {
  func body(content: Content) -> some View {
    BarEdgeReader { edge in
      content
        .environment(\.sideDock, edge != nil)
        .overlay {
          if let edge {
            GeometryReader { proxy in
              let leading = edge == .leading
              // The bar is the safe area's inset on that edge, so the dock takes its width.
              // The system centers its own items toward the content side of the bar.
              Dock(vertical: true)
                .padding(leading ? .leading : .trailing, 12)
                .frame(width: leading ? proxy.safeAreaInsets.leading : proxy.safeAreaInsets.trailing)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: leading ? .bottomLeading : .bottomTrailing)
                .ignoresSafeArea(.container, edges: .horizontal)
            }
          }
        }
    }
  }
}

/// The places, in place of the system tab bar: a row of icons centered at the bottom of each
/// tab's first page, the current one on a background of its own and no pill around them, or,
/// with `vertical`, a full-size column for the system's bar at the side, which also carries
/// Settings and the new thread or note button (`NewButton`; beside the bottom row it floats
/// above it instead). The places are icons only; Notes is one of them only while it is
/// switched on in Settings.
struct Dock: View {
  var vertical = false
  @Environment(AppNav.self) private var nav
  @Environment(RemoteHub.self) private var hub
  @AppStorage(NotesTab.storageKey) private var notesTab = false

  var body: some View {
    if vertical {
      VStack(spacing: 10) {
        SettingsButton(always: true)
        NewButton(vertical: true)
        VStack(spacing: 4) { items }
          .padding(4)
          .owlCard(Theme.card, radius: 26, stroke: Theme.border.opacity(0.6))
      }
      .padding(.bottom, 8)
    } else {
      // No shared pill: the places stand on the bottom bar's blur, only the current one with
      // a background of its own.
      HStack(spacing: 20) { items }
        .frame(maxWidth: 460, minHeight: 48)
        .padding(.horizontal, 16)
        .padding(.bottom, 8)
    }
  }

  @ViewBuilder
  private var items: some View {
    item(.threads, title: "Threads", systemImage: "bubble.left")
    item(.inbox, title: "Needs You", systemImage: "tray", badge: hub.shownAttention.count)
    if notesTab { item(.notes, title: "Notes", systemImage: "doc.text") }
  }

  private func item(_ tab: RootView.Tab, title: LocalizedStringKey, systemImage: String, badge: Int = 0) -> some View {
    let selected = nav.tab == tab
    return Button {
      nav.tab = tab
    } label: {
      Image(systemName: systemImage)
        .font(.system(size: vertical ? 17 : 18, weight: .semibold))
        .foregroundStyle(selected ? Theme.foreground : Theme.secondary)
        .frame(minWidth: vertical ? 44 : 64, minHeight: vertical ? 44 : 40)
        // Beside the bottom row the current place takes the light gray of the page's chips; in
        // the side column it is raised off the column's own card.
        .background(selected ? (vertical ? Theme.raised : Theme.card) : .clear, in: Capsule())
        .shadow(color: .black.opacity(selected && vertical ? 0.1 : 0), radius: 2, y: 1)
        .overlay(alignment: .topTrailing) {
          if badge > 0 { count(badge).offset(x: vertical ? 3 : -4, y: vertical ? -1 : -4) }
        }
        .contentShape(Capsule())
    }
    .buttonStyle(PressStyle())
    .accessibilityLabel(Text(title))
    .accessibilityValue(Text(verbatim: badge > 0 ? "\(badge)" : ""))
    .accessibilityAddTraits(selected ? .isSelected : [])
  }

  private func count(_ value: Int) -> some View {
    Text(verbatim: "\(value)")
      .font(OwlFont.monoBold)
      .foregroundStyle(Theme.onMoon)
      .padding(.horizontal, 5)
      .frame(minWidth: 18, minHeight: 18)
      .background(Theme.moon, in: Capsule())
  }
}

/// The round button for a new note on Notes, or a new thread elsewhere unless the Mac runs
/// one conversation. Beside the bottom dock it floats at the bottom right above it; in the
/// side column it stands in the dock.
struct NewButton: View {
  var vertical = false
  @Environment(AppNav.self) private var nav
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    if shows { button }
  }

  private var shows: Bool {
    nav.tab == .notes || !(hub.selectedHost.map { hub.isSingleThread($0.deviceId) } ?? false)
  }

  private var button: some View {
    let note = nav.tab == .notes
    return Button {
      if note {
        nav.newNoteTick += 1
      } else {
        nav.tab = .threads
        nav.newThreadTick += 1
      }
    } label: {
      ZStack {
        if nav.creatingThread {
          ProgressView().tint(Theme.onPrimary)
        } else {
          Image(systemName: "plus").font(.system(size: vertical ? 20 : 22, weight: .bold))
        }
      }
      .foregroundStyle(Theme.onPrimary)
      .frame(width: vertical ? 52 : 56, height: vertical ? 52 : 56)
      .owlCard(Theme.primary, radius: vertical ? 26 : 28, shadow: vertical ? 3 : 8)
    }
    .buttonStyle(PressStyle())
    .disabled(nav.creatingThread || (!note && hub.selectedHost == nil))
    .accessibilityLabel(note ? Text("New note") : Text("New thread"))
  }
}

/// A plain button that still answers a press: it dips while held.
struct PressStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .scaleEffect(configuration.isPressed ? 0.95 : 1)
      .opacity(configuration.isPressed ? 0.85 : 1)
      .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
  }
}

/// The way into Settings, at the top right of every tab. Where the dock stands in the bar at
/// the side it carries Settings, so the ones in the pages step aside.
struct SettingsButton: View {
  /// Show even where the side dock has one: the side dock's own.
  var always = false
  @Environment(AppNav.self) private var nav
  @Environment(\.sideDock) private var sideDock

  var body: some View {
    if always || !sideDock { button }
  }

  private var button: some View {
    Button {
      nav.showSettings = true
    } label: {
      Image(systemName: "slider.horizontal.3")
        .font(.system(size: 16, weight: .semibold))
        .foregroundStyle(Theme.foreground)
        .frame(width: 44, height: 44)
        .owlCard(Theme.card, radius: 22, shadow: 2)
    }
    .buttonStyle(PressStyle())
    .accessibilityLabel(Text("Settings"))
  }
}

/// A tab's own title row: the large title, an optional count, and Settings unless the page
/// has it in a row above.
struct PageHeader: View {
  let title: LocalizedStringKey
  var count: Int?
  var settings = true
  @Environment(\.sideDock) private var sideDock

  var body: some View {
    // With the bars at the side nothing sits above the page, so the title keeps its own
    // distance from the top edge.
    row.padding(.top, sideDock ? 12 : 0)
  }

  private var row: some View {
    HStack(alignment: .center, spacing: 10) {
      HStack(alignment: .firstTextBaseline, spacing: 10) {
        Text(title).displayFont(.largeTitle.weight(.bold), size: 38, relativeTo: .largeTitle)
        if let count {
          Text(verbatim: "\(count)").font(OwlFont.mono(13, relativeTo: .footnote)).foregroundStyle(Theme.secondary)
        }
      }
      .accessibilityElement(children: .combine)
      .accessibilityAddTraits(.isHeader)
      Spacer(minLength: 8)
      if settings { SettingsButton() }
    }
  }
}

/// One choice out of a few, as a row of pills in a track.
struct SegmentedPills<Value: Hashable>: View {
  @Binding var selection: Value
  let options: [(value: Value, title: Text)]

  var body: some View {
    HStack(spacing: 4) {
      ForEach(options, id: \.value) { option in
        let selected = option.value == selection
        Button {
          selection = option.value
        } label: {
          option.title
            .font(.subheadline.weight(selected ? .semibold : .medium))
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .foregroundStyle(selected ? Theme.background : Theme.foreground)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(selected ? Theme.accent : .clear, in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(PressStyle())
        .accessibilityAddTraits(selected ? .isSelected : [])
      }
    }
    .padding(4)
    .owlCard(Theme.card, radius: 26, shadow: 0)
  }
}
