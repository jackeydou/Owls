import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import {
  type EditorState,
  type Extension,
  type Range,
  RangeSetBuilder,
  StateEffect,
  StateField
} from '@codemirror/state'
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType
} from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'

/**
 * Live preview for Markdown, the way Typora and Obsidian do it: the document is the Markdown
 * text itself, so it saves byte for byte as written, and decorations style it in place. The
 * syntax marks (`#`, `**`, `[](…)`, `>`, fences) hide until the caret reaches them, so a
 * click anywhere edits the text right there with no mode switch.
 */

const WEB_URL = /^https?:\/\//i

// Whether the editor has focus. Unfocused, every mark hides and the note reads as rendered.
const setFocused = StateEffect.define<boolean>()
const focusedField = StateField.define<boolean>({
  create: () => false,
  update: (value, tr) => {
    for (const effect of tr.effects) if (effect.is(setFocused)) return effect.value
    return value
  }
})
const focusTracking = [
  focusedField,
  EditorView.focusChangeEffect.of((_state, focusing) => setFocused.of(focusing))
]

/** Selection ranges that reveal syntax, or none when the editor is not focused. */
function activeRanges(state: EditorState): readonly { from: number; to: number }[] {
  return state.field(focusedField, false) ? state.selection.ranges : []
}

const touches = (ranges: readonly { from: number; to: number }[], from: number, to: number) =>
  ranges.some((range) => range.from <= to && range.to >= from)

/** Line numbers the selection touches. Block marks (`#`, `>`, `-`) show on these lines. */
function activeLines(state: EditorState): Set<number> {
  const lines = new Set<number>()
  for (const range of activeRanges(state)) {
    const last = state.doc.lineAt(range.to).number
    for (let n = state.doc.lineAt(range.from).number; n <= last; n++) lines.add(n)
  }
  return lines
}

const hidden = Decoration.replace({})
const mark = (className: string) => Decoration.mark({ class: className })
const line = (className: string) => Decoration.line({ class: className })
const syntax = mark('cm-md-syntax')

class BulletWidget extends WidgetType {
  eq() {
    return true
  }
  toDOM() {
    const dot = document.createElement('span')
    dot.className = 'cm-md-bullet'
    dot.textContent = '•'
    return dot
  }
}

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super()
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked
  }
  toDOM() {
    const box = document.createElement('span')
    box.className = 'cm-md-task'
    box.dataset.checked = String(this.checked)
    box.setAttribute('role', 'checkbox')
    box.setAttribute('aria-checked', String(this.checked))
    return box
  }
  ignoreEvent() {
    return false
  }
}

class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string
  ) {
    super()
  }
  eq(other: ImageWidget) {
    return other.src === this.src && other.alt === this.alt
  }
  toDOM() {
    const image = document.createElement('img')
    image.className = 'cm-md-image'
    image.src = this.src
    image.alt = this.alt
    image.draggable = false
    return image
  }
  ignoreEvent() {
    return false
  }
}

/** Inline marks for one syntax node; returns false to skip its children. */
function decorateInline(
  state: EditorState,
  node: SyntaxNode,
  ranges: readonly { from: number; to: number }[],
  out: Range<Decoration>[]
): boolean {
  const revealed = touches(ranges, node.from, node.to)
  const hideChildren = (...names: string[]) => {
    for (let child = node.firstChild; child; child = child.nextSibling)
      if (names.includes(child.name))
        out.push((revealed ? syntax : hidden).range(child.from, child.to))
  }
  switch (node.name) {
    case 'StrongEmphasis':
      out.push(mark('cm-md-strong').range(node.from, node.to))
      hideChildren('EmphasisMark')
      return true
    case 'Emphasis':
      out.push(mark('cm-md-em').range(node.from, node.to))
      hideChildren('EmphasisMark')
      return true
    case 'Strikethrough':
      out.push(mark('cm-md-strike').range(node.from, node.to))
      hideChildren('StrikethroughMark')
      return true
    case 'InlineCode':
      out.push(mark('cm-md-code').range(node.from, node.to))
      hideChildren('CodeMark')
      return false
    case 'Link': {
      const text = node.firstChild
      const close = node.getChildren('LinkMark')[1]
      if (text && close && close.from > text.to)
        out.push(mark('cm-md-link').range(text.to, close.from))
      if (!revealed && text && close) {
        out.push(hidden.range(text.from, text.to))
        out.push(hidden.range(close.from, node.to))
      } else if (text && close) {
        out.push(syntax.range(text.from, text.to))
        out.push(syntax.range(close.from, node.to))
      }
      return false
    }
    case 'Autolink':
      out.push(mark('cm-md-link').range(node.from, node.to))
      hideChildren('LinkMark')
      return false
    case 'URL':
      out.push(mark('cm-md-link').range(node.from, node.to))
      return false
    case 'Image': {
      const url = node.getChild('URL')
      const src = url ? state.sliceDoc(url.from, url.to) : ''
      if (!revealed && WEB_URL.test(src)) {
        const marks = node.getChildren('LinkMark')
        const alt = marks[1] ? state.sliceDoc(node.from + 2, marks[1].from) : ''
        out.push(
          Decoration.replace({ widget: new ImageWidget(src, alt) }).range(node.from, node.to)
        )
      } else out.push(syntax.range(node.from, node.to))
      return false
    }
  }
  return true
}

