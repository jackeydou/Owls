import { code } from '@streamdown/code'
import { memo } from 'react'
import { Streamdown } from 'streamdown'
import { markdownLinkComponents } from '../app/MarkdownLink'
import { markdownRemarkPlugins } from '../files/remark-file-links'
import { remarkLineBreaks } from './remark-line-breaks'
import './quotes.css'

const plugins = { code }
const remarkPlugins = [...markdownRemarkPlugins, remarkLineBreaks]

/**
 * A user's message in the thread, rendered as the Markdown it was typed in, the way the draft
 * showed it. Single line breaks stay line breaks, and quoted passages read as quotes.
 */
export const UserText = memo(function UserText({ text }: { text: string }) {
  return (
    <div className="owlto-user-message owlto-markdown markdown-body">
      <Streamdown
        plugins={plugins}
        controls={false}
        components={markdownLinkComponents}
        remarkPlugins={remarkPlugins}
      >
        {text}
      </Streamdown>
    </div>
  )
})
