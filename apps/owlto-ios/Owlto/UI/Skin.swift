import SwiftUI
import UIKit

/// The app's look. Standard and Hand-drawn (`doodle`, the key the desktop also kept) are the
/// desktop's `settings.skin`; Standard is the default, as there. Standard follows the desktop's
/// `assets/main.css`; Hand-drawn follows `skin-doodle.css` and the Owlto website:
/// warm paper, soft pencil outlines and shadows, brush-lettered titles, and painted owls. Like on
/// the desktop, a skin changes colors, art, outlines, shadows, and title fonts, never the
/// layout. The phone keeps its own choice; it is not synced from the Mac.
enum Skin: String, CaseIterable, Identifiable {
  case standard, doodle

  static let storageKey = "skin"

  var id: String { rawValue }

  var label: LocalizedStringKey {
    switch self {
    case .standard: return "Standard"
    case .doodle: return "Hand-drawn"
    }
  }

  /// The skin `Theme`'s colors resolve with. UIColor providers cannot read the SwiftUI
  /// environment, so `RootView` mirrors the stored setting here (see `activate`) and rebuilds
  /// its views when it changes, which makes every color resolve again.
  nonisolated(unsafe) private(set) static var current: Skin =
    Skin(rawValue: UserDefaults.standard.string(forKey: storageKey) ?? "") ?? .standard

  /// Whether `SkinAppearance` has styled UIKit's bars in this process yet.
  @MainActor private static var appliedToBars = false

  /// Makes `skin` the one colors and bars draw with. Cheap and idempotent, so `RootView` can
  /// call it from `body`, before any child view resolves a color.
  @MainActor
  static func activate(_ skin: Skin) {
    guard skin != current || !appliedToBars else { return }
    let changed = skin != current
    current = skin
    // Standard keeps UIKit's own bars untouched unless Hand-drawn restyled them earlier.
    if skin == .doodle || changed { SkinAppearance.apply(skin) }
    appliedToBars = true
  }
}

extension EnvironmentValues {
  @Entry var skin: Skin = .standard
}

/// Hand-drawn's navigation and tab bars: sage paper, a hairline, and brush-lettered titles.
/// UIKit bars read their appearance proxies when they are created, so this runs before
/// `RootView` rebuilds its views for a new skin.
@MainActor
enum SkinAppearance {
  static func apply(_ skin: Skin) {
    let navigation = UINavigationBar.appearance()
    let tabs = UITabBar.appearance()
    guard skin == .doodle else {
      navigation.standardAppearance = UINavigationBarAppearance()
      navigation.compactAppearance = nil
      navigation.scrollEdgeAppearance = nil
      tabs.standardAppearance = UITabBarAppearance()
      tabs.scrollEdgeAppearance = nil
      return
    }

    let ink = UIColor(Theme.foreground)

    let bar = UINavigationBarAppearance()
    bar.configureWithOpaqueBackground()
    bar.backgroundColor = UIColor(Theme.chrome)
    bar.shadowColor = UIColor(Theme.border)
    bar.titleTextAttributes = [.font: OwlFont.uiBrush(21, relativeTo: .headline), .foregroundColor: ink]
    bar.largeTitleTextAttributes = [.font: OwlFont.uiBrush(40, relativeTo: .largeTitle), .foregroundColor: ink]

    // At the top of a page the large title sits on the page's own paper, with no rule.
    let edge = UINavigationBarAppearance()
    edge.configureWithTransparentBackground()
    edge.titleTextAttributes = bar.titleTextAttributes
    edge.largeTitleTextAttributes = bar.largeTitleTextAttributes

    navigation.standardAppearance = bar
    navigation.compactAppearance = bar
    navigation.scrollEdgeAppearance = edge

    let tab = UITabBarAppearance()
    tab.configureWithOpaqueBackground()
    tab.backgroundColor = UIColor(Theme.chrome)
    tab.shadowColor = UIColor(Theme.border)
    for item in [tab.stackedLayoutAppearance, tab.inlineLayoutAppearance, tab.compactInlineLayoutAppearance] {
      let font = label(.medium)
      item.normal.iconColor = UIColor(Theme.secondary)
      item.normal.titleTextAttributes = [.font: font, .foregroundColor: UIColor(Theme.secondary)]
      item.selected.iconColor = ink
      item.selected.titleTextAttributes = [.font: label(.semibold), .foregroundColor: ink]
      item.normal.badgeBackgroundColor = UIColor(Theme.primary)
      item.normal.badgeTextAttributes = [.foregroundColor: UIColor(Theme.onPrimary)]
    }
    tabs.standardAppearance = tab
    tabs.scrollEdgeAppearance = tab
  }

