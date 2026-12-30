import XCTest
@testable import Owlto

final class PairingFlowTests: XCTestCase {
  private let relayInvite = "owlto://pair?v=1&relay=wss%3A%2F%2Frelay.owlto.dev&mailbox=wyA0zlOZrGZVCeCbzRep_X48-ESzHCBR&ticket=PLXtPF7myP7F0MTR13FCsx6QdYopkDaz&code=4VX1Z1NK&key=NUeDpiA6e-q1Poz8e8hhSqXSkUaEEZQLaVTfdDZUMyY"
  private let lanInvite = "owlto://pair?v=1&host=192.168.1.20%3A47330&code=4VX1Z1NK&key=NUeDpiA6e-q1Poz8e8hhSqXSkUaEEZQLaVTfdDZUMyY"

  func testScannedQRClassifiesPairingInvitesInstallLinksAndOtherCodes() throws {
    let parsedRelay = try XCTUnwrap(RemoteInvite(relayInvite))
    let parsedLan = try XCTUnwrap(RemoteInvite(lanInvite))
    XCTAssertEqual(ScannedQR(relayInvite), .invite(parsedRelay))
    XCTAssertEqual(ScannedQR(lanInvite), .invite(parsedLan))
    XCTAssertEqual(ScannedQR("https://owlto.dev/ios/"), .installLink)
    XCTAssertEqual(ScannedQR("  HTTPS://OWLTO.DEV/IOS  "), .installLink)
    XCTAssertEqual(ScannedQR("https://example.com"), .unrelated)
    XCTAssertEqual(ScannedQR("WIFI:S:Home;T:WPA;P:secret;;"), .unrelated)
  }

  func testPairFailureNoticeMapsExpiredCodesAndNetworkFailures() {
    XCTAssertEqual(PairFailureNotice(RemoteError.pairingFailed, scanned: true).kind, .expiredOrInvalidCode(scanned: true))
    XCTAssertEqual(PairFailureNotice(RemoteError.pairingFailed, scanned: false).kind, .expiredOrInvalidCode(scanned: false))
    // An expired or spent relay QR invite returns `relay_denied` during pairing.
    XCTAssertEqual(
      PairFailureNotice(RemoteError.from(RelayFailure(reason: "denied"), pairing: true), scanned: true).kind,
      .expiredOrInvalidCode(scanned: true)
    )
    XCTAssertEqual(PairFailureNotice(RemoteError.offline).kind, .macOffline)
    XCTAssertEqual(PairFailureNotice(RemoteError.timeout).kind, .timeout)

    let relayFailure = PairFailureNotice(RemoteError.unreachable(detail: "relay_unreachable"))
    XCTAssertEqual(relayFailure.kind, .relayNetwork)
    XCTAssertFalse(relayFailure.offersSettings)

    let lanFailure = PairFailureNotice(RemoteError.unreachable(detail: nil))
    XCTAssertEqual(lanFailure.kind, .localNetwork)
    XCTAssertTrue(lanFailure.offersSettings)

    XCTAssertEqual(PairFailureNotice(RemoteError.version).kind, .versionMismatch)
  }

  func testManualPairInputKeepsSingleFieldUntilAnAddressIsEntered() throws {
    XCTAssertFalse(ManualPairInput.needsShortCode(""))
    XCTAssertNil(ManualPairInput.target(primary: "", shortCode: ""))

    // Partial or complete 12-character relay codes never ask for a second code field.
    XCTAssertFalse(ManualPairInput.needsShortCode("7K09"))
    XCTAssertFalse(ManualPairInput.needsShortCode("7K09-QF92"))
    XCTAssertFalse(ManualPairInput.needsShortCode("7K09-QF92-W49Q"))
    XCTAssertEqual(
      ManualPairInput.target(primary: "7k09-qf92-w49q", shortCode: ""),
      .relayCode(try XCTUnwrap(RelayCode("7K09-QF92-W49Q")))
    )

    // Pasted invites pair on their own.
    XCTAssertFalse(ManualPairInput.needsShortCode("owlto://pair?v=1"))
    XCTAssertFalse(ManualPairInput.needsShortCode(relayInvite))
    XCTAssertEqual(
      ManualPairInput.target(primary: relayInvite, shortCode: ""),
      .invite(try XCTUnwrap(RemoteInvite(relayInvite)))
    )

    // Network addresses reveal the 8-character short code field and require a valid code.
    for address in ["192.168.1.20", "127.0.0.1:47330", "macbook.local", "[fd7a:115c::1]:47320", "mac-mini"] {
      XCTAssertTrue(ManualPairInput.needsShortCode(address), address)
      XCTAssertNil(ManualPairInput.target(primary: address, shortCode: ""), address)
      XCTAssertEqual(
        ManualPairInput.target(primary: address, shortCode: "abcd-efgh"),
        .address(address, code: "abcd-efgh"),
        address
      )
    }
  }
}
