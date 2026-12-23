import XCTest
@testable import Owlto

/// Block structure of agent messages; inline syntax stays as source for Foundation's parser.
final class MarkdownParserTests: XCTestCase {
  func testHeadingsAndParagraphs() {
    let blocks = MarkdownParser.parse("# Title\nSome **bold** text\nnext line\n\n## Sub ##\nTitle 2\n===")
    XCTAssertEqual(blocks, [
      .heading(level: 1, text: "Title"),
      .paragraph("Some **bold** text\nnext line"),
      .heading(level: 2, text: "Sub"),
      .heading(level: 1, text: "Title 2"),
    ])
  }

  func testHashtagIsNotAHeading() {
    XCTAssertEqual(MarkdownParser.parse("#hashtag"), [.paragraph("#hashtag")])
  }

  func testNestedAndTaskLists() {
    let blocks = MarkdownParser.parse("- one\n- two\n  - nested\n- [x] done\n- [ ] todo\n\n1. first\n2. second")
    XCTAssertEqual(blocks, [
      .list(MarkdownList(start: nil, items: [
        .init(checked: nil, blocks: [.paragraph("one")]),
        .init(checked: nil, blocks: [
          .paragraph("two"),
          .list(MarkdownList(start: nil, items: [.init(checked: nil, blocks: [.paragraph("nested")])])),
        ]),
        .init(checked: true, blocks: [.paragraph("done")]),
        .init(checked: false, blocks: [.paragraph("todo")]),
      ])),
      .list(MarkdownList(start: 1, items: [
        .init(checked: nil, blocks: [.paragraph("first")]),
        .init(checked: nil, blocks: [.paragraph("second")]),
      ])),
    ])
  }

  func testOrderedListKeepsItsStartAndCodeInsideItems() {
    let blocks = MarkdownParser.parse("3. Run:\n   ```sh\n   pnpm i\n   ```\n4. Done")
    XCTAssertEqual(blocks, [
      .list(MarkdownList(start: 3, items: [
        .init(checked: nil, blocks: [.paragraph("Run:"), .code(language: "sh", text: "pnpm i")]),
        .init(checked: nil, blocks: [.paragraph("Done")]),
      ])),
    ])
  }

  func testNumberInProseDoesNotStartAList() {
    XCTAssertEqual(MarkdownParser.parse("I counted\n2024. was a year"), [.paragraph("I counted\n2024. was a year")])
  }

  func testFencedCodeKeepsBlankLinesAndRunsToTheEndWhileStreaming() {
    XCTAssertEqual(MarkdownParser.parse("```swift title\nlet a = 1\n\n  b\n```\nafter"), [
      .code(language: "swift", text: "let a = 1\n\n  b"),
      .paragraph("after"),
    ])
    XCTAssertEqual(MarkdownParser.parse("Look:\n```\nabc"), [.paragraph("Look:"), .code(language: nil, text: "abc")])
  }

  func testClosedMermaidFenceIsADiagramAndAnOpenOneStaysCode() {
    XCTAssertEqual(MarkdownParser.parse("```mermaid\nflowchart LR\n  A --> B\n```\nafter"), [
      .mermaid("flowchart LR\n  A --> B"),
      .paragraph("after"),
    ])
    XCTAssertEqual(MarkdownParser.parse("```Mermaid\ngraph TD\n```"), [.mermaid("graph TD")])
    XCTAssertEqual(MarkdownParser.parse("```mermaid\nflowchart LR\n  A -->"), [
      .code(language: "mermaid", text: "flowchart LR\n  A -->"),
    ])
    XCTAssertEqual(MarkdownParser.parse("```mermaid\n\n```"), [.code(language: "mermaid", text: "")])
  }

  func testQuoteWithLazyContinuation() {
    XCTAssertEqual(MarkdownParser.parse("> quoted **text**\n> - item\nlazy\n\nafter"), [
      .quote([
        .paragraph("quoted **text**"),
        .list(MarkdownList(start: nil, items: [.init(checked: nil, blocks: [.paragraph("item\nlazy")])])),
      ]),
      .paragraph("after"),
    ])
  }

  func testTable() {
    let blocks = MarkdownParser.parse("Intro\n| Name | Count |\n| :--- | ---: |\n| a \\| b | `x|y` |\n| c |\n\nafter")
    XCTAssertEqual(blocks, [
      .paragraph("Intro"),
      .table(MarkdownTable(
        header: ["Name", "Count"],
        alignments: [.leading, .trailing],
        rows: [["a | b", "`x|y`"], ["c", ""]]
      )),
      .paragraph("after"),
    ])
  }

  func testHalfStreamedTableIsAParagraph() {
    XCTAssertEqual(MarkdownParser.parse("| a | b |"), [.paragraph("| a | b |")])
  }

  func testRules() {
    XCTAssertEqual(MarkdownParser.parse("one\n\n---\n\n* * *\ntwo"), [.paragraph("one"), .rule, .rule, .paragraph("two")])
  }

  func testInlineMarkdownLinksBareURLsAndKeepsCode() {
    let attributed = MarkdownText.attributed("See https://owlto.dev and [docs](https://example.com) but not `https://code.example`")
    let links = attributed.runs.compactMap(\.link).map(\.absoluteString)
    XCTAssertEqual(links, ["https://owlto.dev", "https://example.com"])
  }

  func testNoteDirectiveLinesBecomeBlocksOnlyAtTopLevel() {
    let blocks = MarkdownParser.parse("Intro\n\n::html{src=\"chart.html\" height=400 title='Q3 plan'}\n\n> ::html{src=\"a.html\"}\n\n::video{src=\"a.mp4\"}\n\n::html{src=\"a.html\" \"loose\"}")
    XCTAssertEqual(blocks, [
      .paragraph("Intro"),
      .directive(NoteDirective(name: "html", attributes: ["src": "chart.html", "height": "400", "title": "Q3 plan"])),
      .quote([.paragraph("::html{src=\"a.html\"}")]),
      .paragraph("::video{src=\"a.mp4\"}"),
      .paragraph("::html{src=\"a.html\" \"loose\"}"),
    ])
  }

  func testAppDirectiveLinesBecomeBlocks() {
    XCTAssertEqual(
      MarkdownParser.parse("::app{id=\"english-grammar\" title='英语语法'}\n\n> ::app{id=\"hello\"}"),
      [
        .directive(NoteDirective(name: "app", attributes: ["id": "english-grammar", "title": "英语语法"])),
        .quote([.paragraph("::app{id=\"hello\"}")]),
      ]
    )
  }

  func testDirectiveSharingAParagraphStaysText() {
    XCTAssertEqual(
      MarkdownParser.parse("::html{src=\"a.html\"}\nmore text"),
      [.paragraph("::html{src=\"a.html\"}\nmore text")]
    )
  }
}
