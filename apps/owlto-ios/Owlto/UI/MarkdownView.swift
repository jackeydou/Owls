import SwiftUI
import UIKit

/// A message as agents write it: GitHub-flavored Markdown laid out the way the desktop thread
/// shows it (`.markdown-body` in `assets/main.css`): headings, lists and task lists, fenced code
/// with a copy button, quotes with a bar, tables, rules, and blue links without an underline.
struct MarkdownText: View {
  let text: String

  var body: some View {
    MarkdownBlocksView(blocks: MarkdownParser.blocks(text), depth: 0)
      .frame(maxWidth: .infinity, alignment: .leading)
  }

  /// Inline Markdown only (bold, italic, code, links), for short text such as a user's message.
  /// Inline code gets the code tint, and bare URLs become links.
  static func attributed(_ text: String) -> AttributedString {
    let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
    var attributed = (try? AttributedString(markdown: text, options: options)) ?? AttributedString(text)
    let codeRanges = attributed.runs.filter { $0.inlinePresentationIntent?.contains(.code) == true }.map(\.range)
    for range in codeRanges {
      attributed[range][AttributeScopes.SwiftUIAttributes.BackgroundColorAttribute.self] = Theme.code
    }
    linkBareURLs(&attributed)
    return attributed
  }

  private static let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)

  private static func linkBareURLs(_ attributed: inout AttributedString) {
    guard let detector else { return }
    let plain = String(attributed.characters)
    guard plain.contains("://") || plain.contains("www.") else { return }
    let matches = detector.matches(in: plain, range: NSRange(plain.startIndex..., in: plain))
    let characters = attributed.characters
    let ranges: [(Range<AttributedString.Index>, URL)] = matches.compactMap { match in
      guard let url = match.url, url.scheme == "http" || url.scheme == "https",
            let found = Range(match.range, in: plain) else { return nil }
      // Map by character offset: the detector ran on a copy of the same characters.
      let lower = plain.distance(from: plain.startIndex, to: found.lowerBound)
      let count = plain.distance(from: found.lowerBound, to: found.upperBound)
      let start = characters.index(characters.startIndex, offsetBy: lower)
      let end = characters.index(start, offsetBy: count)
      return (start..<end, url)
    }
    for (range, url) in ranges {
      // Leave existing links and code spans alone.
      let untouched = attributed[range].runs.allSatisfy { $0.link == nil && $0.inlinePresentationIntent?.contains(.code) != true }
      if untouched { attributed[range].link = url }
    }
  }
}

private struct MarkdownBlocksView: View {
  let blocks: [MarkdownBlock]
  let depth: Int

  var body: some View {
    VStack(alignment: .leading, spacing: depth > 0 ? 6 : 10) {
      ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
        MarkdownBlockView(block: block, depth: depth)
      }
    }
  }
}

private struct MarkdownBlockView: View {
  let block: MarkdownBlock
  let depth: Int

  var body: some View {
    switch block {
    case .heading(let level, let text):
      InlineText(text: text)
        .font(Self.headingFont(level))
        .foregroundStyle(Theme.foreground)
        .padding(.top, depth == 0 ? 4 : 0)
        .accessibilityAddTraits(.isHeader)
    case .paragraph(let text):
      InlineText(text: text)
    case .list(let list):
      MarkdownListView(list: list, depth: depth)
    case .code(let language, let text):
      MarkdownCodeBlock(language: language, text: text)
    case .quote(let blocks):
      HStack(alignment: .top, spacing: 10) {
        RoundedRectangle(cornerRadius: 1.5, style: .continuous)
          .fill(Theme.connector)
          .frame(width: 3)
        MarkdownBlocksView(blocks: blocks, depth: depth + 1)
          .foregroundStyle(Theme.secondary)
      }
      .fixedSize(horizontal: false, vertical: true)
    case .table(let table):
      MarkdownTableView(table: table)
    case .rule:
      Rectangle()
        .fill(Theme.border)
        .frame(height: 1)
        .padding(.vertical, 4)
    case .directive(let directive):
      NoteDirectiveBlock(directive: directive)
    case .math(let tex):
      MathBlockView(tex: tex)
    case .mermaid(let code):
      MermaidBlockView(code: code)
    }
  }

