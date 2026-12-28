import SwiftUI

/// Who is speaking: the Router itself, the agent running a worker, the user, or Dreaming.
enum OwlSpeaker: Equatable {
  case router, claudeCode, codex, cursor, user, dreaming

  init(_ provider: AgentProvider?) {
    switch provider {
    case .claudeCode: self = .claudeCode
    case .codex: self = .codex
    case .cursor: self = .cursor
    default: self = .router
    }
  }
}

/// The owls: the painted ones in `HandDrawnOwl`, the same in every skin.
/// A working owl types on a laptop. Motion stops when Reduce Motion is on.
struct OwlAvatar: View {
  var speaker: OwlSpeaker
  var working = false
  var size: CGFloat = 28
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    HandDrawnOwl(speaker: speaker, working: working, size: size, still: reduceMotion)
  }
}
