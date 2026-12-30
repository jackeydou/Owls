import XCTest

/// Verifies the QR-first pairing screen in the Simulator: no text inputs on first open,
/// camera-unavailable recovery in Simulator, progressive disclosure in the tucked manual
/// fallback sheet, and Simplified Chinese / Light / Dark / Hand-drawn localization.
final class PairingFlowUITests: XCTestCase {
  override func setUpWithError() throws {
    continueAfterFailure = false
  }

  func testFirstOpenShowsSingleScanActionWithoutInputFields() {
    let app = XCUIApplication()
    app.launchArguments += ["-OwltoEphemeralDevices", "-colorMode", "light", "-skin", "standard", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
    app.launch()

    XCTAssertTrue(app.staticTexts["Connect your Mac"].waitForExistence(timeout: 10))
    XCTAssertTrue(app.staticTexts["On your Mac"].exists)
    XCTAssertTrue(app.buttons["Scan QR code"].exists)
    XCTAssertTrue(app.buttons["Can’t scan the QR code?"].exists)
    XCTAssertEqual(app.textFields.count, 0, "main pairing screen must have no confusing text fields")
    attach(app, name: "after-en-light-home")

    // In the Simulator there is no physical camera: tapping Scan QR code offers clean recovery.
    app.buttons["Scan QR code"].tap()
    XCTAssertTrue(app.staticTexts["Camera unavailable"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["Enter pairing code"].exists)
    attach(app, name: "after-en-camera-unavailable")

    // Recovery dismisses the scanner and opens the tucked manual code sheet in Light mode.
    app.buttons["Enter pairing code"].tap()
    XCTAssertTrue(app.navigationBars["Enter pairing code"].waitForExistence(timeout: 5))
    XCTAssertEqual(app.textFields.count, 1, "only one code field shows until a LAN address is typed")
    attach(app, name: "after-en-manual-single-field")

    // Entering a LAN address progressively reveals the 8-character short code field.
    let field = app.textFields.firstMatch
    field.tap()
    field.typeText("127.0.0.1:47330")
    XCTAssertEqual(app.textFields.count, 2, "typing a LAN address reveals the 8-character code field")
    attach(app, name: "after-en-manual-lan-disclosure")
  }

  func testChineseLightAndDarkDoodlePairingScreen() {
    let lightApp = XCUIApplication()
    lightApp.launchArguments += ["-OwltoEphemeralDevices", "-colorMode", "light", "-skin", "standard", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_Hans"]
    lightApp.launch()

    XCTAssertTrue(lightApp.staticTexts["连接你的 Mac"].waitForExistence(timeout: 10))
    XCTAssertTrue(lightApp.staticTexts["在 Mac 上"].exists)
    XCTAssertTrue(lightApp.buttons["扫描二维码"].exists)
    XCTAssertTrue(lightApp.buttons["无法扫描二维码？"].exists)
    XCTAssertEqual(lightApp.textFields.count, 0)
    attach(lightApp, name: "after-zh-light-home")
    lightApp.terminate()

    let doodleLightApp = XCUIApplication()
    doodleLightApp.launchArguments += ["-OwltoEphemeralDevices", "-colorMode", "light", "-skin", "doodle", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_Hans"]
    doodleLightApp.launch()
    XCTAssertTrue(doodleLightApp.staticTexts["连接你的 Mac"].waitForExistence(timeout: 10))
    attach(doodleLightApp, name: "after-zh-light-doodle-home")
    doodleLightApp.terminate()

    let darkStandardApp = XCUIApplication()
    darkStandardApp.launchArguments += ["-OwltoEphemeralDevices", "-colorMode", "dark", "-skin", "standard", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_Hans"]
    darkStandardApp.launch()
    XCTAssertTrue(darkStandardApp.staticTexts["连接你的 Mac"].waitForExistence(timeout: 10))
    attach(darkStandardApp, name: "after-zh-dark-standard-home")
    darkStandardApp.terminate()

    let app = XCUIApplication()
    app.launchArguments += ["-OwltoEphemeralDevices", "-colorMode", "dark", "-skin", "doodle", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_Hans"]
    app.launch()

    XCTAssertTrue(app.staticTexts["连接你的 Mac"].waitForExistence(timeout: 10))
    XCTAssertTrue(app.staticTexts["在 Mac 上"].exists)
    XCTAssertTrue(app.buttons["扫描二维码"].exists)
    XCTAssertTrue(app.buttons["无法扫描二维码？"].exists)
    XCTAssertEqual(app.textFields.count, 0)
    attach(app, name: "after-zh-dark-doodle-home")

    app.buttons["扫描二维码"].tap()
    XCTAssertTrue(app.staticTexts["无法使用相机"].waitForExistence(timeout: 5))
    attach(app, name: "after-zh-camera-unavailable")

    app.buttons["输入配对码"].tap()
    XCTAssertTrue(app.navigationBars["输入配对码"].waitForExistence(timeout: 5))
    XCTAssertEqual(app.textFields.count, 1)
    attach(app, name: "after-zh-dark-manual-sheet")
  }

  private func attach(_ app: XCUIApplication, name: String) {
    let attachment = XCTAttachment(screenshot: app.screenshot())
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
  }
}
