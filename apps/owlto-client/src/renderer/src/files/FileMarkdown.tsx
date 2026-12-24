import { type FileBase, frontmatterAsCode, nestedFileBase } from '@owlto/sdk/shared/file-preview'
import { code } from '@streamdown/code'
import { useMemo } from 'react'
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
 * relative links looked up beside the file at `path`, then where it was opened from, such
 * as the worker whose report names repository paths.
 */
export function FileMarkdown({
  text,
  path,
  opener = { kind: 'none' }
}: {
  text: string
  path: string
  opener?: FileBase
}) {
  const base = useMemo(() => nestedFileBase(path, opener), [path, opener])
  return (
    <FileBaseContext.Provider value={base}>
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
