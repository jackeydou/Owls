import SwiftUI
import UIKit

/// Colors from the desktop app's tokens. Standard follows `assets/main.css`: near-black ink
/// on white in light mode, white on #181818 in dark, with the brighter 300 shades for status in
/// dark mode. Hand-drawn (`doodle`) follows `skin-doodle.css`: warm paper, soft pencil lines, and
/// a deep green main action in light mode; navy paper and an amber main action in dark.
enum Theme {
  static let accent = skinned(Swatch(0x1A1C1F, 0xFFFFFF), doodle: Swatch(0x235D54, 0xF5BE57))
  static let background = skinned(Swatch(0xFFFFFF, 0x181818), doodle: Swatch(0xFCF9EF, 0x1B263B))
  static let groupedBackground = skinned(Swatch(0xF2F2F2, 0x0D0D0D), doodle: Swatch(0xFCF9EF, 0x1B263B))
  static let elevated = skinned(Swatch(0xFFFFFF, 0x212121), doodle: Swatch(0xFFFEF9, 0x26364E))
  static let foreground = skinned(Swatch(0x1A1C1F, 0xFFFFFF), doodle: Swatch(0x263533, 0xF7EFDD))
  static let secondary = skinned(Swatch(0x5F6062, 0xB4B4B4), doodle: Swatch(0x626E66, 0xBBC7D1))
  static let tertiary = skinned(Swatch(0x6B6C6E, 0x9C9C9C), doodle: Swatch(0x626E66, 0xBBC7D1))
  static let fill = skinned(Swatch(0x1A1C1F, 0xFFFFFF, lightAlpha: 0.05, darkAlpha: 0.07), doodle: Swatch(0xEEEEDE, 0x34455C))
  /// Hairlines in Standard; the soft pencil line around Hand-drawn's cards, pills, and bars.
  static let border = skinned(Swatch(0x1A1C1F, 0xFFFFFF, lightAlpha: 0.1, darkAlpha: 0.12), doodle: Swatch(0x99A59A, 0xF7EFDD, lightAlpha: 0.55, darkAlpha: 0.18))
  static let userBubble = skinned(Swatch(0xF1F1F1, 0x2A2A2A), doodle: Swatch(0xEEEEDE, 0x34455C))
  static let code = skinned(Swatch(0xF5F5F5, 0x242424), doodle: Swatch(0xF4F2E5, 0x2A394F))
  /// Links in messages: the desktop's `--owl-link`, blue without an underline.
  static let link = skinned(Swatch(0x0B6BCB, 0x5EAEFF), doodle: Swatch(0x37598C, 0xB2CDFA))
  static let connector = skinned(Swatch(0xAFAFAF, 0x5D5D5D), doodle: Swatch(0x99A59A, 0x586B7B))
  /// Hand-drawn's top and bottom bars: the desktop sidebar's sage paper.
  static let chrome = skinned(Swatch(0xFFFFFF, 0x181818), doodle: Swatch(0xEAF0E6, 0x141F31))

  /// The main action: ink in Standard, deep green (amber in dark mode) in Hand-drawn.
  static let primary = skinned(Swatch(0x1A1C1F, 0xFFFFFF), doodle: Swatch(0x235D54, 0xF5BE57))
  static let onPrimary = skinned(Swatch(0xFFFFFF, 0x181818), doodle: Swatch(0xFFFEF6, 0x1B263B))

  static let success = skinned(Swatch(0x007A30, 0x5FD68E), doodle: Swatch(0x17603A, 0xC9F2D6))
  static let successDot = skinned(Swatch(0x00A240, 0x40C977), doodle: Swatch(0x377355, 0x8EC9A5))
  static let warning = skinned(Swatch(0x9A3A04, 0xFF9D6B), doodle: Swatch(0x965918, 0xF4C16D))
  static let warningDot = skinned(Swatch(0xE25507, 0xFF8549), doodle: Swatch(0xF6BC4B, 0xFAC065))
  static let warningTint = skinned(Swatch(0xFFFAF6, 0x24170F), doodle: Swatch(0xFDEFCF, 0x5C4410))
  static let warningBorder = skinned(Swatch(0xE25507, 0xFF8549, lightAlpha: 0.22, darkAlpha: 0.32), doodle: Swatch(0xF6BC4B, 0xFAC065, lightAlpha: 0.7, darkAlpha: 0.5))
  static let danger = skinned(Swatch(0xC4261F, 0xFF7A77), doodle: Swatch(0xB03931, 0xFF9486))
  static let dangerDot = skinned(Swatch(0xC4261F, 0xFF7A77), doodle: Swatch(0xB03931, 0xFF9486))
  static let dangerTint = skinned(Swatch(0xFDF0EF, 0x3A1513), doodle: Swatch(0xFBE4DD, 0x55302F))
  static let info = skinned(Swatch(0x0062C4, 0x5CAFFF), doodle: Swatch(0x43577C, 0xB2CDFA))
  static let infoDot = skinned(Swatch(0x0285FF, 0x339CFF), doodle: Swatch(0x43577C, 0xB2CDFA))
  static let infoTint = skinned(Swatch(0xF0F7FF, 0x0D2236), doodle: Swatch(0xE4EAF3, 0x33486B))
  /// A worker that is running: plain secondary text in Standard, the amber "running" pill in Hand-drawn.
  static let running = skinned(Swatch(0x5F6062, 0xB4B4B4), doodle: Swatch(0x7A4D00, 0xFFE3A1))
  static let runningTint = skinned(Swatch(0x1A1C1F, 0xFFFFFF, lightAlpha: 0.05, darkAlpha: 0.07), doodle: Swatch(0xFDEFCF, 0x5C4410))
  static let added = skinned(Swatch(0xEEFAF2, 0x12301E), doodle: Swatch(0xDCF2E3, 0x1F5A3A))
  static let removed = skinned(Swatch(0xFDF0EF, 0x3A1513), doodle: Swatch(0xFBE4DD, 0x55302F))

