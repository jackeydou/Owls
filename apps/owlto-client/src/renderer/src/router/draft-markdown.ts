import { markdownLanguage } from '@codemirror/lang-markdown'
import type { SyntaxNode } from '@lezer/common'
import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { type EditorState, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

/**
 * Live Markdown for the message draft, like a note's body: the draft stays plain text, and
 * what is sent is exactly what was typed. Decorations style it as you write, and the syntax
 * marks (`**`, `#`, `>`, `-`, fences) hide until the caret reaches them.
 *
 * Each line is a paragraph (Shift-Enter splits the block), so headings, quotes, and code
 * lines style the whole line. The text the parser reads is the text a send takes: paragraphs
 * and line breaks join with `\n`, and a mention chip stands in as one character.
 */

/** Stands in for a mention chip, so every character of the source maps to one position. */
const LEAF = '￼'

type Block = { start: number; end: number; pos: number; node: PMNode }
type Source = { text: string; pos: number[]; blocks: Block[] }

function sourceOf(doc: PMNode): Source {
  let text = ''
  const pos: number[] = []
  const blocks: Block[] = []
  doc.forEach((block, offset, index) => {
    const start = text.length
    block.forEach((child, childOffset) => {
      const at = offset + 1 + childOffset
      if (child.isText && child.text) {
        text += child.text
        for (let k = 0; k < child.text.length; k++) pos.push(at + k)
      } else {
        text += child.type.name === 'hardBreak' ? '\n' : LEAF
        pos.push(at)
      }
    })
    blocks.push({ start, end: text.length, pos: offset, node: block })
    if (index < doc.childCount - 1) {
      text += '\n'
      pos.push(offset + 1 + block.content.size)
    }
  })
  return { text, pos, blocks }
}

type Focus = { focused: boolean }
const key = new PluginKey<Focus>('draftMarkdown')

const bulletDot = () => {
  const dot = document.createElement('span')
  dot.className = 'md-bullet'
  dot.textContent = '•'
  return dot
}

const checkbox = (checked: boolean) => () => {
  const box = document.createElement('span')
  box.className = 'md-task'
  box.dataset.checked = String(checked)
  box.setAttribute('aria-hidden', 'true')
  return box
}

function decorate(state: EditorState): DecorationSet {
  const source = sourceOf(state.doc)
  const { text, pos, blocks } = source
  if (!text.trim()) return DecorationSet.empty
  const focused = key.getState(state)?.focused ?? false
  const { from: selFrom, to: selTo } = state.selection
  const out: Decoration[] = []
  // Source offsets to document positions: a range covers its first to its last character.
  const docFrom = (a: number) => pos[a]
  const docTo = (b: number) => pos[b - 1] + 1
  const touches = (a: number, b: number) =>
    focused && b > a && selFrom <= docTo(b) && selTo >= docFrom(a)
  const lineOf = (offset: number) => {
    const start = text.lastIndexOf('\n', offset - 1) + 1
    const end = text.indexOf('\n', offset)
    return { start, end: end < 0 ? text.length : end }
  }
  const lineActive = (offset: number) => {
    const line = lineOf(offset)
    return (
      focused &&
      selFrom <= docTo(Math.max(line.end, line.start + 1)) &&
      selTo >= docFrom(line.start)
    )
  }
  const style = (a: number, b: number, className: string) => {
    if (b > a) out.push(Decoration.inline(docFrom(a), docTo(b), { class: className }))
  }
  const hide = (a: number, b: number) => style(a, b, 'md-hide')
  /** Hides a block mark and the space after it, as `# ` or `> `. */
  const hideMark = (a: number, b: number) => hide(a, text[b] === ' ' ? b + 1 : b)
  const styledLines = new Set<number>()
  /** Styles the line holding an offset: its paragraph when the line is one, else its text. */
  const styleLine = (offset: number, className: string) => {
    const line = lineOf(offset)
    if (styledLines.has(line.start)) return
    styledLines.add(line.start)
    const block = blocks.find((b) => b.start === line.start && b.end === line.end)
    if (block)
      out.push(Decoration.node(block.pos, block.pos + block.node.nodeSize, { class: className }))
    else style(line.start, line.end, className)
  }
  const linesOf = (
    a: number,
    b: number,
    each: (start: number, first: boolean, last: boolean) => void
  ) => {
    const starts: number[] = []
    for (let at = lineOf(a).start; at <= b && at <= text.length; ) {
      starts.push(at)
      const next = text.indexOf('\n', at)
      if (next < 0 || next >= b) break
      at = next + 1
    }
    starts.forEach((start, index) => {
      each(start, index === 0, index === starts.length - 1)
    })
  }
  const hideChildren = (node: SyntaxNode, names: string[]) => {
    const revealed = touches(node.from, node.to)
    for (let child = node.firstChild; child; child = child.nextSibling)
      if (names.includes(child.name))
        if (revealed) style(child.from, child.to, 'md-syntax')
        else hide(child.from, child.to)
  }

  markdownLanguage.parser.parse(text).iterate({
    enter: (ref) => {
      const node = ref.node
      const heading = /^ATXHeading(\d)$/.exec(node.name)
      if (heading) {
        styleLine(node.from, `md-h md-h${heading[1]}`)
        const mark = node.getChild('HeaderMark')
        if (mark)
          if (lineActive(node.from)) style(mark.from, mark.to, 'md-syntax')
          else hideMark(mark.from, mark.to)
        return true
      }
      switch (node.name) {
        case 'StrongEmphasis':
          style(node.from, node.to, 'md-strong')
          hideChildren(node, ['EmphasisMark'])
          return true
        case 'Emphasis':
          style(node.from, node.to, 'md-em')
          hideChildren(node, ['EmphasisMark'])
          return true
        case 'Strikethrough':
          style(node.from, node.to, 'md-strike')
          hideChildren(node, ['StrikethroughMark'])
          return true
        case 'InlineCode':
          style(node.from, node.to, 'md-code')
          hideChildren(node, ['CodeMark'])
          return false
        case 'Link': {
          const open = node.firstChild
          const close = node.getChildren('LinkMark')[1]
          if (!open || !close) return false
          style(open.to, close.from, 'md-link')
          if (touches(node.from, node.to)) {
            style(open.from, open.to, 'md-syntax')
            style(close.from, node.to, 'md-syntax')
          } else {
            hide(open.from, open.to)
            hide(close.from, node.to)
          }
          return false
        }
        case 'Autolink':
        case 'URL':
          style(node.from, node.to, 'md-link')
          return false
        case 'Blockquote':
          linesOf(node.from, node.to, (start) => styleLine(start, 'md-quote'))
          return true
        case 'QuoteMark':
          if (lineActive(node.from)) style(node.from, node.to, 'md-syntax')
          else hideMark(node.from, node.to)
          return false
        case 'ListMark': {
          const task = node.nextSibling?.name === 'Task' ? node.nextSibling : null
          const marker = task?.getChild('TaskMarker')
          if (lineActive(node.from)) style(node.from, node.to, 'md-syntax')
          else if (marker) {
            const checked = /x/i.test(text.slice(marker.from, marker.to))
            out.push(Decoration.widget(docFrom(node.from), checkbox(checked), { side: -1 }))
            hide(node.from, text[marker.to] === ' ' ? marker.to + 1 : marker.to)
          } else if (node.parent?.parent?.name === 'BulletList') {
            out.push(Decoration.widget(docFrom(node.from), bulletDot, { side: -1 }))
            hide(node.from, node.to)
          } else style(node.from, node.to, 'md-syntax')
          return false
        }
        case 'HorizontalRule':
          styleLine(node.from, 'md-hr')
          if (!lineActive(node.from)) hide(node.from, node.to)
          return false
        case 'FencedCode': {
          const open = touches(node.from, node.to)
          linesOf(node.from, node.to, (start, first, last) => {
            const edge = first ? ' md-codeblock-start' : last ? ' md-codeblock-end' : ''
            const fence = (first || last) && !open ? ' md-fence' : ''
            styleLine(start, `md-codeblock${edge}${fence}`)
          })
          if (!open) for (const mark of node.getChildren('CodeMark')) hide(mark.from, mark.to)
          return false
        }
      }
      return true
    }
  })
  return DecorationSet.create(state.doc, out)
}

/** The list marker a new line continues, or null; `- [x] ` continues as `- [ ] `. */
function continuedMarker(line: string): { marker: string; empty: boolean } | null {
  const match = /^(\s*)([-*+]|\d+[.)])( \[[ xX]\])? /.exec(line)
  if (!match) return null
  const [whole, indent, bullet, task] = match
  const number = /^\d+/.exec(bullet)
  const next = number ? `${Number(number[0]) + 1}${bullet.slice(number[0].length)}` : bullet
  return {
    marker: `${indent}${next}${task ? ' [ ]' : ''} `,
    empty: line.length === whole.length
  }
}

