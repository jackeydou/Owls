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
  /// A thread is being created on the Mac; the dock's button spins meanwhile.
  var creatingThread = false
}

extension View {
  /// The dock at the bottom of a tab's first page. It belongs to that page, not to the window,
  /// so a page pushed over it (a thread, a worker, a note) covers it with its own bottom bar,
  /// and beside a split view's detail it stays under the list.
  func dock(hidden: Bool = false) -> some View {
    modifier(DockInset(hidden: hidden))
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

private struct DockInset: ViewModifier {
  let hidden: Bool
  @Environment(\.sideDock) private var sideDock

  func body(content: Content) -> some View {
    content.safeAreaInset(edge: .bottom, spacing: 0) {
      if !hidden && !sideDock { Dock() }
    }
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

/// The three places and one round button for a new thread or note, in place of the system tab
/// bar: a floating bar at the bottom of each tab's first page, or, with `vertical`, a column
/// for the system's bar at the side, which also carries Settings.
struct Dock: View {
  var vertical = false
  @Environment(AppNav.self) private var nav
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    if vertical {
      VStack(spacing: 10) {
        SettingsButton(always: true)
        newButton
        VStack(spacing: 4) {
          item(.threads, title: "Threads", systemImage: "bubble.left", named: false)
          item(.inbox, title: "Needs You", systemImage: "tray", badge: hub.attention.count, named: false)
          item(.notes, title: "Notes", systemImage: "doc.text", named: false)
        }
        .padding(4)
        .owlCard(Theme.card, radius: 26, stroke: Theme.border.opacity(0.6))
      }
      .padding(.bottom, 8)
    } else {
      // Under a narrow column the tab in front drops its name rather than cutting it short.
      ViewThatFits(in: .horizontal) {
        bar(names: true)
        bar(names: false)
      }
    }
  }

  private func bar(names: Bool) -> some View {
    HStack(spacing: 10) {
      HStack(spacing: 4) {
        item(.threads, title: "Threads", systemImage: "bubble.left", named: names)
        item(.inbox, title: "Needs You", systemImage: "tray", badge: hub.attention.count, named: names)
        item(.notes, title: "Notes", systemImage: "doc.text", named: names)
      }
      .padding(.horizontal, 8)
      .frame(height: 60)
      .owlCard(Theme.card, radius: 30, stroke: Theme.border.opacity(0.6))
      newButton
    }
    .frame(maxWidth: 460)
    .padding(.horizontal, 16)
    .padding(.bottom, 8)
  }

  @ViewBuilder
  private func item(_ tab: RootView.Tab, title: LocalizedStringKey, systemImage: String, badge: Int = 0, named: Bool) -> some View {
    let selected = nav.tab == tab
    Button {
      nav.tab = tab
    } label: {
      HStack(spacing: 7) {
        Image(systemName: systemImage).font(.system(size: 17, weight: .semibold))
        if selected && named { Text(title).font(.subheadline.weight(.semibold)).lineLimit(1).fixedSize() }
        if selected && named && badge > 0 { count(badge) }
      }
      .foregroundStyle(selected ? Theme.foreground : Theme.secondary)
      .frame(maxWidth: selected && !vertical ? .infinity : nil)
      .frame(minWidth: vertical ? 44 : 64, minHeight: 44)
      .background(selected ? Theme.raised : .clear, in: Capsule())
      .shadow(color: .black.opacity(selected ? 0.1 : 0), radius: 2, y: 1)
      .overlay(alignment: .topTrailing) {
        if (!selected || !named) && badge > 0 { count(badge).offset(x: vertical ? 3 : -8, y: vertical ? -1 : 4) }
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

  private var newButton: some View {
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
          Image(systemName: "plus").font(.system(size: 20, weight: .bold))
        }
      }
      .foregroundStyle(Theme.onPrimary)
      .frame(width: vertical ? 52 : 60, height: vertical ? 52 : 60)
      .owlCard(Theme.primary, radius: 30)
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

/// A tab's own title row: the large title, an optional count, and Settings.
struct PageHeader: View {
  let title: LocalizedStringKey
  var count: Int?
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
      SettingsButton()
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
