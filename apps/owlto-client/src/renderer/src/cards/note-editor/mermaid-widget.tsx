import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { type EditorState, type Extension, RangeSetBuilder, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import type { ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MermaidBlock } from '../../app/MermaidDiagram'
import { activeRanges, setFocused, touches } from './live-preview'

/** Shared CodeMirror block widget that mounts a React element and focuses source on edit. */
export abstract class ReactBlockWidget extends WidgetType {
  private root: Root | null = null
  constructor(private readonly className: string) {
    super()
  }
  protected abstract renderBlock(onEditSource: () => void): ReactNode
  toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement('div')
    dom.className = this.className
    this.root = createRoot(dom)
    this.root.render(
      this.renderBlock(() => {
        const at = view.posAtDOM(dom)
        view.focus()
        view.dispatch({ selection: { anchor: at }, scrollIntoView: true })
      })
    )
    return dom
  }
  // Interactive blocks handle their own clicks without moving the editor caret.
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

/**
 * A closed ```mermaid fence drawn as its diagram, the same way a reply draws it. Like a
 * directive, it shows its Markdown while the caret is in the fence; the pencil button puts
 * the caret there.
 */
class MermaidWidget extends ReactBlockWidget {
  constructor(readonly code: string) {
    super('cm-md-mermaid')
  }
  eq(other: MermaidWidget): boolean {
    return other.code === this.code
  }
  protected renderBlock(onEditSource: () => void): ReactNode {
    return <MermaidBlock code={this.code} onEditSource={onEditSource} />
  }
  get estimatedHeight(): number {
    return 240
  }
}

const isMermaidInfo = (info: string) => info.trim().split(/\s+/)[0]?.toLowerCase() === 'mermaid'

function mermaidDecorations(state: EditorState): DecorationSet {
  const ranges = activeRanges(state)
  const builder = new RangeSetBuilder<Decoration>()
  const tree = ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state)
  tree.iterate({
    enter: (ref) => {
      if (ref.name === 'Document') return true
      // Only top-level fences: one in a list or quote keeps its prefix, so it stays text.
      if (ref.name !== 'FencedCode') return false
      const node = ref.node
      const info = node.getChild('CodeInfo')
      // An unclosed fence runs to the end of the note while it is typed; it stays text.
      if (!info || node.getChildren('CodeMark').length < 2) return false
      if (!isMermaidInfo(state.sliceDoc(info.from, info.to))) return false
      const from = state.doc.lineAt(ref.from).from
      const to = state.doc.lineAt(ref.to).to
      if (touches(ranges, from, to)) return false
      const text = node.getChild('CodeText')
      const code = text ? state.sliceDoc(text.from, text.to).trim() : ''
      if (!code) return false
      builder.add(from, to, Decoration.replace({ widget: new MermaidWidget(code), block: true }))
      return false
    }
  })
  return builder.finish()
}

const mermaidField = StateField.define<DecorationSet>({
  create: mermaidDecorations,
  update: (value, tr) =>
    tr.docChanged || tr.selection || tr.effects.some((effect) => effect.is(setFocused))
      ? mermaidDecorations(tr.state)
      : value,
  provide: (field) => EditorView.decorations.from(field)
})

/** Draws ```mermaid fences in the note editor. */
export const mermaidPreview: Extension = mermaidField
