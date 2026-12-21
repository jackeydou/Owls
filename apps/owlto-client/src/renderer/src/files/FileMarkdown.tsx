import { frontmatterAsCode } from '@owlto/sdk/shared/file-preview'
import { code } from '@streamdown/code'
import { Streamdown } from 'streamdown'
import { markdownLinkComponents } from '../app/MarkdownLink'
import { mermaidRenderer } from '../app/MermaidDiagram'
import { math } from '../app/markdown-math'
import { FileBaseContext } from './FileLink'
import { markdownRemarkPlugins } from './remark-file-links'
import './files.css'

const plugins = { code, math, renderers: [mermaidRenderer] }

/**
 * A Markdown file rendered as the file viewer shows it: frontmatter as a YAML block, and
 * relative links looked up beside the file at `path`.
 */
export function FileMarkdown({ text, path }: { text: string; path: string }) {
  return (
    <FileBaseContext.Provider value={{ kind: 'file', path }}>
      <div className="owlto-markdown markdown-body file-viewer-markdown">
        <Streamdown
          plugins={plugins}
          controls={false}
          components={markdownLinkComponents}
          remarkPlugins={markdownRemarkPlugins}
        >
          {frontmatterAsCode(text)}
        </Streamdown>
      </div>
    </FileBaseContext.Provider>
  )
}
