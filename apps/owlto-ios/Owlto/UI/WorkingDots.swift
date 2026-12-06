import SwiftUI

/// Three dots bouncing in a pill, stepping through the speaker's colors, as the desktop's
/// `WorkingDots` (`app/WorkingDots.tsx`, `.owlto-working-dots` in `conversation.css`) draws
/// them. Sits next to the speaker's working owl so a quiet stretch of a turn never reads as done.
struct WorkingDots: View {
  var speaker: OwlSpeaker
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  /// One bounce cycle, and how far each dot trails the one before it.
  private static let period: TimeInterval = 1.2
  private static let delay: TimeInterval = 0.15

  var body: some View {
    TimelineView(.animation(minimumInterval: 1 / 30, paused: reduceMotion)) { timeline in
      let time = timeline.date.timeIntervalSinceReferenceDate
      HStack(spacing: 5) {
        ForEach(0..<3, id: \.self) { index in
          let lift = reduceMotion ? nil : Self.lift(time - Double(index) * Self.delay)
          Circle()
            .fill(color(index))
            .frame(width: 6, height: 6)
            .opacity(lift.map { 0.35 + 0.65 * $0 } ?? 0.7)
            .offset(y: -4 * (lift ?? 0))
        }
      }
      .frame(height: 20)
      .padding(.horizontal, 10)
    }
    .owlCard(Theme.card, radius: 10, shadow: 0)
    .accessibilityHidden(true)
  }

  /// The desktop's keyframes: up at 30% of the cycle, back down by 60%, then resting.
  private static func lift(_ time: TimeInterval) -> Double {
    let phase = time.truncatingRemainder(dividingBy: period) / period
    let progress = phase < 0 ? phase + 1 : phase
    let rise: Double
    if progress < 0.3 {
      rise = progress / 0.3
    } else if progress < 0.6 {
      rise = 1 - (progress - 0.3) / 0.3
    } else {
      return 0
    }
    // ease-in-out between keyframes
    return rise * rise * (3 - 2 * rise)
  }

  private func color(_ index: Int) -> Color {
    let (from, to) = Self.colors(speaker)
    switch index {
    case 0: return from
    case 2: return to
    default: return Self.mix(from, to)
    }
  }

  private static func colors(_ speaker: OwlSpeaker) -> (Color, Color) {
    switch speaker {
    case .router, .dreaming, .user:
      return (Theme.dynamic(light: 0x3D4450, dark: 0xE6E8EC), Theme.dynamic(light: 0xAAB1BD, dark: 0x7D8594))
    case .codex:
      return (Theme.dynamic(light: 0x1F2228, dark: 0xFFFFFF), Theme.dynamic(light: 0xA3ABB8, dark: 0x6B7280))
    case .cursor:
      return (Color(UIColor(hex: 0x7C8CFF)), Color(UIColor(hex: 0xC08CFF)))
    case .claudeCode:
      return (Color(UIColor(hex: 0xE8785A)), Color(UIColor(hex: 0xF4B860)))
    }
  }

  private static func mix(_ from: Color, _ to: Color) -> Color {
    Color(UIColor { traits in
      let a = UIColor(from).resolvedColor(with: traits)
      let b = UIColor(to).resolvedColor(with: traits)
      var (r1, g1, b1, a1): (CGFloat, CGFloat, CGFloat, CGFloat) = (0, 0, 0, 0)
      var (r2, g2, b2, a2): (CGFloat, CGFloat, CGFloat, CGFloat) = (0, 0, 0, 0)
      a.getRed(&r1, green: &g1, blue: &b1, alpha: &a1)
      b.getRed(&r2, green: &g2, blue: &b2, alpha: &a2)
      return UIColor(red: (r1 + r2) / 2, green: (g1 + g2) / 2, blue: (b1 + b2) / 2, alpha: (a1 + a2) / 2)
    })
  }
}
