import { noteLinkUrl } from '@owlto/sdk/shared/note-links'
import { CardsIcon } from '@renderer/components/ui/icons'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import type { MouseEvent, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { openNoteLink } from './note-links'
import { useCardsStore } from './store'

/**
 * A Markdown link to another note, `[Title](owlto://note/<id>)`, in a message or a note
 * tile. A click opens the note in the right sidebar. A link to a note that is gone, or
 * with Notes off, reads as muted text and does nothing.
 */
export function NoteLink({ noteId, children }: { noteId: string; children: ReactNode }) {
  const { t } = useTranslation()
  const notesOn = useAppStore((s) => s.settings.features.notes)
  const live = useCardsStore((s) => s.cards.some((card) => card.id === noteId))
  if (!notesOn) return <span className="owlto-markdown-link-text">{children}</span>
  if (!live)
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="owlto-note-link" data-missing>
            {children}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top">{t('cards.linkMissing')}</TooltipContent>
      </Tooltip>
    )
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    // A link inside a note tile opens the linked note, not the tile's own.
    event.stopPropagation()
    openNoteLink({ id: noteId })
  }
  return (
    <a
      href={noteLinkUrl(noteId)}
      className="owlto-markdown-link owlto-note-link"
      data-owlto-note-link="true"
      onClick={onClick}
    >
      <CardsIcon size={14} className="owlto-note-link-icon" aria-hidden />
      {children}
    </a>
  )
}
