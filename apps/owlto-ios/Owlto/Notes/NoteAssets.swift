import Foundation

/// A note's own files besides its Markdown: `Notes/assets/<noteId>/` in the iCloud folder,
/// such as the page a `::html{src=…}` line shows. Mirrors `shared/note-directives.ts` and
/// `main/cards/note-assets.ts` on the Mac; see `docs/NOTE_DIRECTIVES.md`.
enum NoteAssets {
  /// The URL scheme pages load from: `owlto-note-asset://<noteId>/<path>`, one origin per note.
  static let scheme = "owlto-note-asset"
  /// The folder next to the note files that holds one folder per note id.
  static let folderName = "assets"
  /// Largest file served, as on the Mac (`NOTE_ASSET_SERVE_BYTES`).
  static let servedBytes = 32 * 1024 * 1024

  static let frameDefaultHeight = 320
  static let frameMinHeight = 80
  static let frameMaxHeight = 2000

  private static let pathDepth = 6
  private static let segmentLength = 128
  /// Ids as the Mac's notes store makes them; only these name an assets folder.
  private static let idPattern = try! NSRegularExpression(pattern: #"\Ac_[0-9a-f]{12}\z"#)
  private static let schemePrefix = try! NSRegularExpression(pattern: #"\A[a-z][a-z0-9+.-]*:"#, options: .caseInsensitive)

  static func isNoteId(_ id: String) -> Bool {
    idPattern.firstMatch(in: id, range: NSRange(id.startIndex..., in: id)) != nil
  }

  /// The segments of an asset path a note names, or nil when it could leave the note's folder
  /// or is not a plain relative path (`noteAssetSegments`).
  static func segments(_ path: String) -> [String]? {
    guard !path.isEmpty, !path.hasPrefix("/") else { return nil }
    if path.contains(where: { $0 == "\\" || $0 == "\0" || $0 == "?" || $0 == "#" }) { return nil }
    if schemePrefix.firstMatch(in: path, range: NSRange(path.startIndex..., in: path)) != nil { return nil }
    let parts = path.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
    guard parts.count <= pathDepth else { return nil }
    for part in parts {
      // JavaScript counts UTF-16 units.
      if part.isEmpty || part == "." || part == ".." || part.utf16.count > segmentLength || part.hasPrefix(".") { return nil }
    }
    return parts
  }

  /// The URL a page loads from, or nil for an id or path that names none (`noteAssetUrl`).
  static func url(noteId: String, path: String) -> URL? {
    guard isNoteId(noteId), let parts = segments(path) else { return nil }
    var allowed = CharacterSet.urlPathAllowed
    allowed.remove(charactersIn: "/;")
    let encoded = parts.map { $0.addingPercentEncoding(withAllowedCharacters: allowed) ?? $0 }
    return URL(string: "\(scheme)://\(noteId)/\(encoded.joined(separator: "/"))")
  }

  /// A frame height from a directive's `height` attribute, kept in range; the default
  /// otherwise. Reads leading digits as `Number.parseInt` does, so `400px` is 400.
  static func frameHeight(_ value: String?) -> Int {
    guard let value else { return frameDefaultHeight }
    var text = Substring(value.drop { $0.isWhitespace })
    var sign = 1
    if let first = text.first, first == "-" || first == "+" {
      sign = first == "-" ? -1 : 1
      text = text.dropFirst()
    }
    let digits = text.prefix { $0.isASCII && $0.isNumber }
    guard !digits.isEmpty else { return frameDefaultHeight }
    let number = Int(digits.prefix(12)).map { $0 * sign } ?? frameDefaultHeight
    return min(frameMaxHeight, max(frameMinHeight, number))
  }

  /// What pages may load, by extension (`SANDBOXED_CONTENT_TYPES`); anything else is refused.
  static let contentTypes: [String: String] = [
    "avif": "image/avif",
    "css": "text/css; charset=utf-8",
    "gif": "image/gif",
    "htm": "text/html; charset=utf-8",
    "html": "text/html; charset=utf-8",
    "ico": "image/x-icon",
    "jpeg": "image/jpeg",
    "jpg": "image/jpeg",
    "js": "text/javascript; charset=utf-8",
    "json": "application/json; charset=utf-8",
    "mjs": "text/javascript; charset=utf-8",
    "mp3": "audio/mpeg",
    "mp4": "video/mp4",
    "otf": "font/otf",
    "png": "image/png",
    "svg": "image/svg+xml",
    "ttf": "font/ttf",
    "txt": "text/plain; charset=utf-8",
    "wav": "audio/wav",
    "webm": "video/webm",
    "webp": "image/webp",
    "woff": "font/woff",
    "woff2": "font/woff2",
  ]

  static func contentType(_ fileName: String) -> String? {
    let ext = (fileName as NSString).pathExtension.lowercased()
    return ext.isEmpty ? nil : contentTypes[ext]
  }

  /// The policy every page carries: the Mac's `noteAssetCsp()` (`sandboxedCsp({ network: true })`)
  /// with two changes for WebKit. The note's own files are named by scheme as well as `'self'`,
  /// since WebKit may not match `'self'` on a custom scheme (each web view's handler serves one
  /// note only, so the scheme names nothing else). And there is no `sandbox` directive: the page
  /// is the whole web view, in its own data store, with nothing of the app's to reach, and an
  /// opaque origin would cost it its own files.
  static let csp = [
    "default-src 'none'",
    "script-src 'self' \(scheme): 'unsafe-inline' https:",
    "style-src 'self' \(scheme): 'unsafe-inline' https:",
    "img-src 'self' \(scheme): data: blob: https:",
    "font-src 'self' \(scheme): data: https:",
    "media-src 'self' \(scheme): data: blob: https:",
    "connect-src https: wss:",
    "frame-src 'none'",
    "worker-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].joined(separator: "; ")

  static func headers(contentType: String) -> [String: String] {
    [
      "Content-Type": contentType,
      "Content-Security-Policy": csp,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Access-Control-Allow-Origin": "*",
    ]
  }

  /// A request read down to its note id and path segments, or nil to answer 404: only
  /// `owlto-note-asset://<noteId>/<path>` for the note this web view shows, by known type.
  static func request(_ url: URL, noteId: String) -> (segments: [String], type: String)? {
    guard url.scheme?.lowercased() == scheme, url.host?.lowercased() == noteId,
          let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
    let parts = components.percentEncodedPath.split(separator: "/").map { $0.removingPercentEncoding }
    guard !parts.isEmpty, parts.allSatisfy({ $0 != nil }) else { return nil }
    let segments = parts.compactMap { $0 }
    if segments.contains(where: { $0 == "." || $0 == ".." || $0.contains("/") || $0.contains("\\") || $0.contains("\0") }) { return nil }
    guard let type = contentType(segments[segments.count - 1]) else { return nil }
    return (segments, type)
  }

  enum ReadError: Error {
    case notFound
    case tooLarge
  }

  /// Reads one file of a note's folder, downloading it from iCloud first when only its
  /// placeholder is here. Trust is anchored on the notes folder: `assets` and the note's
  /// folder count only while they are real directories, and the file must resolve inside the
  /// note's folder, so a symlink anywhere leads nowhere.
  static func read(notesFolder: URL, noteId: String, segments: [String], timeout: TimeInterval = 60) async throws -> Data {
    guard isNoteId(noteId) else { throw ReadError.notFound }
    let notes = notesFolder.resolvingSymlinksInPath()
    let root = notes.appendingPathComponent(folderName, isDirectory: true)
    let folder = root.appendingPathComponent(noteId, isDirectory: true)
    guard realDirectory(root), realDirectory(folder) else { throw ReadError.notFound }
    var file = folder
    for segment in segments { file.appendPathComponent(segment) }
    let base = folder.path + "/"

    try await download(file, timeout: timeout)
    let resolved = file.resolvingSymlinksInPath()
    guard resolved.path.hasPrefix(base), !isSymlink(resolved) else { throw ReadError.notFound }
    let values = try? resolved.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
    guard values?.isRegularFile == true else { throw ReadError.notFound }
    if let size = values?.fileSize, size > servedBytes { throw ReadError.tooLarge }

    var coordinationError: NSError?
    var result: Result<Data, Error> = .failure(ReadError.notFound)
    NSFileCoordinator().coordinate(readingItemAt: resolved, options: [], error: &coordinationError) { url in
      result = Result { try Data(contentsOf: url, options: .mappedIfSafe) }
    }
    if coordinationError != nil { throw ReadError.notFound }
    let data = try result.get()
    guard data.count <= servedBytes else { throw ReadError.tooLarge }
    return data
  }

  /// Asks iCloud for a file that is only a placeholder here and waits until it is current.
  /// A file that is neither here nor in iCloud fails at once.
  private static func download(_ file: URL, timeout: TimeInterval) async throws {
    let manager = FileManager.default
    let placeholder = file.deletingLastPathComponent().appendingPathComponent(".\(file.lastPathComponent).icloud")
    func current() -> Bool {
      guard manager.fileExists(atPath: file.path) else { return false }
      guard let values = try? file.resourceValues(forKeys: [.isUbiquitousItemKey, .ubiquitousItemDownloadingStatusKey]),
            values.isUbiquitousItem == true, let status = values.ubiquitousItemDownloadingStatus else { return true }
      return status == .current
    }
    if current() { return }
    guard manager.fileExists(atPath: file.path) || manager.fileExists(atPath: placeholder.path) else { throw ReadError.notFound }
    do {
      try manager.startDownloadingUbiquitousItem(at: file)
    } catch {
      throw ReadError.notFound
    }
    let deadline = Date().addingTimeInterval(timeout)
    while Date() < deadline {
      try await Task.sleep(nanoseconds: 300_000_000)
      if current() { return }
    }
    throw ReadError.notFound
  }

  private static func realDirectory(_ url: URL) -> Bool {
    guard let values = try? url.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey]) else { return false }
    return values.isDirectory == true && values.isSymbolicLink != true
  }

  private static func isSymlink(_ url: URL) -> Bool {
    (try? url.resourceValues(forKeys: [.isSymbolicLinkKey]))?.isSymbolicLink == true
  }
}
