import XCTest

/// Drives the app against `scripts/dev-host.mjs`, the desktop's real Remote Router host with a
/// scripted Router. It runs only when told where the host is:
///
///   TEST_RUNNER_OWLTO_DEV_HOST=127.0.0.1:47330 [TEST_RUNNER_OWLTO_DEV_CODE=ABCD-EFGH] xcodebuild test …
///
/// The code is needed only when this simulator has not paired with that host yet. The dev host
/// must be freshly started, so its sample threads and requests are in their first state.
final class DevHostFlowTests: XCTestCase {
  private var app: XCUIApplication!

  override func setUpWithError() throws {
    let environment = ProcessInfo.processInfo.environment
    guard let host = environment["OWLTO_DEV_HOST"] else {
      throw XCTSkip("Set TEST_RUNNER_OWLTO_DEV_HOST to run against scripts/dev-host.mjs.")
    }
    continueAfterFailure = false
    app = XCUIApplication()
    if let code = environment["OWLTO_DEV_CODE"] {
      app.launchArguments += ["-OwltoDevPairAddress", host, "-OwltoDevPairCode", code]
    }
  }

  func testAnswerEverythingThenMessageTheRouter() throws {
    app.launchArguments += ["-OwltoDevTab", "inbox"]
    app.launch()
    confirmSafetyCode()

    // A command approval: bring up its answers, allow it, and it leaves the inbox.
    open("为 remote-router 补集成测试")
    app.buttons["Allow"].firstMatch.tap()
    XCTAssertTrue(anything(containing: "为 remote-router 补集成测试").waitForNonExistence(timeout: 10), "approving resolves the request")

    // A question: pick an option and answer.
    open("发布说明补 Highlights", question: true)
    button(containing: "写，放第一条").tap()
    app.buttons["Answer"].tap()
    XCTAssertTrue(anything(containing: "发布说明补 Highlights").waitForNonExistence(timeout: 10))

    // A batch whose delivery is unknown: resend it.
    open("Release 2026.11.1800")
    app.buttons["Resend"].firstMatch.tap()
    XCTAssertTrue(app.staticTexts["Nothing needs you"].waitForExistence(timeout: 10), "the inbox is empty")

    // Message the Router; the scripted Router answers and dispatches a worker.
    app.buttons["Threads"].tap()
    button(containing: "移动端配对后的消息转发").tap()
    let composer = app.textFields["Message the Router…"].exists ? app.textFields["Message the Router…"] : app.textViews.firstMatch
    composer.tap()
    composer.typeText("加一个暗色模式")
    app.buttons["Send to the Router"].tap()
    let reply = app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "收到：「加一个暗色模式」")).firstMatch
    XCTAssertTrue(reply.waitForExistence(timeout: 15), "the Router's reply streams in")
    attachScreenshot("thread-after-send")

    // Open the worker the Router sent out earlier and steer its queued message in.
    button(containing: "为 remote-router 补集成测试").tap()
    XCTAssertTrue(app.buttons["Steer"].waitForExistence(timeout: 5))
    app.buttons["Steer"].tap()
    XCTAssertTrue(app.buttons["Steer"].waitForNonExistence(timeout: 10), "the queue empties")
    attachScreenshot("worker-after-steer")
  }

  /// The thread view's desktop parity: files and forwards on messages, the Router's failure,
  /// steps that open, long-press Copy and Quote, a quote sent ahead of the text, and renaming.
  func testThreadMessagesMatchTheDesktop() throws {
    app.launch()
    confirmSafetyCode()
    app.buttons["Threads"].tap()

    button(containing: "侧边栏 hover 颜色统一").tap()
    XCTAssertTrue(app.staticTexts["sidebar-hover.png"].waitForExistence(timeout: 10), "a message shows the files it carried")
    XCTAssertTrue(text(containing: "From 移动端配对后的消息转发").exists, "a forward names its source thread")
    XCTAssertTrue(text(containing: "The Router agent stopped responding.").exists, "the Router's failure shows under the thread")
    XCTAssertFalse(app.buttons["Jump to latest"].exists, "at the thread's end there is nothing to jump to")
    attachScreenshot("thread-files-forward-failure")

    // Long press a finished reply: Copy and Quote, as the desktop's action row and selection.
    text(containing: "改好了，PR 检查已通过").firstMatch.press(forDuration: 1.0)
    XCTAssertTrue(app.buttons["Copy"].waitForExistence(timeout: 5))
    app.buttons["Quote"].tap()
    XCTAssertTrue(app.buttons["Remove quote"].waitForExistence(timeout: 5), "the quote waits above the composer")
    attachScreenshot("thread-quote-in-composer")
    app.buttons["Send to the Router"].tap()
    XCTAssertTrue(app.buttons["Remove quote"].waitForNonExistence(timeout: 10), "sending takes the quote along")

    // Rename from the title menu, as the desktop renames by double-clicking the title.
    app.navigationBars.buttons.matching(NSPredicate(format: "label CONTAINS %@", "侧边栏 hover")).firstMatch.tap()
    let rename = app.buttons["Rename"]
    if rename.waitForExistence(timeout: 5) {
      rename.tap()
      let field = app.navigationBars.textFields.firstMatch
      XCTAssertTrue(field.waitForExistence(timeout: 5))
      field.clearAndType("Hover 颜色\n")
      XCTAssertTrue(app.navigationBars.descendants(matching: .any)["Hover 颜色"].waitForExistence(timeout: 10), "the Mac takes the new title")
    } else {
      XCTFail("the title menu offers Rename")
    }

    // The Router's steps fold into a count that opens to one line each.
    app.navigationBars.buttons.element(boundBy: 0).tap()
    button(containing: "移动端配对后的消息转发").tap()
    let steps = button(containing: "2 steps")
    XCTAssertTrue(steps.waitForExistence(timeout: 10), "tool calls are hidden; the other steps are counted")
    steps.tap()
    XCTAssertTrue(text(containing: "rg remoteMethodSchemas").waitForExistence(timeout: 5), "the steps open")
    attachScreenshot("thread-steps-open")

    // Scrolling back through the thread lets go of its end and offers the jump back.
    app.scrollViews.firstMatch.swipeDown()
    app.scrollViews.firstMatch.swipeDown()
    let jump = app.buttons["Jump to latest"]
    XCTAssertTrue(jump.waitForExistence(timeout: 5), "scrolling up offers a jump back")
    jump.tap()
    XCTAssertTrue(jump.waitForNonExistence(timeout: 5), "the jump returns to the end")
  }

  /// A fresh pairing shows the safety code over everything until it is confirmed.
  private func confirmSafetyCode() {
    let match = app.buttons["They match"]
    if match.waitForExistence(timeout: 5) { match.tap() }
  }

  /// Brings up an inbox item's answers. The item at the head of the inbox is a card that
  /// already shows them (a question's card has a button that opens its options); any other is
  /// a row that opens a sheet.
  private func open(_ label: String, question: Bool = false) {
    XCTAssertTrue(anything(containing: label).waitForExistence(timeout: 15), "\(label) shows up")
    let row = button(containing: label)
    if row.exists {
      row.tap()
    } else if question {
      app.buttons["Choose an answer"].tap()
    }
  }

  private func anything(containing text: String) -> XCUIElement {
    app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
  }

  private func text(containing text: String) -> XCUIElement {
    app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
  }

  private func button(containing text: String) -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
  }

  private func attachScreenshot(_ name: String) {
    let attachment = XCTAttachment(screenshot: app.screenshot())
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
  }
}

private extension XCUIElement {
  func clearAndType(_ text: String) {
    tap()
    if let value = value as? String, !value.isEmpty {
      typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: value.count))
    }
    typeText(text)
  }
}