/** Hides a block mark and the one space after it, as `# ` or `> `. */
function hideMark(state: EditorState, from: number, to: number, out: Range<Decoration>[]) {
  const end = state.sliceDoc(to, to + 1) === ' ' ? to + 1 : to
  out.push(hidden.range(from, end))
}

function buildDecorations(view: EditorView): DecorationSet {
  const { state } = view
  const ranges = activeRanges(state)
  const lines = activeLines(state)
  const out: Range<Decoration>[] = []
  const lineActive = (pos: number) => lines.has(state.doc.lineAt(pos).number)
  const tree = syntaxTree(state)
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter: (ref) => {
        const node = ref.node
        const name = node.name
        const heading = /^ATXHeading(\d)$/.exec(name)
        if (heading) {
          out.push(line(`cm-md-h cm-md-h${heading[1]}`).range(state.doc.lineAt(node.from).from))
          const headerMark = node.getChild('HeaderMark')
          if (headerMark)
            if (lineActive(node.from)) out.push(syntax.range(headerMark.from, headerMark.to))
            else hideMark(state, headerMark.from, headerMark.to, out)
          return true
        }
        switch (name) {
          case 'Blockquote': {
            const last = state.doc.lineAt(node.to).number
            for (let n = state.doc.lineAt(node.from).number; n <= last; n++)
              out.push(line('cm-md-quote').range(state.doc.line(n).from))
            return true
          }
          case 'QuoteMark':
            if (lineActive(node.from)) out.push(syntax.range(node.from, node.to))
            else hideMark(state, node.from, node.to, out)
            return false
          case 'ListMark': {
            if (lineActive(node.from)) {
              out.push(mark('cm-md-list-mark').range(node.from, node.to))
              return false
            }
            const task = node.nextSibling?.name === 'Task' ? node.nextSibling : null
            const marker = task?.getChild('TaskMarker')
            if (task && marker) {
              const checked = /x/i.test(state.sliceDoc(marker.from, marker.to))
              out.push(
                Decoration.replace({ widget: new CheckboxWidget(checked) }).range(
                  node.from,
                  marker.to
                )
              )
              const text = Math.min(marker.to + 1, task.to)
              if (checked && text < task.to) out.push(mark('cm-md-task-done').range(text, task.to))
            } else if (node.parent?.parent?.name === 'BulletList')
              out.push(Decoration.replace({ widget: new BulletWidget() }).range(node.from, node.to))
            else out.push(mark('cm-md-list-mark').range(node.from, node.to))
            return false
          }
          case 'HorizontalRule':
            out.push(line('cm-md-hr').range(state.doc.lineAt(node.from).from))
            if (!lineActive(node.from)) out.push(hidden.range(node.from, node.to))
            return false
          case 'FencedCode': {
            const first = state.doc.lineAt(node.from).number
            const last = state.doc.lineAt(node.to).number
            const open = touches(ranges, node.from, node.to)
            for (let n = first; n <= last; n++) {
              const fence = (n === first || n === last) && !open ? ' cm-md-fence' : ''
              const edge =
                n === first ? ' cm-md-codeblock-start' : n === last ? ' cm-md-codeblock-end' : ''
              out.push(line(`cm-md-codeblock${edge}${fence}`).range(state.doc.line(n).from))
            }
            // Closed, a fence shows only its language label.
            if (!open)
              for (const fenceMark of node.getChildren('CodeMark'))
                out.push(hidden.range(fenceMark.from, fenceMark.to))
            return false
          }
          case 'Table':
            // Drawn by the table field below as one block, which a view plugin cannot do.
            return false
          default:
            return decorateInline(state, node, ranges, out)
        }
      }
    })
  }
  return Decoration.set(out, true)
}

