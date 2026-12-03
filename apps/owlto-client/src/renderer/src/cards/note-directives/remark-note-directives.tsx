import { createContext, useContext } from 'react'
import type { CustomRenderer, CustomRendererProps } from 'streamdown'
import { parseNoteDirective } from '../../../../shared/note-directives'
import { NoteDirectiveBlock } from './NoteDirectiveBlock'

/**
 * A directive line leaves the Markdown tree as a code block of this language, so Streamdown's
 * custom renderers draw it like a Mermaid fence and its HTML hardening never sees it.
 */
const DIRECTIVE_LANGUAGE = 'owlto-note-directive'

type Position = { start?: { offset?: number }; end?: { offset?: number } }
type MarkdownNode = {
  type: string
  value?: string
  lang?: string | null
  children?: MarkdownNode[]
  position?: Position
}

/**
 * The remark plugin: a top-level paragraph that is exactly one directive line, as written in
 * the source (read by position, so emphasis or escapes inside attributes cannot alter it),
 * becomes a directive code block. Everything else stays as it was.
 */
export function remarkNoteDirectives() {
  return (tree: MarkdownNode, file: { value?: unknown }) => {
    const source = typeof file.value === 'string' ? file.value : String(file.value ?? '')
    for (const [index, node] of (tree.children ?? []).entries()) {
      if (node.type !== 'paragraph') continue
      const start = node.position?.start?.offset
      const end = node.position?.end?.offset
      if (start === undefined || end === undefined) continue
      const line = source.slice(start, end)
      if (line.includes('\n') || !parseNoteDirective(line)) continue
      tree.children?.splice(index, 1, {
        type: 'code',
        lang: DIRECTIVE_LANGUAGE,
        value: line,
        position: node.position
      })
    }
  }
}

/** The note a rendered body belongs to, for directives that load its files. */
export const NoteDirectiveContext = createContext<{
  noteId: string | null
  live: boolean
}>({ noteId: null, live: false })

function DirectiveRenderer({ code }: CustomRendererProps) {
  const note = useContext(NoteDirectiveContext)
  const directive = parseNoteDirective(code.trim())
  if (!directive) return <p>{code}</p>
  return <NoteDirectiveBlock directive={directive} {...note} />
}

export const noteDirectiveRenderer: CustomRenderer = {
  language: DIRECTIVE_LANGUAGE,
  component: DirectiveRenderer
}
