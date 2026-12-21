import Foundation

/// A run of inline Markdown cut into prose and TeX, the way the Mac reads `$…$` and `$$…$$`
/// (`apps/owlto-client/src/renderer/src/app/math-spans.ts`). Code spans and escaped dollars
/// stay prose, and a price such as `$5 and $10` is not math.
enum InlinePiece: Equatable {
  case text(String)
  case math(String)
}

enum MathSpans {
  /// Pandoc's rule for a single-dollar span: the body is not empty, does not start or end
  /// with a space, and the closing `$` is not followed by a digit.
  static func isInlineTex(_ body: String, after: Character?) -> Bool {
    guard let first = body.first, let last = body.last else { return false }
    if first.isWhitespace || last.isWhitespace { return false }
    if let after, after.isASCII, after.isNumber { return false }
    return true
  }

  static func pieces(_ text: String) -> [InlinePiece] {
    guard text.contains("$") else { return [.text(text)] }
    let chars = Array(text)
    var pieces: [InlinePiece] = []
    var prose = ""
    var index = 0

    func flush() {
      if !prose.isEmpty { pieces.append(.text(prose)) }
      prose = ""
    }

    while index < chars.count {
      let char = chars[index]
      if char == "\\", index + 1 < chars.count {
        prose.append(char)
        prose.append(chars[index + 1])
        index += 2
        continue
      }
      if char == "`" {
        let run = runLength(chars, at: index, of: "`")
        if let close = closingBackticks(chars, from: index + run, length: run) {
          prose.append(contentsOf: chars[index..<(close + run)])
          index = close + run
        } else {
          prose.append(contentsOf: chars[index..<(index + run)])
          index += run
        }
        continue
      }
      if char == "$" {
        let double = index + 1 < chars.count && chars[index + 1] == "$"
        let width = double ? 2 : 1
        if let close = closingDollars(chars, from: index + width, double: double) {
          let body = String(chars[(index + width)..<close])
          let end = close + width
          let after = end < chars.count ? chars[end] : nil
          let tex = body.trimmingCharacters(in: .whitespacesAndNewlines)
          if double ? !tex.isEmpty : isInlineTex(body, after: after) {
            flush()
            pieces.append(.math(tex))
            index = end
            continue
          }
        }
        prose.append(contentsOf: chars[index..<(index + width)])
        index += width
        continue
      }
      prose.append(char)
      index += 1
    }
    flush()
    return pieces
  }

  private static func runLength(_ chars: [Character], at start: Int, of mark: Character) -> Int {
    var end = start
    while end < chars.count, chars[end] == mark { end += 1 }
    return end - start
  }

  /// Where a code span opened by `length` backticks closes, if it does.
  private static func closingBackticks(_ chars: [Character], from start: Int, length: Int) -> Int? {
    var index = start
    while index < chars.count {
      guard chars[index] == "`" else {
        index += 1
        continue
      }
      let run = runLength(chars, at: index, of: "`")
      if run == length { return index }
      index += run
    }
    return nil
  }

  /// Where the matching `$` (or `$$`) is: unescaped, and for a single dollar not part of `$$`.
  private static func closingDollars(_ chars: [Character], from start: Int, double: Bool) -> Int? {
    var index = start
    while index < chars.count {
      let char = chars[index]
      if char == "\\" {
        index += 2
        continue
      }
      if char == "$" {
        let run = runLength(chars, at: index, of: "$")
        if double, run >= 2 { return index }
        if !double, run == 1 { return index }
        index += run
        continue
      }
      index += 1
    }
    return nil
  }
}
