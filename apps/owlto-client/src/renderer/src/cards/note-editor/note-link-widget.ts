import { syntaxTree } from '@codemirror/language'
import {
  type EditorState,
  type Extension,
  Prec,
  type Range,
  StateEffect,
  StateField
} from '@codemirror/state'
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate
} from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'
import { noteIdFromUrl, noteLinkMarkdown } from '@owlto/sdk/shared/note-links'
import { type NoteLinkTarget, openNoteLink } from '../note-links'
import { activeRanges, touches } from './live-preview'

/**
 * Links between notes in the note editor. `[Title](owlto://note/<id>)` reads as a link
 * to that note (muted when the note is gone) and `[[Title]]`, as Obsidian writes it, too;
 * Cmd-click (Ctrl-click off macOS) opens the note in the sidebar. Typing `[[` opens a
 * picker, drawn by React, that swaps the `[[…` for an id link to the note picked.
 */

/** Asks every note link to look again, after notes are added, renamed, or deleted. */
export const notesChanged = StateEffect.define<null>()

/** Whether a link target is a live note; the editor's host sets it. */
export type NoteExists = (target: NoteLinkTarget) => boolean

const ID_LINK = /\[((?:\\.|[^\]\\\n])*)\]\((owlto:\/\/note\/[^)\s]+)\)/g
const WIKI = /\[\[([^[\]|\n]+)(\|[^[\]\n]*)?\]\]/g

const inCode = (state: EditorState, pos: number) => {
  for (
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1);
    node;
    node = node.parent
  )
    if (/^(InlineCode|FencedCode|CodeBlock|CodeText)$/.test(node.name)) return true
  return false
}

const noteMark = (missing: boolean) =>
  Decoration.mark({
    class: missing ? 'cm-md-note-link cm-md-note-link-missing' : 'cm-md-note-link'
  })
const wikiMark = (missing: boolean) =>
  Decoration.mark({
    class: missing
      ? 'cm-md-link cm-md-note-link cm-md-note-link-missing'
      : 'cm-md-link cm-md-note-link'
  })
const hidden = Decoration.replace({})
const syntax = Decoration.mark({ class: 'cm-md-syntax' })

function decorations(view: EditorView, exists: NoteExists): DecorationSet {
  const { state } = view
  const ranges = activeRanges(state)
  const out: Range<Decoration>[] = []
  for (const { from, to } of view.visibleRanges) {
    const text = state.sliceDoc(from, to)
    for (const match of text.matchAll(ID_LINK)) {
      const start = from + match.index
      const id = noteIdFromUrl(match[2] ?? '')
      if (!id || inCode(state, start)) continue
      // The link text only: live preview already hides or dims the brackets and the URL.
      const textFrom = start + 1
      const textTo = textFrom + (match[1] ?? '').length
      if (textTo > textFrom) out.push(noteMark(!exists({ id })).range(textFrom, textTo))
    }
    for (const match of text.matchAll(WIKI)) {
      const start = from + match.index
      const end = start + match[0].length
      if (inCode(state, start)) continue
      const title = (match[1] ?? '').trim()
      const shown = match[2]
      const missing = !exists({ title })
      const revealed = touches(ranges, start, end)
      // `[[Title|text]]` shows its text; plain `[[Title]]` shows the title.
      const labelFrom = shown ? start + 2 + (match[1] ?? '').length + 1 : start + 2
      const labelTo = end - 2
      if (labelTo <= labelFrom) continue
      out.push((revealed ? syntax : hidden).range(start, labelFrom))
      out.push(wikiMark(missing).range(labelFrom, labelTo))
      out.push((revealed ? syntax : hidden).range(labelTo, end))
    }
  }
  return Decoration.set(out, true)
}

/** The note link at a position: an id link's URL or a `[[Title]]` around it. */
function noteLinkAt(state: EditorState, pos: number): NoteLinkTarget | null {
  if (inCode(state, pos)) return null
  const line = state.doc.lineAt(pos)
  const at = pos - line.from
  for (const match of line.text.matchAll(ID_LINK)) {
    if (at < match.index || at > match.index + match[0].length) continue
    const id = noteIdFromUrl(match[2] ?? '')
    return id ? { id } : null
  }
  for (const match of line.text.matchAll(WIKI)) {
    if (at < match.index || at > match.index + match[0].length) continue
    const title = (match[1] ?? '').trim()
    return title ? { title } : null
  }
  return null
}

