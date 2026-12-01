import { redo, undo } from '@codemirror/commands'
import type { EditorState } from '@codemirror/state'
import { type EditorView, WidgetType } from '@codemirror/view'

/**
 * A Markdown table drawn as a table whose cells edit in place. Typing in a cell rewrites only
 * that cell's text in the Markdown, so the rest of the table keeps its spacing and the file
 * stays the Markdown it was. Enter moves down a row and Tab to the next cell; either adds a
 * row past the last one. Escape leaves the table with the caret on the line after it.
 */

type Align = 'left' | 'center' | 'right' | null
type Span = { from: number; to: number }

const isPipe = (line: string, index: number) => line[index] === '|' && line[index - 1] !== '\\'

/** Where each cell's text sits in a table row, trimmed; an empty cell is an empty span. */
export function cellSpans(line: string): Span[] {
  const first = line.search(/\S/)
  if (first < 0) return []
  const last = line.trimEnd().length - 1
  const bounds: number[] = []
  if (!isPipe(line, first)) bounds.push(first - 1)
  for (let index = first; index <= last; index++) if (isPipe(line, index)) bounds.push(index)
  if (!isPipe(line, last)) bounds.push(last + 1)
  const spans: Span[] = []
  for (let k = 0; k < bounds.length - 1; k++) {
    let from = bounds[k] + 1
    let to = bounds[k + 1]
    while (from < to && line[from] === ' ') from++
    while (to > from && line[to - 1] === ' ') to--
    // An empty cell writes after one space, as `| x |` would.
    if (from === to) from = to = Math.min(bounds[k] + 2, bounds[k + 1])
    spans.push({ from, to })
  }
  return spans
}

const cellText = (line: string, span: Span) => line.slice(span.from, span.to).replace(/\\\|/g, '|')

/** A cell's text as Markdown: a pipe is escaped, and a cell holds one line. */
const cellMarkdown = (text: string) => text.replace(/\r?\n/g, ' ').replace(/(?<!\\)\|/g, '\\|')

const alignOf = (cell: string): Align => {
  const left = cell.startsWith(':')
  const right = cell.endsWith(':')
  return left && right ? 'center' : right ? 'right' : left ? 'left' : null
}

type Grid = { aligns: Align[]; rows: string[][] }

/** The table's cells by row, the header first; every row has the header's width. */
function gridOf(source: string): Grid {
  const [head = '', delimiter = '', ...body] = source.split('\n')
  const width = cellSpans(head).length
  const rows = [head, ...body].map((line) => {
    const cells = cellSpans(line).map((span) => cellText(line, span))
    while (cells.length < width) cells.push('')
    return cells.slice(0, width)
  })
  const aligns = cellSpans(delimiter).map((span) => alignOf(delimiter.slice(span.from, span.to)))
  return { aligns, rows }
}

/** The document line holding a row: row 0 is the header, and the delimiter line is skipped. */
const lineOfRow = (state: EditorState, tableFrom: number, row: number) =>
  state.doc.line(state.doc.lineAt(tableFrom).number + (row === 0 ? 0 : row + 1))

/** A cell to focus once the table redraws, after a row was added. */
let pendingFocus: { tableFrom: number; row: number; column: number } | null = null

/** Writes a cell's text into its row's Markdown, padding a short row out to that cell. */
function writeCell(view: EditorView, tableFrom: number, row: number, column: number, text: string) {
  const line = lineOfRow(view.state, tableFrom, row)
  const spans = cellSpans(line.text)
  // Spaces at a cell's edges are padding in Markdown; the cell keeps them on screen while typed.
  const markdown = cellMarkdown(text).trim()
  const span = spans[column]
  if (span) {
    if (line.text.slice(span.from, span.to) === markdown) return
    view.dispatch({
      changes: { from: line.from + span.from, to: line.from + span.to, insert: markdown },
      userEvent: 'input.table'
    })
    return
  }
  const end = line.text.trimEnd()
  const closed = end.endsWith('|') ? end : `${end} |`
  const filler = ' |'.repeat(column - spans.length)
  view.dispatch({
    changes: { from: line.from, to: line.to, insert: `${closed}${filler} ${markdown} |` },
    userEvent: 'input.table'
  })
}

/** Adds an empty row after the last one and focuses its cell in `column`. */
function addRow(
  view: EditorView,
  tableFrom: number,
  rows: number,
  columns: number,
  column: number
) {
  const last = lineOfRow(view.state, tableFrom, rows - 1)
  pendingFocus = { tableFrom, row: rows, column }
  view.dispatch({
    changes: { from: last.to, insert: `\n|${'  |'.repeat(columns)}` },
    userEvent: 'input.table'
  })
}