  private static func label(_ weight: UIFont.Weight) -> UIFont {
    UIFontMetrics(forTextStyle: .caption2).scaledFont(for: .systemFont(ofSize: 10, weight: weight))
  }
}

/// A rounded rectangle whose corners differ a little, as a hand draws them.
struct HandDrawnRect: InsettableShape {
  var radius: CGFloat
  var inset: CGFloat = 0

  func path(in rect: CGRect) -> Path {
    let r = max(0, min(radius, min(rect.width, rect.height) / 2 / 1.12) - inset)
    return UnevenRoundedRectangle(
      topLeadingRadius: r * 1.1, bottomLeadingRadius: r * 1.02,
      bottomTrailingRadius: r * 1.12, topTrailingRadius: r * 0.84, style: .continuous
    )
    .path(in: rect.insetBy(dx: inset, dy: inset))
  }

  func inset(by amount: CGFloat) -> HandDrawnRect {
    HandDrawnRect(radius: radius, inset: inset + amount)
  }
}

/// A surface: in Standard a fill with an optional hairline; in Hand-drawn the same fill with a
/// soft pencil line and shadow. The shadow is drawn behind the view, so nothing grows.
struct OwlCard: ViewModifier {
  var fill: Color
  var radius: CGFloat
  /// Standard's outline; Hand-drawn outlines every card, in this color if there is one.
  var stroke: Color?
  /// How deep Hand-drawn's shadow is; 0 for none.
  var shadow: CGFloat
  var dashed: Bool
  @Environment(\.skin) private var skin

  func body(content: Content) -> some View {
    if skin == .doodle {
      let shape = HandDrawnRect(radius: radius)
      content
        .background {
          shape.fill(fill).shadow(color: shadow > 0 ? Theme.doodleShade : .clear, radius: shadow * 2, y: shadow)
        }
        .overlay(shape.strokeBorder(stroke ?? Theme.border, style: StrokeStyle(lineWidth: 1, dash: dashed ? [6, 4] : [])))
    } else {
      let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
      content
        .background(fill, in: shape)
        .overlay {
          if let stroke { shape.stroke(stroke) }
        }
    }
  }
}

extension View {
  func owlCard(_ fill: Color, radius: CGFloat = 12, stroke: Color? = nil, shadow: CGFloat = 3, dashed: Bool = false) -> some View {
    modifier(OwlCard(fill: fill, radius: radius, stroke: stroke, shadow: shadow, dashed: dashed))
  }

  /// A block of code or a diagram. Hand-drawn gives it a background only, as on the desktop.
  func codeCard(radius: CGFloat, stroke: Color? = nil) -> some View {
    modifier(CodeCard(radius: radius, stroke: stroke))
  }

  /// A title in the skin's display face; `standard` in Standard.
  func displayFont(_ standard: Font, size: CGFloat, relativeTo style: Font.TextStyle) -> some View {
    modifier(DisplayFont(standard: standard, size: size, style: style))
  }

  /// The skin's own page behind a list (warm paper in Hand-drawn). Standard keeps the system list.
  func skinnedList(grouped: Bool = false) -> some View {
    modifier(SkinnedList(grouped: grouped))
  }

  /// A row's background for `skinnedList`; Standard keeps the system row.
  func skinnedRow(_ fill: Color = Theme.background) -> some View {
    modifier(SkinnedRow(fill: fill))
  }
}

private struct CodeCard: ViewModifier {
  let radius: CGFloat
  let stroke: Color?
  @Environment(\.skin) private var skin

  func body(content: Content) -> some View {
    let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
    content
      .background(Theme.code, in: shape)
      .overlay {
        if let stroke, skin != .doodle { shape.stroke(stroke) }
      }
  }
}

