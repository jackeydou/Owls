import { IconButton } from '@renderer/components/ui/icon-button'
import { ChevronDownIcon, XIcon } from '@renderer/components/ui/icons'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DraftQuote } from './quotes'
import './quotes.css'

/** Tags shown before the rest fold behind "+N". */
const FOLDED_QUOTES = 3

/**
 * The quotes a draft carries, as tags above the editor; hovering one shows the whole passage.
 * Past `FOLDED_QUOTES` the rest fold behind a "+N" toggle, which opens them all in the row.
 */
export function DraftQuoteTags({
  quotes,
  onRemove
}: {
  quotes: DraftQuote[]
  onRemove: (quoteId: string) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  if (!quotes.length) return null
  const folds = quotes.length > FOLDED_QUOTES
  const shown = folds && !open ? quotes.slice(0, FOLDED_QUOTES) : quotes
  return (
    <ul className="router-draft-quotes" aria-label={t('quote.attached')}>
      {shown.map((quote) => (
        <li key={quote.id}>
          <Tooltip>
            <TooltipTrigger asChild>
              {/* biome-ignore lint/a11y/noNoninteractiveTabindex: focus reveals the whole quote in the tooltip. */}
              <span className="router-draft-quote-label" tabIndex={0}>
                <span>{quote.text}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent side="top" className="router-quote-tooltip">
              <blockquote>{quote.text}</blockquote>
              {quote.note ? <p>{quote.note}</p> : null}
            </TooltipContent>
          </Tooltip>
          <IconButton
            size="sm"
            label={t('quote.remove')}
            icon={<XIcon size={12} />}
            onClick={() => onRemove(quote.id)}
          />
        </li>
      ))}
      {folds ? (
        <li className="router-draft-quotes-more">
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? t('quote.fold') : t('quote.showAll', { count: quotes.length })}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? null : `+${quotes.length - FOLDED_QUOTES}`}
            <ChevronDownIcon size={13} />
          </button>
        </li>
      ) : null}
    </ul>
  )
}