  /// The panel behind the owls that are out, a worker's card, and command blocks: dark, except
  /// in Hand-drawn's light mode, where ink-outlined owls need paper behind them.
  static let night = skinned(Swatch(0x1A1C1F, 0x212121), doodle: Swatch(0xEAF0E6, 0x26364E))
  static let onNight = skinned(Swatch(0xFFFFFF, 0xFFFFFF), doodle: Swatch(0x263533, 0xF7EFDD))
  static let onNightMuted = skinned(Swatch(0xB4B4B4, 0xB4B4B4), doodle: Swatch(0x5A665E, 0xBBC7D1))
  static let nightRaised = skinned(Swatch(0x2E3034, 0x333333), doodle: Swatch(0xFFFEF9, 0x34455C))
  static let moon = skinned(Swatch(0xFFB000, 0xFFB000), doodle: Swatch(0xF6BC4B, 0xFAC065))
  static let onMoon = skinned(Swatch(0x12162B, 0x12162B), doodle: Swatch(0x263533, 0x1B263B))
  static let star = skinned(Swatch(0xFFFFFF, 0xFFFFFF), doodle: Swatch(0xF6BC4B, 0xF7EFDD))
  /// Amber words on `night`, dark enough to read on Hand-drawn's light panel.
  static let onNightAccent = skinned(Swatch(0xFFB000, 0xFFB000), doodle: Swatch(0x8A5214, 0xFAC065))
  /// A quiet surface on the page: cards, the dock, round icon buttons.
  static let card = skinned(Swatch(0xF2F2F2, 0x212121), doodle: Swatch(0xFFFEF9, 0x26364E))
  /// A surface raised off a card: the dock's selected item, a small count.
  static let raised = skinned(Swatch(0xFFFFFF, 0x333333), doodle: Swatch(0xEEEEDE, 0x34455C))
  static let chip = skinned(Swatch(0xE6E6E6, 0x333333), doodle: Swatch(0xEEEEDE, 0x34455C))
  static let branch = dynamic(light: 0xC9935A, dark: 0xD6A26A)
  static let branchShade = dynamic(light: 0x9C6B3C, dark: 0xA87747)
  static let leaf = dynamic(light: 0x2FAE8F, dark: 0x3FC7A4)

  /// Hand-drawn's pigments: brush strokes, focus, and numbered steps.
  static let doodleAmber = skinned(Swatch(0xF6BC4B, 0xFAC065), doodle: Swatch(0xF6BC4B, 0xFAC065))
  static let doodleIndigo = skinned(Swatch(0x43577C, 0xB2CDFA), doodle: Swatch(0x43577C, 0xB2CDFA))
  static let doodleTeal = skinned(Swatch(0x50827C, 0x8EC4AF), doodle: Swatch(0x50827C, 0x8EC4AF))
  static let doodleCoral = skinned(Swatch(0xA34F2B, 0xFFA674), doodle: Swatch(0xA34F2B, 0xFFA674))
  /// The soft shadow under Hand-drawn's cards.
  static let doodleShade = skinned(Swatch(0x253C31, 0x080E18, lightAlpha: 0.1, darkAlpha: 0.3), doodle: Swatch(0x253C31, 0x080E18, lightAlpha: 0.1, darkAlpha: 0.3))

  struct Swatch {
    var light: UInt32
    var dark: UInt32
    var lightAlpha: CGFloat = 1
    var darkAlpha: CGFloat = 1

    init(_ light: UInt32, _ dark: UInt32, lightAlpha: CGFloat = 1, darkAlpha: CGFloat = 1) {
      self.light = light
      self.dark = dark
      self.lightAlpha = lightAlpha
      self.darkAlpha = darkAlpha
    }
  }

  static func skinned(_ standard: Swatch, doodle: Swatch) -> Color {
    Color(uiSkinned(standard, doodle: doodle))
  }