private struct DisplayFont: ViewModifier {
  let standard: Font
  let size: CGFloat
  let style: Font.TextStyle
  @Environment(\.skin) private var skin
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  func body(content: Content) -> some View {
    // Read so that the brush font, scaled when it is made, is made again.
    let _ = dynamicTypeSize
    switch skin {
    case .doodle:
      content.font(OwlFont.brush(size * 1.15, relativeTo: style)).foregroundStyle(Theme.foreground)
        // The brush font's lines are taller; take that back so nothing below moves.
        .padding(.vertical, -0.13 * size)
    case .standard: content.font(standard)
    }
  }
}

private struct SkinnedList: ViewModifier {
  let grouped: Bool
  @Environment(\.skin) private var skin

  func body(content: Content) -> some View {
    if skin == .doodle {
      content
        .scrollContentBackground(.hidden)
        .background(grouped ? Theme.groupedBackground : Theme.background)
    } else {
      content
    }
  }
}

private struct SkinnedRow: ViewModifier {
  let fill: Color
  @Environment(\.skin) private var skin

  func body(content: Content) -> some View {
    if skin == .doodle {
      content.listRowBackground(fill).listRowSeparatorTint(Theme.border)
    } else {
      content
    }
  }
}

/// A worker's or Mac's state: colored text in Standard, a tinted pill in Hand-drawn.
struct StatusText: View {
  let text: String
  let color: Color
  var tint: Color = Theme.elevated
  var font: Font = .caption
  @Environment(\.skin) private var skin

  init(_ text: String, tone: Tone, font: Font = .caption) {
    self.text = text
    self.color = tone.text
    self.tint = tone == .idle ? Theme.chip : tone.tint
    self.font = font
  }

  init(_ text: String, color: Color, tint: Color, font: Font = .caption) {
    self.text = text
    self.color = color
    self.tint = tint
    self.font = font
  }

  var body: some View {
    if skin == .doodle {
      Text(text)
        .font(.caption2.weight(.semibold))
        .foregroundStyle(color)
        .lineLimit(1)
        .padding(.horizontal, 8)
        .frame(height: 20)
        .background(tint, in: Capsule())
        .overlay(Capsule().strokeBorder(color.opacity(0.25), lineWidth: 1))
        .fixedSize()
    } else {
      Text(text).font(font).foregroundStyle(color)
    }
  }
}

/// Words without a color of their own: Hand-drawn writes them in its ink instead of pure black.
struct SkinInk: ViewModifier {
  let skin: Skin

  func body(content: Content) -> some View {
    if skin == .doodle { content.foregroundStyle(Theme.foreground) } else { content }
  }
}

/// A small heading over a group of rows or a section of a page. Hand-drawn sets it
/// semibold in the muted ink.
struct SectionLabel: View {
  let text: Text
  var font: Font = .caption.weight(.semibold)
  var color: Color = Theme.tertiary
  @Environment(\.skin) private var skin

  init(_ key: LocalizedStringKey, font: Font = .caption.weight(.semibold), color: Color = Theme.tertiary) {
    self.text = Text(key)
    self.font = font
    self.color = color
  }

  init(verbatim string: String, font: Font = .caption.weight(.semibold), color: Color = Theme.tertiary) {
    self.text = Text(string)
    self.font = font
    self.color = color
  }

  var body: some View {
    if skin == .doodle {
      text.font(.footnote.weight(.semibold)).foregroundStyle(Theme.secondary).textCase(nil)
    } else {
      text.font(font).foregroundStyle(color)
    }
  }
}

/// A round icon button: a hairline circle in Standard, a soft paper button in Hand-drawn.
struct RoundIcon: View {
  let systemName: String
  var size: CGFloat = 30
  var iconSize: CGFloat = 10
  @Environment(\.skin) private var skin

  var body: some View {
    let icon = Image(systemName: systemName)
      .font(.system(size: iconSize, weight: .bold))
      .foregroundStyle(Theme.foreground)
      .frame(width: size, height: size)
    if skin == .doodle {
      icon
        .background { Circle().fill(Theme.elevated).shadow(color: Theme.doodleShade, radius: 3, y: 1) }
        .overlay(Circle().strokeBorder(Theme.border, lineWidth: 1))
    } else {
      icon.overlay(Circle().stroke(Theme.border))
    }
  }
}
