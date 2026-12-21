import XCTest
@testable import Owlto

/// TeX in messages and notes, read the way the Mac's `math-spans.ts` reads it.
final class MathSpansTests: XCTestCase {
  func testInlineMathBetweenProse() {
    XCTAssertEqual(MathSpans.pieces("Area is $\\pi r^2$ here."), [
      .text("Area is "),
      .math("\\pi r^2"),
      .text(" here."),
    ])
  }

  func testPricesStayText() {
    let text = "Input costs $0.12 and output $0.40 per call."
    XCTAssertEqual(MathSpans.pieces(text), [.text(text)])
    XCTAssertEqual(MathSpans.pieces("spent $5 and $10"), [.text("spent $5 and $10")])
  }

  func testCodeAndEscapesStayText() {
    XCTAssertEqual(MathSpans.pieces("run `echo $x$` now"), [.text("run `echo $x$` now")])
    XCTAssertEqual(MathSpans.pieces("costs \\$5, see $y$"), [.text("costs \\$5, see "), .math("y")])
  }

  func testInlineDoubleDollar() {
    XCTAssertEqual(MathSpans.pieces("so $$x^2$$ inline"), [.text("so "), .math("x^2"), .text(" inline")])
  }

  func testDisplayBlocks() {
    XCTAssertEqual(MarkdownParser.parse("Before\n\n$$\n\\int_0^1 x\\,dx\n$$\n\nAfter"), [
      .paragraph("Before"),
      .math("\\int_0^1 x\\,dx"),
      .paragraph("After"),
    ])
    XCTAssertEqual(MarkdownParser.parse("$$E = mc^2$$"), [.math("E = mc^2")])
    // A one-line `$$…$$` inside a paragraph stays inline, as on the Mac.
    XCTAssertEqual(MarkdownParser.parse("so\n$$x$$"), [.paragraph("so\n$$x$$")])
  }

  func testMathFenceInsideCodeStaysCode() {
    XCTAssertEqual(MarkdownParser.parse("```\n$$\nx\n$$\n```"), [.code(language: nil, text: "$$\nx\n$$")])
  }
}