/** Splits the line at the caret, carrying a list marker to the new line like a note does. */
function newLine(view: EditorView): boolean {
  const { state } = view
  const { $from, empty } = state.selection
  if (!$from.parent.isTextblock) return false
  const line = $from.parent.textBetween(0, $from.parent.content.size, undefined, () => LEAF)
  const continued =
    empty && $from.parentOffset === $from.parent.content.size ? continuedMarker(line) : null
  if (continued?.empty) {
    // A marker with nothing after it ends the list instead.
    view.dispatch(state.tr.delete($from.start(), $from.end()))
    return true
  }
  const tr = state.tr.deleteSelection()
  tr.split(tr.selection.from)
  if (continued) tr.insertText(continued.marker)
  view.dispatch(tr.scrollIntoView())
  return true
}

/** Toggles `[ ]` / `[x]` when a task's checkbox is clicked. */
function toggleTask(view: EditorView, target: HTMLElement): boolean {
  const at = view.posAtDOM(target, 0)
  const $at = view.state.doc.resolve(at)
  const line = $at.parent.textBetween(0, $at.parent.content.size, undefined, () => LEAF)
  const match = /\[( |x|X)\]/.exec(line)
  if (!match) return false
  const from = $at.start() + match.index + 1
  const tr = view.state.tr.insertText(match[1] === ' ' ? 'x' : ' ', from, from + 1)
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, view.state.selection.from)))
  return true
}