const isMac = () => document.documentElement.dataset.platform === 'darwin'

/** The `[[…` being typed before the caret: where it starts and the text after `[[`. */
export type LinkQuery = { from: number; to: number; query: string }

const QUERY = /\[\[([^[\]|\n]{0,80})$/

/** Escape closes the picker for the `[[` it was open on. */
const dismissQuery = StateEffect.define<number>()

function currentQuery(state: EditorState): LinkQuery | null {
  const range = state.selection.main
  if (!range.empty || state.selection.ranges.length > 1) return null
  const line = state.doc.lineAt(range.head)
  const match = QUERY.exec(line.text.slice(0, range.head - line.from))
  if (!match) return null
  const from = range.head - match[0].length
  if (inCode(state, from)) return null
  return { from, to: range.head, query: match[1] ?? '' }
}

const queryField = StateField.define<{ query: LinkQuery | null; dismissed: number | null }>({
  create: (state) => ({ query: currentQuery(state), dismissed: null }),
  update: (value, tr) => {
    let dismissed = value.dismissed
    for (const effect of tr.effects) if (effect.is(dismissQuery)) dismissed = effect.value
    if (!tr.docChanged && !tr.selection && dismissed === value.dismissed) return value
    const query = currentQuery(tr.state)
    if (!query || query.from !== dismissed) dismissed = null
    return { query, dismissed }
  }
})

/** The open picker's query, or null when the picker should be closed. */
export function linkQuery(state: EditorState): LinkQuery | null {
  const value = state.field(queryField, false)
  if (!value?.query || value.query.from === value.dismissed) return null
  return value.query
}

/** Swaps the `[[…` being typed, and a `]]` right after it, for a link to a note. */
export function insertNoteLink(view: EditorView, note: { id: string; title: string }) {
  const query = linkQuery(view.state)
  if (!query) return
  const to = view.state.sliceDoc(query.to, query.to + 2) === ']]' ? query.to + 2 : query.to
  const insert = noteLinkMarkdown(note.id, note.title)
  view.dispatch({
    changes: { from: query.from, to, insert },
    selection: { anchor: query.from + insert.length },
    userEvent: 'input.complete'
  })
  view.focus()
}

/** Keys the picker takes while it is open; the host says what each does. */
export type PickerKeys = (key: 'up' | 'down' | 'pick') => boolean

export function noteLinks(exists: () => NoteExists, keys: () => PickerKeys): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        this.decorations = decorations(view, exists())
      }
      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.selectionSet ||
          update.focusChanged ||
          update.transactions.some((tr) => tr.effects.some((effect) => effect.is(notesChanged)))
        )
          this.decorations = decorations(update.view, exists())
      }
    },
    { decorations: (value) => value.decorations }
  )
  const whileOpen = (run: (view: EditorView) => boolean) => (view: EditorView) =>
    linkQuery(view.state) !== null && run(view)
  return [
    queryField,
    plugin,
    Prec.highest(
      keymap.of([
        { key: 'ArrowDown', run: whileOpen(() => keys()('down')) },
        { key: 'ArrowUp', run: whileOpen(() => keys()('up')) },
        { key: 'Enter', run: whileOpen(() => keys()('pick')) },
        { key: 'Tab', run: whileOpen(() => keys()('pick')) },
        {
          key: 'Escape',
          run: whileOpen((view) => {
            const query = linkQuery(view.state)
            if (query) view.dispatch({ effects: dismissQuery.of(query.from) })
            return true
          })
        }
      ])
    ),
    EditorView.domEventHandlers({
      mousedown: (event, view) => {
        if (!(isMac() ? event.metaKey : event.ctrlKey)) return false
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
        const target = pos === null ? null : noteLinkAt(view.state, pos)
        if (!target) return false
        event.preventDefault()
        openNoteLink(target)
        return true
      }
    })
  ]
}
