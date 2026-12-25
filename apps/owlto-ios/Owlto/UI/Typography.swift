import CoreText
import SwiftUI
import UIKit

/// The app's own type: Caveat Brush for Hand-drawn's titles, as on the desktop and the website
/// (Chinese titles use PingFang SC), and JetBrains Mono for small facts such as times and
/// counts in both skins. Body text stays the system font. The font files are in `Owlto/Fonts`
/// with their Open Font License texts; they are registered here on first use rather than
/// through Info.plist. If one is missing, the system's bold and monospaced designs stand in.
enum OwlFont {
  private static let brushName = "CaveatBrush-Regular"
  private static let monoName = "JetBrainsMono-Medium"
  private static let monoBoldName = "JetBrainsMono-Bold"
  private static let available: Set<String> = {
    Set([brushName, monoName, monoBoldName].filter { name in
      if UIFont(name: name, size: 12) != nil { return true }
      guard let url = Bundle.main.url(forResource: name, withExtension: "ttf") else { return false }
      CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
      return UIFont(name: name, size: 12) != nil
    })
  }()

  /// Scaled when it is made, so a view using it reads `dynamicTypeSize` to follow changes.
  static func brush(_ size: CGFloat, relativeTo style: Font.TextStyle) -> Font {
    Font(uiBrush(size, relativeTo: style.uiKit))
  }

  /// Caveat Brush, with Chinese in a weight that holds its own next to it.
  static func uiBrush(_ size: CGFloat, relativeTo style: UIFont.TextStyle) -> UIFont {
    let metrics = UIFontMetrics(forTextStyle: style)
    guard available.contains(brushName) else { return metrics.scaledFont(for: .systemFont(ofSize: size, weight: .bold)) }
    let chinese = UIFontDescriptor(fontAttributes: [.name: "PingFangSC-Semibold"])
    let descriptor = UIFontDescriptor(fontAttributes: [.name: brushName, .cascadeList: [chinese]])
    return metrics.scaledFont(for: UIFont(descriptor: descriptor, size: size))
  }

  /// The 11pt label size.
  static var mono: Font { mono(11, relativeTo: .caption2) }
  static var monoBold: Font { mono(11, relativeTo: .caption2, bold: true) }

  static func mono(_ size: CGFloat, relativeTo style: Font.TextStyle, bold: Bool = false) -> Font {
    let name = bold ? monoBoldName : monoName
    if available.contains(name) { return .custom(name, size: size, relativeTo: style) }
    return .system(size: UIFontMetrics(forTextStyle: style.uiKit).scaledValue(for: size), weight: bold ? .bold : .medium, design: .monospaced)
  }
}

private extension Font.TextStyle {
  var uiKit: UIFont.TextStyle {
    switch self {
    case .largeTitle: return .largeTitle
    case .title: return .title1
    case .title2: return .title2
    case .title3: return .title3
    case .headline: return .headline
    case .subheadline: return .subheadline
    case .callout: return .callout
    case .footnote: return .footnote
    case .caption: return .caption1
    case .caption2: return .caption2
    default: return .body
    }
  }
}
