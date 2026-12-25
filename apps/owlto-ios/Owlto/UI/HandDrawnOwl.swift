import ImageIO
import SwiftUI
import UIKit

/// Hand-drawn's painted owls, the desktop's art in `apps/owlto-client/resources/hand-drawn` and
/// `owl-avatars/working/hand-drawn` (copied to `Owlto/HandDrawn`). A head for an owl at rest; a
/// worker that is running types on its laptop. The art has its own outline and no disc behind it.
struct HandDrawnOwl: View {
  let speaker: OwlSpeaker
  let working: Bool
  let size: CGFloat
  /// Keeps to the first frame, for Reduce Motion.
  let still: Bool
  @Environment(\.colorScheme) private var colorScheme
  @State private var frames: [UIImage] = []

  private static let framesPerSecond: Double = 25

  private var animation: String? {
    working && speaker != .user && speaker != .dreaming ? "\(speaker.art)-working" : nil
  }

  var body: some View {
    Group {
      if animation != nil, let first = frames.first {
        TimelineView(.animation(minimumInterval: 1 / Self.framesPerSecond, paused: still)) { timeline in
          let tick = Int(timeline.date.timeIntervalSinceReferenceDate * Self.framesPerSecond)
          Image(uiImage: still ? first : frames[tick % frames.count]).resizable().interpolation(.high)
        }
      } else if let head = HandDrawnArt.head(speaker.art) {
        Image(uiImage: head).resizable().interpolation(.high)
      }
    }

    .scaledToFit()
    .frame(width: size, height: size)
    // A pale rim, so the ink outline does not sink into dark paper.
    .shadow(color: colorScheme == .dark ? Theme.foreground.opacity(0.55) : .clear, radius: 0.6)
    .task(id: animation) {
      frames = []
      if let animation { frames = await HandDrawnArt.frames(animation) }
    }
    .accessibilityHidden(true)
  }
}

private extension OwlSpeaker {
  var art: String {
    switch self {
    case .router: return "hand-drawn-router"
    case .claudeCode: return "hand-drawn-claude-code"
    case .codex: return "hand-drawn-codex"
    case .cursor: return "hand-drawn-cursor"
    case .user: return "hand-drawn-user"
    case .dreaming: return "hand-drawn-dreaming"
    }
  }
}

/// Loads each picture once.
@MainActor
enum HandDrawnArt {
  private static var heads: [String: UIImage] = [:]
  private static var loading: [String: Task<[UIImage], Never>] = [:]

  static func head(_ name: String) -> UIImage? {
    if let head = heads[name] { return head }
    guard let url = url(name), let head = UIImage(contentsOfFile: url.path) else { return nil }
    heads[name] = head
    return head
  }

  /// The frames of an animated picture, decoded off the main thread.
  static func frames(_ name: String) async -> [UIImage] {
    if let task = loading[name] { return await task.value }
    guard let url = url(name) else { return [] }
    let task = Task.detached(priority: .userInitiated) { () -> [UIImage] in
      guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return [] }
      let options = [kCGImageSourceShouldCacheImmediately: true] as CFDictionary
      return (0..<CGImageSourceGetCount(source)).compactMap { index in
        CGImageSourceCreateImageAtIndex(source, index, options).map { UIImage(cgImage: $0) }
      }
    }
    loading[name] = task
    return await task.value
  }

  private static func url(_ name: String) -> URL? {
    Bundle.main.url(forResource: name, withExtension: "webp")
  }
}