  /// The desktop's heading scale (1.28em, 1.2em, 1.08em, then body size), all semibold.
  static func headingFont(_ level: Int) -> Font {
    switch level {
    case 1: return .title2.weight(.semibold)
    case 2: return .title3.weight(.semibold)
    case 3: return .headline
    default: return .body.weight(.semibold)
    }
  }
}

/// One run of inline Markdown, selectable, with links in the link color and `$…$` drawn as
/// formulas that sit on the text's baseline.
private struct InlineText: View {
  let text: String
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  var body: some View {
    Self.compose(text, fontSize: MathFont.bodySize(dynamicTypeSize))
      .textSelection(.enabled)
      .tint(Theme.link)
      .fixedSize(horizontal: false, vertical: true)
  }
}

extension InlineText {
  @MainActor
  static func compose(_ text: String, fontSize: CGFloat) -> Text {
    let pieces = MathSpans.pieces(text)
    if pieces == [.text(text)] { return Text(MarkdownText.attributed(text)) }
    return pieces.reduce(Text(verbatim: "")) { line, piece in
      switch piece {
      case .text(let prose):
        return line + Text(MarkdownText.attributed(prose))
      case .math(let tex):
        guard let rendered = MathRender.render(tex, fontSize: fontSize, display: false) else {
          return line + Text(verbatim: "$\(tex)$")
        }
        return line + Text(Image(uiImage: rendered.image)).baselineOffset(-rendered.baseline)
      }
    }
  }
}

private struct MarkdownListView: View {
  let list: MarkdownList
  let depth: Int

  var body: some View {
    let digits = list.start.map { String($0 + list.items.count - 1).count } ?? 1
    VStack(alignment: .leading, spacing: 4) {
      ForEach(Array(list.items.enumerated()), id: \.offset) { index, item in
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          marker(index: index, item: item)
            .frame(minWidth: list.start == nil ? 12 : CGFloat(digits) * 9 + 6, alignment: .trailing)
          MarkdownBlocksView(blocks: item.blocks, depth: depth + 1)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
      }
    }
  }

  @ViewBuilder
  private func marker(index: Int, item: MarkdownList.Item) -> some View {
    if let checked = item.checked {
      Text(Image(systemName: checked ? "checkmark.square.fill" : "square"))
        .foregroundStyle(checked ? Theme.success : Theme.tertiary)
        .accessibilityLabel(checked ? Text("Done") : Text("To do"))
    } else if let start = list.start {
      Text(verbatim: "\(start + index).")
        .monospacedDigit()
        .foregroundStyle(Theme.secondary)
    } else {
      Text(verbatim: Self.bullets[min(depth, Self.bullets.count - 1)])
        .foregroundStyle(Theme.secondary)
    }
  }

  private static let bullets = ["•", "◦", "▪"]
}

private struct MarkdownCodeBlock: View {
  let language: String?
  let text: String
  @State private var copied = false

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 8) {
        if let language {
          Text(verbatim: language).font(.caption.monospaced()).foregroundStyle(Theme.tertiary)
        }
        Spacer(minLength: 0)
        Button(action: copy) {
          Image(systemName: copied ? "checkmark" : "doc.on.doc")
            .font(.caption.weight(.medium))
            .foregroundStyle(copied ? Theme.success : Theme.tertiary)
            .frame(width: 28, height: 24)
            .contentShape(Rectangle())
        }
        .buttonStyle(.borderless)
        .accessibilityLabel(copied ? Text("Copied") : Text("Copy code"))
      }
      .padding(.leading, 12)
      .padding(.trailing, 4)
      .padding(.top, 4)
      ScrollView(.horizontal, showsIndicators: false) {
        Text(verbatim: text)
          .font(.footnote.monospaced())
          .foregroundStyle(Theme.foreground)
          .textSelection(.enabled)
          .padding(.horizontal, 12)
          .padding(.bottom, 10)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .owlCard(Theme.code, radius: 8, stroke: Theme.border, shadow: 0)
  }

  private func copy() {
    UIPasteboard.general.string = text
    copied = true
    Task {
      try? await Task.sleep(nanoseconds: 1_500_000_000)
      copied = false
    }
  }
}

private struct MarkdownTableView: View {
  let table: MarkdownTable
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize

  /// A column wraps once its longest cell would pass this width.
  private static let maxColumnWidth: CGFloat = 240
  private static let minColumnWidth: CGFloat = 44
  private static let cellPadding = EdgeInsets(top: 7, leading: 10, bottom: 7, trailing: 10)

  var body: some View {
    // Every column gets an explicit width, measured from its text, so the table's width is known
    // before layout. A Grid in a horizontal scroll view could report a narrower size than it
    // draws, which cut cells off and made the scroll view spring back before the overflow.
    let widths = columnWidths()
    let total = widths.reduce(0, +)
    ScrollView(.horizontal, showsIndicators: true) {
      VStack(alignment: .leading, spacing: 0) {
        row(table.header, widths: widths, header: true)
          .background(Theme.fill)
        ForEach(Array(table.rows.enumerated()), id: \.offset) { _, cells in
          Rectangle()
            .fill(Theme.border)
            .frame(width: total, height: 1)
          row(cells, widths: widths, header: false)
        }
      }
      .frame(width: total, alignment: .leading)
      .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
      .owlCard(Theme.background, radius: 8, stroke: Theme.border, shadow: 0)
      .padding(1)
    }
    .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
  }

  /// One row: cells side by side, all as tall as the tallest, so the header tint has no gaps.
  private func row(_ cells: [String], widths: [CGFloat], header: Bool) -> some View {
    HStack(alignment: .top, spacing: 0) {
      ForEach(Array(cells.enumerated()), id: \.offset) { column, text in
        Text(MarkdownText.attributed(text))
          .font(header ? .subheadline.weight(.semibold) : .subheadline)
          .tint(Theme.link)
          .multilineTextAlignment(textAlignment(column))
          .fixedSize(horizontal: false, vertical: true)
          .padding(Self.cellPadding)
          .frame(width: widths[column], alignment: Alignment(horizontal: alignment(column), vertical: .top))
          .frame(maxHeight: .infinity, alignment: .top)
      }
    }
    .fixedSize(horizontal: false, vertical: true)
  }

  /// Each column's width: its widest cell on one line, capped so long text wraps instead.
  private func columnWidths() -> [CGFloat] {
    let category = UIContentSizeCategory(dynamicTypeSize)
    let traits = UITraitCollection(preferredContentSizeCategory: category)
    let base = UIFont.preferredFont(forTextStyle: .subheadline, compatibleWith: traits)
    // Measure every cell in semibold: bold runs and the header are never wider than that.
    let font = UIFont.systemFont(ofSize: base.pointSize, weight: .semibold)
    let padding = Self.cellPadding.leading + Self.cellPadding.trailing
    return (0..<table.header.count).map { column in
      let widest = ([table.header] + table.rows).reduce(CGFloat(0)) { widest, cells in
        max(widest, Self.lineWidth(cells[column], font: font))
      }
      let width = (widest + padding + 2).rounded(.up)
      return min(max(width, Self.minColumnWidth), Self.maxColumnWidth)
    }
  }

  /// The width of a cell's text on one line, with its Markdown syntax removed. Inline code is
  /// measured in the monospaced face it draws in, which is wider than the body font.
  private static func lineWidth(_ text: String, font: UIFont) -> CGFloat {
    let code = UIFont.monospacedSystemFont(ofSize: font.pointSize, weight: .semibold)
    let attributed = MarkdownText.attributed(text)
    let measured = NSMutableAttributedString()
    for run in attributed.runs {
      let isCode = run.inlinePresentationIntent?.contains(.code) == true
      let piece = String(attributed[run.range].characters)
      measured.append(NSAttributedString(string: piece, attributes: [.font: isCode ? code : font]))
    }
    let plain = measured.string as NSString
    var widest: CGFloat = 0
    plain.enumerateSubstrings(in: NSRange(location: 0, length: plain.length), options: [.byLines, .substringNotRequired]) { _, range, _, _ in
      widest = max(widest, measured.attributedSubstring(from: range).size().width)
    }
    return widest
  }

  private func alignment(_ column: Int) -> HorizontalAlignment {
    switch table.alignments[column] {
    case .leading: return .leading
    case .center: return .center
    case .trailing: return .trailing
    }
  }

  private func textAlignment(_ column: Int) -> TextAlignment {
    switch table.alignments[column] {
    case .leading: return .leading
    case .center: return .center
    case .trailing: return .trailing
    }
  }
}