const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view)
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.selectionSet ||
        update.focusChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      )
        this.decorations = buildDecorations(update.view)
    }
  },
  { decorations: (plugin) => plugin.decorations }
)

type Align = 'left' | 'center' | 'right' | null

const splitRow = (text: string) => {
  const cells = text
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
  return cells.map((cell) => cell.trim().replace(/\\\|/g, '|'))
}

const alignOf = (cell: string): Align => {
  const left = cell.startsWith(':')
  const right = cell.endsWith(':')
  return left && right ? 'center' : right ? 'right' : left ? 'left' : null
}

class TableWidget extends WidgetType {
  constructor(readonly source: string) {
    super()
  }
  eq(other: TableWidget) {
    return other.source === this.source
  }
  toDOM(view: EditorView) {
    const [head = '', delimiter = '', ...rows] = this.source.split('\n')
    const aligns = splitRow(delimiter).map(alignOf)
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-table'
    const table = document.createElement('table')
    const fill = (row: HTMLTableRowElement, cells: string[], tag: 'th' | 'td') => {
      cells.forEach((text, index) => {
        const cell = document.createElement(tag)
        cell.textContent = text
        const align = aligns[index]
        if (align) cell.style.textAlign = align
        row.append(cell)
      })
    }
    fill(table.createTHead().insertRow(), splitRow(head), 'th')
    const body = table.createTBody()
    for (const row of rows) fill(body.insertRow(), splitRow(row), 'td')
    wrap.append(table)
    // A click opens the table's Markdown for editing, the caret at its start.
    wrap.addEventListener('mousedown', (event) => {
      event.preventDefault()
      const pos = view.posAtDOM(wrap)
      view.focus()
      view.dispatch({ selection: { anchor: pos } })
    })
    return wrap
  }
  ignoreEvent() {
    return true
  }
}

function tableDecorations(state: EditorState): DecorationSet {
  const ranges = activeRanges(state)
  const builder = new RangeSetBuilder<Decoration>()
  const tree = ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state)
  tree.iterate({
    enter: (ref) => {
      if (ref.name !== 'Table') return ref.name === 'Document' || ref.name === 'Blockquote'
      if (touches(ranges, ref.from, ref.to)) return false
      const from = state.doc.lineAt(ref.from).from
      const to = state.doc.lineAt(ref.to).to
      builder.add(
        from,
        to,
        Decoration.replace({ widget: new TableWidget(state.sliceDoc(from, to)), block: true })
      )
      return false
    }
  })
  return builder.finish()
}

const tableField = StateField.define<DecorationSet>({
  create: tableDecorations,
  update: (value, tr) =>
    tr.docChanged || tr.selection || tr.effects.some((effect) => effect.is(setFocused))
      ? tableDecorations(tr.state)
      : value,
  provide: (field) => EditorView.decorations.from(field)
})

/** The http(s) URL of the link at a document position, if there is one. */
function linkAt(state: EditorState, pos: number): string | null {
  for (
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1);
    node;
    node = node.parent
  ) {
    if (node.name === 'URL') return state.sliceDoc(node.from, node.to)
    if (node.name === 'Link' || node.name === 'Autolink') {
      const url = node.getChild('URL')
      return url ? state.sliceDoc(url.from, url.to) : null
    }
  }
  return null
}

const isMac = () => document.documentElement.dataset.platform === 'darwin'

/** Toggles the `[ ]` / `[x]` marker on the task line that holds a position. */
function toggleTask(view: EditorView, pos: number) {
  const taskLine = view.state.doc.lineAt(pos)
  const match = /\[( |x|X)\]/.exec(taskLine.text.slice(pos - taskLine.from))
  if (!match) return
  const at = pos + match.index + 1
  view.dispatch({ changes: { from: at, to: at + 1, insert: match[1] === ' ' ? 'x' : ' ' } })
}

const clicks = EditorView.domEventHandlers({
  mousedown: (event, view) => {
    const target = event.target
    if (target instanceof HTMLElement && target.classList.contains('cm-md-task')) {
      event.preventDefault()
      toggleTask(view, view.posAtDOM(target))
      return true
    }
    // Cmd-click (Ctrl-click off macOS) opens a web link; a plain click edits it.
    if (!(isMac() ? event.metaKey : event.ctrlKey)) return false
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
    const url = pos === null ? null : linkAt(view.state, pos)
    if (!url || !WEB_URL.test(url)) return false
    event.preventDefault()
    window.open(url, '_blank', 'noreferrer')
    return true
  }
})

export const markdownLivePreview: Extension = [focusTracking, livePreview, tableField, clicks]
