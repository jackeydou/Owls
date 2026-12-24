import Foundation

/// Links between notes, as the Mac writes them: `[Title](owlto://note/c_0123456789ab)`
/// (`apps/owlto-client`'s `@owlto/sdk/shared/note-links.ts`). The URL names the note by its
/// id, so a link still reaches a note after it is renamed.
enum NoteLink {
  static let scheme = "owlto"
  static let host = "note"
  private static let idPattern = try! NSRegularExpression(pattern: "\\Ac_[0-9a-f]{12}\\z")

  /// The note id a URL names, or nil when it is not a note link.
  static func noteId(from url: URL) -> String? {
    guard url.scheme?.lowercased() == scheme, url.host?.lowercased() == host else { return nil }
    let id = url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/")).lowercased()
    let range = NSRange(id.startIndex..., in: id)
    return idPattern.firstMatch(in: id, range: range) == nil ? nil : id
  }
}