function focusCell(cell: HTMLElement | undefined) {
  if (!cell) return
  cell.focus()
  const selection = window.getSelection()
  selection?.selectAllChildren(cell)
  selection?.collapseToEnd()
}

export class TableWidget extends WidgetType {
  constructor(readonly source: string) {
    super()
  }
  eq(other: TableWidget) {
    return other.source === this.source
  }
  toDOM(view: EditorView) {
    const grid = gridOf(this.source)
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-table'
    const table = document.createElement('table')
    const head = table.createTHead()
    const body = table.createTBody()
    grid.rows.forEach((cells, row) => {
      const tr = (row === 0 ? head : body).insertRow()
      cells.forEach((text, column) => {
        const cell = document.createElement(row === 0 ? 'th' : 'td')
        cell.textContent = text
        cell.contentEditable = 'plaintext-only'
        cell.spellcheck = false
        cell.dataset.row = String(row)
        cell.dataset.column = String(column)
        const align = grid.aligns[column]
        if (align) cell.style.textAlign = align
        tr.append(cell)
      })
    })
    wrap.append(table)
    const cellAt = (row: number, column: number) =>
      wrap.querySelector<HTMLElement>(`[data-row="${row}"][data-column="${column}"]`) ?? undefined
    const place = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement) || target.dataset.row === undefined) return null
      return {
        cell: target,
        row: Number(target.dataset.row),
        column: Number(target.dataset.column)
      }
    }
    wrap.addEventListener('input', (event) => {
      const at = place(event.target)
      if (!at) return
      writeCell(view, view.posAtDOM(wrap), at.row, at.column, at.cell.textContent ?? '')
    })
    wrap.addEventListener('keydown', (event) => {
      const at = place(event.target)
      if (!at || event.isComposing) return
      const rows = wrap.querySelectorAll('tr').length
      const columns = grid.rows[0]?.length ?? 0
      const tableFrom = view.posAtDOM(wrap)
      const mod = event.metaKey || event.ctrlKey
      // The note's own history, so undo walks back cell edits with the rest of the note.
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) redo(view)
        else undo(view)
      } else if (mod && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        redo(view)
      } else if (event.key === 'Enter') {
        event.preventDefault()
        if (at.row + 1 < rows) focusCell(cellAt(at.row + 1, at.column))
        else addRow(view, tableFrom, rows, columns, at.column)
      } else if (event.key === 'Tab') {
        event.preventDefault()
        const step = event.shiftKey ? -1 : 1
        const index = at.row * columns + at.column + step
        if (index < 0) return
        if (index >= rows * columns) addRow(view, tableFrom, rows, columns, 0)
        else focusCell(cellAt(Math.floor(index / columns), index % columns))
      } else if (event.key === 'Escape') {
        event.preventDefault()
        const end = lineOfRow(view.state, tableFrom, rows - 1).to
        view.focus()
        // The line after the table, so the caret does not open its Markdown.
        view.dispatch({ selection: { anchor: Math.min(end + 1, view.state.doc.length) } })
      }
    })
    if (pendingFocus) {
      const wanted = pendingFocus
      requestAnimationFrame(() => {
        if (pendingFocus !== wanted || !wrap.isConnected) return
        if (view.posAtDOM(wrap) !== wanted.tableFrom) return
        pendingFocus = null
        focusCell(cellAt(wanted.row, wanted.column))
      })
    }
    return wrap
  }
  /** Keeps the table's DOM, and the caret in it, while its cells change but not its shape. */
  updateDOM(dom: HTMLElement) {
    const grid = gridOf(this.source)
    const cells = dom.querySelectorAll<HTMLElement>('[data-row]')
    const rows = dom.querySelectorAll('tr').length
    if (rows !== grid.rows.length || cells.length !== rows * (grid.rows[0]?.length ?? 0))
      return false
    for (const cell of cells) {
      const text = grid.rows[Number(cell.dataset.row)][Number(cell.dataset.column)]
      // The cell being typed in may hold edge spaces the Markdown trims; leave those be.
      if (
        cell.textContent === text ||
        (cell === document.activeElement && cell.textContent?.trim() === text)
      )
        continue
      cell.textContent = text
      if (cell === document.activeElement) focusCell(cell)
    }
    return true
  }
  ignoreEvent() {
    return true
  }
}