export const DraftMarkdown = Extension.create({
  name: 'draftMarkdown',
  // Ahead of the hard break's Shift-Enter, so a new line is a new paragraph.
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      'Shift-Enter': () => newLine(this.editor.view),
      'Mod-Enter': () => newLine(this.editor.view),
      'Ctrl-Enter': () => newLine(this.editor.view),
      'Alt-Enter': () => newLine(this.editor.view),
      Enter: () => newLine(this.editor.view)
    }
  },
  addProseMirrorPlugins() {
    return [
      new Plugin<Focus>({
        key,
        state: {
          init: () => ({ focused: false }),
          apply: (tr, value) => {
            const focused = tr.getMeta(key) as boolean | undefined
            return focused === undefined ? value : { focused }
          }
        },
        props: {
          decorations: decorate,
          handleDOMEvents: {
            focus: (view) => {
              view.dispatch(view.state.tr.setMeta(key, true))
              return false
            },
            blur: (view) => {
              view.dispatch(view.state.tr.setMeta(key, false))
              return false
            },
            mousedown: (view, event) => {
              const target = event.target
              if (!(target instanceof HTMLElement) || !target.classList.contains('md-task'))
                return false
              event.preventDefault()
              return toggleTask(view, target)
            }
          }
        }
      })
    ]
  }
})
