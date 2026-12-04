import WebKit
import XCTest
@testable import Owlto

/// Note pages (`::html`): the same path, id, and height rules as the Mac
/// (`tests/admin/note-assets.test.mjs`), files served from the note's own folder only, and a
/// network rule list WebKit accepts.
final class NoteAssetsTests: XCTestCase {
  private let id = "c_0123456789ab"

  func testAssetPathsAndUrlsMatchTheMac() {
    XCTAssertEqual(NoteAssets.segments("lib/app.js"), ["lib", "app.js"])
    for path in ["", "/etc/hosts", "../x.html", "a/../b.html", "a//b", ".hidden", "https://x", "a\\b", "a.html?x", "a.html#x", "a/b/c/d/e/f/g.html"] {
      XCTAssertNil(NoteAssets.segments(path), path)
    }
    XCTAssertEqual(NoteAssets.url(noteId: id, path: "my chart.html")?.absoluteString, "owlto-note-asset://c_0123456789ab/my%20chart.html")
    XCTAssertNil(NoteAssets.url(noteId: "C_0123456789AB", path: "a.html"), "only store-made ids")
    XCTAssertNil(NoteAssets.url(noteId: id, path: "../a.html"))
  }

  func testFrameHeightReadsLikeParseInt() {
    XCTAssertEqual(NoteAssets.frameHeight(nil), 320)
    XCTAssertEqual(NoteAssets.frameHeight("400"), 400)
    XCTAssertEqual(NoteAssets.frameHeight("400px"), 400)
    XCTAssertEqual(NoteAssets.frameHeight("5"), 80)
    XCTAssertEqual(NoteAssets.frameHeight("99999"), 2000)
    XCTAssertEqual(NoteAssets.frameHeight("tall"), 320)
  }

  func testRequestsNameOnlyThisNotesFilesOfKnownTypes() throws {
    let url = try XCTUnwrap(NoteAssets.url(noteId: id, path: "lib/my chart.html"))
    XCTAssertEqual(NoteAssets.request(url, noteId: id)?.segments, ["lib", "my chart.html"])
    XCTAssertEqual(NoteAssets.request(url, noteId: id)?.type, "text/html; charset=utf-8")
    XCTAssertNil(NoteAssets.request(url, noteId: "c_ffffffffffff"), "another note's files")
    XCTAssertNil(NoteAssets.request(URL(string: "owlto-note-asset://\(id)/a.exe")!, noteId: id))
    XCTAssertNil(NoteAssets.request(URL(string: "owlto-note-asset://\(id)/a/%2E%2E/b.html")!, noteId: id))
    XCTAssertNil(NoteAssets.request(URL(string: "owlto-note-asset://\(id)/a%2Fb.html")!, noteId: id))
    XCTAssertNil(NoteAssets.request(URL(string: "https://\(id)/a.html")!, noteId: id))
  }

  func testReadsOnlyFilesInsideTheNotesFolder() async throws {
    let notes = FileManager.default.temporaryDirectory.appendingPathComponent("note-assets-\(UUID().uuidString)", isDirectory: true)
    defer { try? FileManager.default.removeItem(at: notes) }
    let folder = notes.appendingPathComponent("assets/\(id)/lib", isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try Data("h1{}".utf8).write(to: folder.appendingPathComponent("app.css"))
    try Data("secret".utf8).write(to: notes.appendingPathComponent("outside.txt"))
    try FileManager.default.createSymbolicLink(at: folder.appendingPathComponent("link.txt"), withDestinationURL: notes.appendingPathComponent("outside.txt"))
    let other = notes.appendingPathComponent("assets/c_ffffffffffff", isDirectory: true)
    try FileManager.default.createSymbolicLink(at: other, withDestinationURL: folder.deletingLastPathComponent())

    let css = try await NoteAssets.read(notesFolder: notes, noteId: id, segments: ["lib", "app.css"], timeout: 1)
    XCTAssertEqual(String(decoding: css, as: UTF8.self), "h1{}")
    for (note, segments) in [(id, ["lib", "link.txt"]), (id, ["lib", "missing.css"]), ("c_ffffffffffff", ["lib", "app.css"])] {
      do {
        _ = try await NoteAssets.read(notesFolder: notes, noteId: note, segments: segments, timeout: 1)
        XCTFail("\(note)/\(segments.joined(separator: "/")) should not be served")
      } catch {}
    }
  }

  func testCspMatchesTheMacPolicyForWebKit() {
    XCTAssertTrue(NoteAssets.csp.contains("connect-src https: wss:"))
    XCTAssertTrue(NoteAssets.csp.contains("default-src 'none'"))
    XCTAssertFalse(NoteAssets.csp.contains("http:"))
    XCTAssertEqual(NoteAssets.headers(contentType: "text/css").count, 6)
  }

  @MainActor
  func testNetworkRulesCompile() async throws {
    let store = try XCTUnwrap(WKContentRuleListStore.default())
    let list = try await store.compileContentRuleList(forIdentifier: "owlto-note-network-test", encodedContentRuleList: NoteNetworkRules.json)
    XCTAssertNotNil(list)
    try? await store.removeContentRuleList(forIdentifier: "owlto-note-network-test")
  }
}
