import Foundation

/// How a device looks wherever the phone tells devices apart: the thread list, its filter,
/// a thread's header, and requests between devices. Mirrors `shared/device-icons.ts`.
struct DeviceIcon: Equatable, Hashable {
  /// `DEVICE_GLYPHS` on the desktop; the phone draws the ones a Mac gets by default and
  /// falls back to `desktop` for the rest.
  enum Glyph: String, CaseIterable {
    case desktop, laptop, mini, imac, studio, tower, server, terminal, home, briefcase, phone
  }

  /// `DEVICE_COLORS` on the desktop. Green and amber stay out: they mean running and waiting.
  enum Tone: String, CaseIterable {
    case graphite, blue, purple, brown, indigo, rose
  }

  let glyph: Glyph
  let tone: Tone

  /// Colors handed out to other devices by default; graphite stays the desktop's own.
  private static let otherTones: [Tone] = [.blue, .purple, .brown, .indigo, .rose]

  /// The icon of a paired Mac. The phone is never "this device", so every Mac is another
  /// device to it: `defaultDeviceIcon(id, 'mac', false)`, the look the Macs give each other.
  static func of(deviceId: String) -> DeviceIcon {
    DeviceIcon(glyph: .laptop, tone: otherTones[hashIndex(deviceId, size: otherTones.count)])
  }

  /// FNV-1a over UTF-16 code units, as `hashIndex` in `shared/device-icons.ts` runs it.
  static func hashIndex(_ key: String, size: Int) -> Int {
    var hash: UInt32 = 2_166_136_261
    for unit in key.utf16 {
      hash ^= UInt32(unit)
      hash = hash &* 16_777_619
    }
    return Int(hash % UInt32(size))
  }
}
