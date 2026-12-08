import XCTest
@testable import Owlto

/// Asks between devices as the phone puts both sides together, and device colors that match
/// the Mac's `defaultDeviceIcon` (`apps/owlto-client/src/shared/device-icons.ts`).
final class PeerAskTests: XCTestCase {
  private func ask(
    _ id: String,
    _ direction: String,
    device: String,
    router: String,
    status: String,
    created: String = "2026-12-07T10:00:00.000Z",
    updated: String
  ) throws -> PeerAskSummary {
    let json = """
      {"id":"\(id)","direction":"\(direction)","deviceId":"\(device)","routerId":"\(router)",
       "status":"\(status)","title":"Ship it","projectId":null,"workers":[],
       "createdAt":"\(created)","updatedAt":"\(updated)"}
      """
    return try JSONDecoder().decode(PeerAskSummary.self, from: Data(json.utf8))
  }

  func testBothSidesOfAnAskBecomeOneLinkWithTheLatestStatus() throws {
    let links = PeerAskLink.merge([
      "dv_aaaaaaaa": [try ask("a1", "out", device: "dv_bbbbbbbb", router: "r-out", status: "approval", updated: "2026-12-07T10:00:01.000Z")],
      "dv_bbbbbbbb": [try ask("a1", "in", device: "dv_aaaaaaaa", router: "r-in", status: "running", updated: "2026-12-07T10:00:05.000Z")]
    ])
    XCTAssertEqual(links.count, 1)
    let link = try XCTUnwrap(links.first)
    XCTAssertEqual(link.fromDeviceId, "dv_aaaaaaaa")
    XCTAssertEqual(link.toDeviceId, "dv_bbbbbbbb")
    XCTAssertEqual(link.fromRouterId, "r-out")
    XCTAssertEqual(link.toRouterId, "r-in")
    XCTAssertEqual(link.status, .running)
  }

  func testAnAskSeenFromOneSideNamesTheOtherDeviceAndSortsNewestFirst() throws {
    let links = PeerAskLink.merge([
      "dv_aaaaaaaa": [
        try ask("old", "in", device: "dv_cccccccc", router: "r1", status: "done", created: "2026-12-07T09:00:00.000Z", updated: "2026-12-07T09:01:00.000Z"),
        try ask("new", "out", device: "dv_cccccccc", router: "r2", status: "future-status", created: "2026-12-07T11:00:00.000Z", updated: "2026-12-07T11:00:00.000Z")
      ]
    ])
    XCTAssertEqual(links.map(\.id), ["new", "old"])
    XCTAssertEqual(links[0].toDeviceId, "dv_cccccccc")
    XCTAssertNil(links[0].toRouterId)
    XCTAssertEqual(links[0].status, .unknown)
    XCTAssertEqual(links[1].fromDeviceId, "dv_cccccccc")
    XCTAssertEqual(links[1].toRouterId, "r1")
  }

  func testTrackSteps() {
    XCTAssertEqual(PeerAskStatus.sent.stepsDone, 1)
    XCTAssertEqual(PeerAskStatus.approval.stepsDone, 2)
    XCTAssertEqual(PeerAskStatus.done.stepsDone, 5)
    XCTAssertEqual(PeerAskStatus.declined.stoppedStep, 2)
    XCTAssertNil(PeerAskStatus.running.stoppedStep)
  }

  /// Values from Node: the Mac's `defaultDeviceIcon(id, 'mac', false).color`.
  func testDefaultDeviceColorsMatchTheMac() {
    let expected: [String: DeviceIcon.Tone] = [
      "dv_f34d3696": .purple,
      "dv_095ae5ea": .blue,
      "dv_0badcafe": .rose,
      "dv_00000000": .brown,
      "dv_abcdef12": .indigo
    ]
    for (id, tone) in expected {
      XCTAssertEqual(DeviceIcon.of(deviceId: id).tone, tone, id)
      XCTAssertEqual(DeviceIcon.of(deviceId: id).glyph, .laptop, id)
    }
  }
}
