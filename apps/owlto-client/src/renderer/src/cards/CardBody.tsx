import { code } from '@streamdown/code'
import { memo } from 'react'
import { Streamdown } from 'streamdown'
import { markdownLinkComponents } from '../app/MarkdownLink'
import { mermaidRenderer } from '../app/MermaidDiagram'
import { math } from '../app/markdown-math'
import { markdownRemarkPlugins } from '../files/remark-file-links'
import {
  NoteDirectiveContext,
  noteDirectiveRenderer,
  remarkNoteDirectives
} from './note-directives/remark-note-directives'

const plugins = { code, math, renderers: [mermaidRenderer, noteDirectiveRenderer] }
const remarkPlugins = [...markdownRemarkPlugins, remarkNoteDirectives]

/**
 * A card's Markdown, rendered. On tiles and boards it is read-only and clipped by CSS, so
 * note directives show as compact stand-ins rather than live pages.
 */
export const CardBody = memo(function CardBody({ body, noteId }: { body: string; noteId: string }) {
  return (
    <div className="owlto-markdown card-body">
      <NoteDirectiveContext.Provider value={{ noteId, live: false }}>
        <Streamdown
          plugins={plugins}
          controls={false}
          components={markdownLinkComponents}
          remarkPlugins={remarkPlugins}
        >
          {body}
        </Streamdown>
      </NoteDirectiveContext.Provider>
    </div>
  )
})
