import XCTest
@testable import Owlto

final class NoteLinkTests: XCTestCase {
  func testReadsANoteLink() {
    XCTAssertEqual(NoteLink.noteId(from: URL(string: "owlto://note/c_0123456789ab")!), "c_0123456789ab")
    XCTAssertEqual(NoteLink.noteId(from: URL(string: "OWLTO://note/C_0123456789AB")!), "c_0123456789ab")
  }

  func testOtherURLsAreNotNoteLinks() {
    XCTAssertNil(NoteLink.noteId(from: URL(string: "owlto://pair?v=1")!))
    XCTAssertNil(NoteLink.noteId(from: URL(string: "owlto://note/../secret")!))
    XCTAssertNil(NoteLink.noteId(from: URL(string: "https://note/c_0123456789ab")!))
    XCTAssertNil(NoteLink.noteId(from: URL(string: "owlto://note/c_0123")!))
  }
}
