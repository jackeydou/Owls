import SwiftUI

/// A device glyph in its color, drawn from the same 16-unit outlines as the desktop's
/// `DeviceGlyphIcon` (`renderer/src/remote/device-icon.tsx`). Decorative: the device's name
/// sits beside it or in the accessibility label of what holds it.
struct DeviceGlyphView: View {
  let icon: DeviceIcon
  var size: CGFloat = 16
  /// Gray instead of the device's color, as for a device left out of a filter.
  var muted = false

  var body: some View {
    // The desktop's stroke: at least one point, a little heavier on larger glyphs.
    let width = max(1, size * 1.25 / 24)
    DeviceGlyphShape(glyph: icon.glyph)
      .stroke(style: StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round))
      .foregroundStyle(muted ? Theme.secondary : icon.tone.color)
      .frame(width: size, height: size)
      .accessibilityHidden(true)
  }
}

extension DeviceIcon.Tone {
  /// `--owl-device-*` in `device-icon.css`, light and dark.
  var color: Color {
    switch self {
    case .graphite: return Theme.dynamic(light: 0x1A1C1F, dark: 0xE8E8E8)
    case .blue: return Theme.dynamic(light: 0x2F62C9, dark: 0x7EA3EE)
    case .purple: return Theme.dynamic(light: 0x8B55C9, dark: 0xB996E6)
    case .brown: return Theme.dynamic(light: 0x8A5A3C, dark: 0xC99A78)
    case .indigo: return Theme.dynamic(light: 0x4F46B8, dark: 0x9B95EC)
    case .rose: return Theme.dynamic(light: 0xB8456E, dark: 0xE48AAB)
    }
  }
}

/// The outline of one glyph, scaled from the 16-unit grid into the rect.
struct DeviceGlyphShape: Shape {
  let glyph: DeviceIcon.Glyph

  func path(in rect: CGRect) -> Path {
    var path = Path()
    let scale = min(rect.width, rect.height) / 16
    func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      CGPoint(x: rect.minX + x * scale, y: rect.minY + y * scale)
    }
    func box(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ r: CGFloat) {
      path.addRoundedRect(
        in: CGRect(x: rect.minX + x * scale, y: rect.minY + y * scale, width: w * scale, height: h * scale),
        cornerSize: CGSize(width: r * scale, height: r * scale),
        style: .circular
      )
    }
    func line(_ points: (CGFloat, CGFloat)...) {
      guard let first = points.first else { return }
      path.move(to: p(first.0, first.1))
      for point in points.dropFirst() { path.addLine(to: p(point.0, point.1)) }
    }
    switch glyph {
    case .desktop:
      box(2, 2.5, 12, 8.5, 1.25)
      line((6, 14), (10, 14))
      line((8, 11), (8, 14))
    case .laptop:
      box(3, 3.25, 10, 7.5, 1.25)
      line((1.5, 12.75), (14.5, 12.75))
    case .mini:
      box(2, 5.5, 12, 5.5, 1.6)
      line((5, 8.25), (7, 8.25))
    case .imac:
      box(1.5, 2, 13, 9.5, 1.5)
      line((1.5, 9), (14.5, 9))
      line((6.5, 14.5), (9.5, 14.5))
      line((8, 11.5), (8, 14.5))
    case .studio:
      box(2.5, 4, 11, 8.5, 2)
      line((5, 10), (6.5, 10))
    case .tower:
      box(4, 1.5, 8, 13, 1.5)
      line((6.5, 4.5), (9.5, 4.5))
      line((6.5, 7), (9.5, 7))
    case .server:
      box(2, 2.5, 12, 4.5, 1)
      box(2, 9, 12, 4.5, 1)
      line((4.5, 4.75), (5.5, 4.75))
      line((4.5, 11.25), (5.5, 11.25))
    case .terminal:
      box(1.5, 2.5, 13, 11, 1.5)
      line((4.5, 6.5), (6.5, 8.25), (4.5, 10))
      line((8, 10.5), (11, 10.5))
    case .home:
      line((2.5, 7.5), (8, 3), (13.5, 7.5), (13.5, 13.5), (2.5, 13.5))
      path.closeSubpath()
      line((6.5, 13.5), (6.5, 10), (9.5, 10), (9.5, 13.5))
    case .briefcase:
      box(2, 5, 12, 8.5, 1.5)
      line((6, 5), (6, 3.5), (10, 3.5), (10, 5))
      line((2, 9), (14, 9))
    case .phone:
      box(4.5, 1.5, 7, 13, 1.75)
      line((7.25, 12), (8.75, 12))
    }
    return path
  }
}
