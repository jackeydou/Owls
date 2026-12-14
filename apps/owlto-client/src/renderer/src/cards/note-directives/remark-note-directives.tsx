import { createContext, useContext } from 'react'
import type { CustomRenderer, CustomRendererProps } from 'streamdown'
import {
  directiveAppId,
  MESSAGE_DIRECTIVE_NAMES,
  NOTE_DIRECTIVE_NAMES,
  type NoteDirectiveName,
  parseNoteDirective
} from '../../../../shared/note-directives'
import { MiniappCard } from '../../miniapps/MiniappCard'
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
 * A remark transform: a top-level paragraph that is exactly one directive line of a name in
 * `names`, as written in the source (read by position, so emphasis or escapes inside
 * attributes cannot alter it), becomes a directive code block. Everything else stays as it was.
 */
function directivesTransform(names: readonly NoteDirectiveName[]) {
  return (tree: MarkdownNode, file: { value?: unknown }) => {
    const source = typeof file.value === 'string' ? file.value : String(file.value ?? '')
    for (const [index, node] of (tree.children ?? []).entries()) {
      if (node.type !== 'paragraph') continue
      const start = node.position?.start?.offset
      const end = node.position?.end?.offset
      if (start === undefined || end === undefined) continue
      const line = source.slice(start, end)
      if (line.includes('\n')) continue
      const directive = parseNoteDirective(line)
      if (!directive || !names.includes(directive.name)) continue
      tree.children?.splice(index, 1, {
        type: 'code',
        lang: DIRECTIVE_LANGUAGE,
        value: line,
        position: node.position
      })
    }
  }
}

/** The remark plugin for notes: every directive Owlto draws. */
export function remarkNoteDirectives() {
  return directivesTransform(NOTE_DIRECTIVE_NAMES)
}

/** The remark plugin for Router and worker messages: only directives that need no files. */
export function remarkMessageDirectives() {
  return directivesTransform(MESSAGE_DIRECTIVE_NAMES)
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

/** Draws a message's directives: an `::app` line as the app's card. */
function MessageDirectiveRenderer({ code }: CustomRendererProps) {
  const directive = parseNoteDirective(code.trim())
  if (directive?.name !== 'app') return <p>{code}</p>
  return <MiniappCard appId={directiveAppId(directive)} title={directive.attrs.title} interactive />
}

export const messageDirectiveRenderer: CustomRenderer = {
  language: DIRECTIVE_LANGUAGE,
  component: MessageDirectiveRenderer
}