  /// A color that follows both light/dark mode and `Skin.current`.
  static func uiSkinned(_ standard: Swatch, doodle: Swatch) -> UIColor {
    UIColor { traits in
      let swatch: Swatch
      switch Skin.current {
      case .standard: swatch = standard
      case .doodle: swatch = doodle
      }
      return traits.userInterfaceStyle == .dark
        ? UIColor(hex: swatch.dark, alpha: swatch.darkAlpha)
        : UIColor(hex: swatch.light, alpha: swatch.lightAlpha)
    }
  }

  static func dynamic(light: UInt32, dark: UInt32, lightAlpha: CGFloat = 1, darkAlpha: CGFloat = 1) -> Color {
    let swatch = Swatch(light, dark, lightAlpha: lightAlpha, darkAlpha: darkAlpha)
    return skinned(swatch, doodle: swatch)
  }
}

extension UIColor {
  convenience init(hex: UInt32, alpha: CGFloat = 1) {
    self.init(
      red: CGFloat((hex >> 16) & 0xFF) / 255,
      green: CGFloat((hex >> 8) & 0xFF) / 255,
      blue: CGFloat(hex & 0xFF) / 255,
      alpha: alpha
    )
  }
}

/// How a worker or thread is doing, for its dot and label.
enum Tone {
  case working, waiting, done, failed, idle

  var dot: Color? {
    switch self {
    case .waiting: return Theme.warningDot
    case .done: return Theme.successDot
    case .failed: return Theme.dangerDot
    case .working, .idle: return nil
    }
  }

  var text: Color {
    switch self {
    case .waiting: return Theme.warning
    case .done: return Theme.success
    case .failed: return Theme.danger
    case .working: return Theme.running
    case .idle: return Theme.secondary
    }
  }

  /// The fill of Hand-drawn's status pill.
  var tint: Color {
    switch self {
    case .waiting: return Theme.warningTint
    case .done: return Theme.added
    case .failed: return Theme.dangerTint
    case .working: return Theme.runningTint
    case .idle: return Theme.elevated
    }
  }
}

extension Worker {
  /// The worker's state as the desktop's `workerState` words it.
  func tone(pendingRequests: Int) -> Tone {
    if pendingRequests > 0 { return .waiting }
    switch status {
    case .starting, .running: return .working
    case .waiting: return .waiting
    case .failed: return .failed
    case .reported, .idle:
      switch report?.status {
      case "done": return .done
      case "blocked": return .failed
      case "needs_input": return .waiting
      default: return .idle
      }
    default: return .idle
    }
  }

  func stateLabel(pendingRequests: Int) -> String {
    if pendingRequests > 0 { return String(localized: "Waiting for approval") }
    switch status {
    case .queued: return String(localized: "Queued")
    case .starting, .running: return String(localized: "Running")
    case .waiting: return String(localized: "Waiting for approval")
    case .stopped: return String(localized: "Stopped")
    case .failed: return String(localized: "Failed")
    case .reported, .idle:
      switch report?.status {
      case "done": return String(localized: "Done")
      case "blocked": return String(localized: "Blocked")
      case "needs_input": return String(localized: "Needs your decision")
      case "progress": return String(localized: "Making progress")
      default: return String(localized: "Idle")
      }
    case .removed: return String(localized: "Removed")
    case .unknown: return ""
    }
  }
}

/// A small status dot pinned to an avatar's corner, as the desktop's `WorkerAvatar` badges it.
struct StatusBadge: ViewModifier {
  let color: Color?
  let size: CGFloat

  func body(content: Content) -> some View {
    content.overlay(alignment: .bottomTrailing) {
      if let color {
        Circle()
          .fill(color)
          .frame(width: size, height: size)
          .overlay(Circle().stroke(Theme.background, lineWidth: 2))
          .offset(x: 2, y: 2)
      }
    }
  }
}

extension View {
  func statusBadge(_ color: Color?, size: CGFloat = 11) -> some View {
    modifier(StatusBadge(color: color, size: size))
  }
}

enum RelativeTime {
  private static let parser: ISO8601DateFormatter = {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter
  }()
  private static let fallback = ISO8601DateFormatter()

  static func date(_ iso: String) -> Date? { parser.date(from: iso) ?? fallback.date(from: iso) }

  /// How long ago in the fewest characters, for the small facts in a row: "53s", "2m", "3h".
  static func compact(_ iso: String, now: Date = Date()) -> String {
    guard let date = date(iso) else { return "" }
    let formatter = DateComponentsFormatter()
    formatter.unitsStyle = .abbreviated
    formatter.maximumUnitCount = 1
    formatter.allowedUnits = [.second, .minute, .hour, .day, .weekOfMonth]
    return formatter.string(from: max(0, now.timeIntervalSince(date))) ?? ""
  }

  static func short(_ iso: String, now: Date = Date()) -> String {
    guard let date = date(iso) else { return "" }
    let formatter = RelativeDateTimeFormatter()
    formatter.unitsStyle = .short
    return formatter.localizedString(for: date, relativeTo: now)
  }
}
