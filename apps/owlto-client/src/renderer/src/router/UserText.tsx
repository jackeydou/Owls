import type { MentionChip } from '@owlto/sdk/shared/mentions'
import { code } from '@streamdown/code'
import { type ComponentProps, memo, useMemo } from 'react'
import { Streamdown } from 'streamdown'
import { MarkdownLink, markdownLinkComponents } from '../app/MarkdownLink'
import { mermaidRenderer } from '../app/MermaidDiagram'
import { math } from '../app/markdown-math'
import { markdownRemarkPlugins } from '../files/remark-file-links'
import { SentMentionChip } from './MentionChip'
import { remarkLineBreaks } from './remark-line-breaks'
import { remarkLiteralHtml } from './remark-literal-html'
import { mentionHrefIndex, remarkMentions } from './remark-mentions'
import './quotes.css'

const plugins = { code, math, renderers: [mermaidRenderer] }
const remarkPlugins = [...markdownRemarkPlugins, remarkLiteralHtml, remarkLineBreaks]
const NO_CHIPS: MentionChip[] = []

/**
 * A user's message in the thread, rendered as the Markdown it was typed in, the way the draft
 * showed it. Single line breaks stay line breaks, raw HTML shows as the text typed, quoted
 * passages read as quotes, and each `@` chip shows where it was typed, with its own icon.
 */
export const UserText = memo(function UserText({
  text,
  chips = NO_CHIPS
}: {
  text: string
  chips?: MentionChip[]
}) {
  const { withChips, components } = useMemo(() => {
    if (!chips.length) return { withChips: remarkPlugins, components: markdownLinkComponents }
    function Link(props: ComponentProps<'a'>) {
      const index = mentionHrefIndex(props.href ?? '')
      const chip = index === null ? undefined : chips[index]
      return chip ? <SentMentionChip chip={chip} /> : <MarkdownLink {...props} />
    }
    return {
      withChips: [...remarkPlugins, remarkMentions(chips)],
      components: { ...markdownLinkComponents, a: Link }
    }
  }, [chips])
  return (
    <div className="owlto-user-message owlto-markdown markdown-body">
      <Streamdown
        plugins={plugins}
        controls={false}
        components={components}
        remarkPlugins={withChips}
      >
        {text}
      </Streamdown>
    </div>
  )
})
