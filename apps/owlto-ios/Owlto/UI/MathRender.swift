import SwiftMath
import SwiftUI
import UIKit

/// TeX drawn by SwiftMath into template images, so a formula takes the color of the text it
/// sits in (secondary in a quote, the foreground elsewhere) in every skin and theme.
enum MathRender {
  struct Rendered {
    let image: UIImage
    /// How far the formula's baseline sits above the image's bottom edge.
    let baseline: CGFloat
  }

  private final class Box {
    let value: Rendered?
    init(_ value: Rendered?) { self.value = value }
  }

  private static let cache: NSCache<NSString, Box> = {
    let cache = NSCache<NSString, Box>()
    cache.countLimit = 400
    return cache
  }()

  /// The formula, or nil when SwiftMath cannot read the TeX (the caller then shows the source).
  @MainActor
  static func render(_ tex: String, fontSize: CGFloat, display: Bool) -> Rendered? {
    let key = "\(display ? "d" : "i")|\(fontSize)|\(tex)" as NSString
    if let hit = cache.object(forKey: key) { return hit.value }
    let value = draw(tex, fontSize: fontSize, display: display)
    cache.setObject(Box(value), forKey: key)
    return value
  }

  @MainActor
  private static func draw(_ tex: String, fontSize: CGFloat, display: Bool) -> Rendered? {
    let mode: MTMathUILabelMode = display ? .display : .text
    let math = MTMathImage(latex: tex, fontSize: fontSize, textColor: .black, labelMode: mode, textAlignment: .left)
    let (error, image) = math.asImage()
    guard error == nil, let image, image.size.width > 0, image.size.height > 0 else { return nil }

    // MTMathImage centers a line of height max(ascent + descent, fontSize / 2) in the image,
    // with the baseline `descent` above that line's bottom. The label typesets the same TeX
    // and exposes the ascent and descent the image does not.
    let label = MTMathUILabel()
    label.labelMode = mode
    label.fontSize = fontSize
    label.latex = tex
    label.frame = CGRect(x: 0, y: 0, width: 100_000, height: image.size.height)
    label.layoutSubviews()
    let ascent = label.displayList?.ascent ?? image.size.height
    let descent = label.displayList?.descent ?? 0
    let line = max(ascent + descent, fontSize / 2)
    let baseline = (image.size.height - line) / 2 + descent
    return Rendered(image: image.withRenderingMode(.alwaysTemplate), baseline: max(0, baseline))
  }
}

/// A display formula on its own row, centered, scrolling sideways when it is wider than the
/// message. TeX SwiftMath cannot read shows as code, as the Mac shows a KaTeX error.
struct MathBlockView: View {
  let tex: String
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  var body: some View {
    let size = MathFont.bodySize(dynamicTypeSize) * 1.08
    if let rendered = MathRender.render(tex, fontSize: size, display: true) {
      let formula = Image(uiImage: rendered.image)
        .foregroundStyle(Theme.foreground)
        .padding(.vertical, 2)
      ViewThatFits(in: .horizontal) {
        formula.frame(maxWidth: .infinity)
        ScrollView(.horizontal, showsIndicators: false) { formula }
          .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
      }
      .accessibilityLabel(Text(verbatim: tex))
    } else {
      Text(verbatim: tex)
        .font(.footnote.monospaced())
        .foregroundStyle(Theme.secondary)
        .textSelection(.enabled)
    }
  }
}

enum MathFont {
  /// The body text size at the reader's Dynamic Type setting, which formulas match.
  static func bodySize(_ dynamicTypeSize: DynamicTypeSize) -> CGFloat {
    let traits = UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(dynamicTypeSize))
    return UIFont.preferredFont(forTextStyle: .body, compatibleWith: traits).pointSize
  }
}
