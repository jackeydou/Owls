import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import {
  type EditorState,
  type Extension,
  type Range,
  RangeSet,
  StateField
} from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import katex from 'katex'
import { isInlineTex } from '../../app/math-spans'
import 'katex/dist/katex.min.css'
import '../../app/markdown-math.css'
import { activeRanges, setFocused, touches } from './live-preview'

/**
 * `$…$` and `$$…$$` drawn with KaTeX in the note editor. Like a link or a table, a formula
 * shows its TeX while the caret is on it, so a click edits the text that is saved.
 */
class MathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly display: boolean
  ) {
    super()
  }
  eq(other: MathWidget): boolean {
    return other.tex === this.tex && other.display === this.display
  }
  toDOM(): HTMLElement {
    const dom = document.createElement(this.display ? 'div' : 'span')
    dom.className = this.display ? 'cm-md-math cm-md-math-block' : 'cm-md-math'
    katex.render(this.tex, dom, {
      displayMode: this.display,
      throwOnError: false,
      errorColor: 'var(--color-muted-foreground)'
    })
    return dom
  }
  get estimatedHeight(): number {
    return this.display ? 48 : -1
  }
  ignoreEvent(): boolean {
    return false
  }
}

type Span = { from: number; to: number }

const CODE_NODES = new Set(['FencedCode', 'CodeBlock', 'InlineCode', 'HTMLBlock', 'CommentBlock'])

/** Code spans and blocks, where a dollar is only a dollar. */
function codeSpans(state: EditorState): Span[] {
  const spans: Span[] = []
  const tree = ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state)
  tree.iterate({
    enter: (ref) => {
      if (!CODE_NODES.has(ref.name)) return true
      spans.push({ from: ref.from, to: ref.to })
      return false
    }
  })
  return spans
}

const inCode = (code: Span[], from: number, to: number) =>
  code.some((span) => span.from < to && span.to > from)

// A single `$` that is not escaped and not part of `$$`.
const INLINE = /(?<![\\$])\$(?!\$)([^$\n]+?)(?<![\\$])\$(?!\$)/g
const INLINE_DISPLAY = /(?<!\\)\$\$([^$\n]+?)\$\$/g

const FENCE_OPEN = /^ {0,3}\$\$[^$]*$/
const FENCE_CLOSE = /^\s*\$\$+\s*$/
const LONE_DISPLAY = /^\s*\$\$(.+?)\$\$\s*$/

function blockMath(
  state: EditorState,
  from: number,
  to: number,
  tex: string,
  out: Range<Decoration>[]
) {
  if (!tex || touches(activeRanges(state), from, to)) return
  out.push(Decoration.replace({ widget: new MathWidget(tex, true), block: true }).range(from, to))
}

/**
 * Same blocks as the rendered note (`math-spans.ts` with remark-math): a `$$` fence, which
 * runs to the end when unclosed, or `$$…$$` alone in its paragraph.
 */
function mathDecorations(state: EditorState): DecorationSet {
  const ranges = activeRanges(state)
  const code = codeSpans(state)
  const out: Range<Decoration>[] = []
  const { doc } = state
  const blank = (n: number) => n < 1 || n > doc.lines || !doc.line(n).text.trim()
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n)
    const inCodeLine = inCode(code, line.from, line.to)
    if (!inCodeLine && FENCE_OPEN.test(line.text)) {
      let last = n
      while (last < doc.lines && !FENCE_CLOSE.test(doc.line(last + 1).text)) last++
      const closed = last < doc.lines
      const end = closed ? doc.line(last + 1) : doc.line(last)
      const tex = last > n ? state.sliceDoc(doc.line(n + 1).from, doc.line(last).to).trim() : ''
      blockMath(state, line.from, end.to, tex, out)
      n = end.number
      continue
    }
    const lone = inCodeLine ? null : LONE_DISPLAY.exec(line.text)
    if (lone && !lone[1].includes('$$') && blank(n - 1) && blank(n + 1)) {
      blockMath(state, line.from, line.to, lone[1].trim(), out)
      continue
    }
    for (const match of line.text.matchAll(INLINE_DISPLAY))
      pushInline(match, line.from, code, ranges, out)
    for (const match of line.text.matchAll(INLINE)) {
      const after = line.text.charAt(match.index + match[0].length)
      if (isInlineTex(match[1], after)) pushInline(match, line.from, code, ranges, out)
    }
  }
  return RangeSet.of(out, true)
}

function pushInline(
  match: RegExpMatchArray,
  lineFrom: number,
  code: Span[],
  ranges: readonly Span[],
  out: Range<Decoration>[]
) {
  const from = lineFrom + (match.index ?? 0)
  const to = from + match[0].length
  const tex = match[1].trim()
  if (!tex || inCode(code, from, to) || touches(ranges, from, to)) return
  out.push(Decoration.replace({ widget: new MathWidget(tex, false) }).range(from, to))
}

const mathField = StateField.define<DecorationSet>({
  create: mathDecorations,
  update: (value, tr) =>
    tr.docChanged || tr.selection || tr.effects.some((effect) => effect.is(setFocused))
      ? mathDecorations(tr.state)
      : value,
  provide: (field) => EditorView.decorations.from(field)
})

/** Draws TeX math in the note editor. */
export const mathPreview: Extension = mathField
