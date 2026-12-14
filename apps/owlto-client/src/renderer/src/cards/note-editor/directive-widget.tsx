import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import {
  type EditorState,
  type Extension,
  Facet,
  RangeSetBuilder,
  StateField
} from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import { createRoot, type Root } from 'react-dom/client'
import { type NoteDirective, parseNoteDirective } from '../../../../shared/note-directives'
import { NoteDirectiveBlock } from '../note-directives/NoteDirectiveBlock'
import { activeRanges, setFocused, touches } from './live-preview'

/** The note the editor shows, for directives that load its files; null before it is saved. */
export const noteDirectiveNote = Facet.define<string | null, string | null>({
  combine: (values) => values.at(-1) ?? null
})

/**
 * A directive line drawn as its block. Like a table, it shows its Markdown while the caret is
 * on the line; the pencil button puts the caret there.
 */
class DirectiveWidget extends WidgetType {
  private root: Root | null = null
  constructor(
    readonly source: string,
    readonly directive: NoteDirective,
    readonly noteId: string | null
  ) {
    super()
  }
  eq(other: DirectiveWidget): boolean {
    return other.source === this.source && other.noteId === this.noteId
  }
  toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement('div')
    dom.className = 'cm-md-directive'
    this.root = createRoot(dom)
    this.root.render(
      <NoteDirectiveBlock
        directive={this.directive}
        noteId={this.noteId}
        live
        onEditSource={() => {
          const at = view.posAtDOM(dom)
          view.focus()
          view.dispatch({ selection: { anchor: at }, scrollIntoView: true })
        }}
      />
    )
    return dom
  }
  get estimatedHeight(): number {
    // An app is a one-row card; a page starts at its frame height.
    return this.directive.name === 'app' ? 64 : 360
  }
  // The block handles its own clicks; a click must not move the caret into the line.
  ignoreEvent(): boolean {
    return true
  }
  destroy(): void {
    const root = this.root
    this.root = null
    // React must not unmount during CodeMirror's own DOM update.
    queueMicrotask(() => root?.unmount())
  }
}

function directiveDecorations(state: EditorState): DecorationSet {
  const ranges = activeRanges(state)
  const noteId = state.facet(noteDirectiveNote)
  const builder = new RangeSetBuilder<Decoration>()
  const tree = ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state)
  tree.iterate({
    enter: (ref) => {
      if (ref.name === 'Document') return true
      // Only top-level paragraphs: a directive in a list, quote, or code block stays text.
      if (ref.name !== 'Paragraph') return false
      const line = state.doc.lineAt(ref.from)
      if (ref.to > line.to || touches(ranges, line.from, line.to)) return false
      const directive = parseNoteDirective(line.text)
      if (directive)
        builder.add(
          line.from,
          line.to,
          Decoration.replace({
            widget: new DirectiveWidget(line.text, directive, noteId),
            block: true
          })
        )
      return false
    }
  })
  return builder.finish()
}

const directiveField = StateField.define<DecorationSet>({
  create: directiveDecorations,
  update: (value, tr) =>
    tr.docChanged ||
    tr.selection ||
    tr.effects.some((effect) => effect.is(setFocused)) ||
    tr.startState.facet(noteDirectiveNote) !== tr.state.facet(noteDirectiveNote)
      ? directiveDecorations(tr.state)
      : value,
  provide: (field) => EditorView.decorations.from(field)
})

/** Draws note directives (`::html{src=…}`, `::app{id=…}`) in the note editor. */
export const noteDirectivePreview: Extension = directiveField
