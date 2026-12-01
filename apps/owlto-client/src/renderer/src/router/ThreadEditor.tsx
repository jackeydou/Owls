import { Button } from '@renderer/components/ui/button'
import { LoaderIcon } from '@renderer/components/ui/icons'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Router } from '../../../shared/app'
import { useAppStore } from '../app/store'
import { DraftAttachmentChips, type DraftAttachments } from './DraftAttachments'
import { DraftQuoteTags } from './DraftQuotes'
import { useQuoteStore, useThreadQuotes } from './quotes'
import {
  DraftAgent,
  DraftCards,
  DraftInput,
  DraftTarget,
  MentionMenu,
  useRouterDraft
} from './RouterDraft'
import { ThreadRow } from './ThreadRow'

const isCommandEnter = (event: KeyboardEvent) =>
  event.key === 'Enter' && (event.metaKey || event.ctrlKey)

/**
 * Where the user writes next: the thread's last line, not a box under it. Enter
 * is a new line, as in any editor; Command-Enter sends. A new thread has no
 * project until its message names one with `@`; until then its tasks run in the
 * workspace folder unless the Router names a project.
 */
export function ThreadEditor({
  router,
  draftKey,
  attachments
}: {
  router: Router | undefined
  /** Where the unsent draft waits while the user is elsewhere. */
  draftKey: string
  /** Files for the message, dropped anywhere on the page or pasted here. */
  attachments: DraftAttachments
}) {
  const { t } = useTranslation()
  const hasProjects = useAppStore((s) => s.projects.length > 0)
  const showThread = useAppStore((s) => s.showThread)
  const quotes = useThreadQuotes(router?.id)
  const { remove: removeQuote, clear: clearQuotes } = useQuoteStore()
  const routerId = router?.id
  const draft = useRouterDraft({
    projectId: null,
    router,
    isSendKey: isCommandEnter,
    onThread: showThread,
    attachments,
    draftKey,
    quotes: routerId
      ? {
          items: quotes,
          clear: () => clearQuotes(routerId),
          removeLast: () => {
            const last = quotes.at(-1)
            if (last) removeQuote(routerId, last.id)
          }
        }
      : undefined
  })
  const { sending, addressed, editor } = draft
  // A new quote is something to write about: the caret moves here, bringing the editor into view.
  const quoteCount = useRef(quotes.length)
  useEffect(() => {
    if (quotes.length > quoteCount.current) editor.commands.focus('end')
    quoteCount.current = quotes.length
  }, [quotes.length, editor])
  const blank = draft.empty && !attachments.files.length && !quotes.length
  return (
    <ThreadRow speaker="user">
      <div className="router-editor">
        {addressed ? <DraftTarget worker={addressed} onClear={draft.clearMention} /> : null}
        {draft.agent ? <DraftAgent agent={draft.agent} onClear={draft.clearAgent} /> : null}
        <DraftQuoteTags quotes={quotes} onRemove={(id) => routerId && removeQuote(routerId, id)} />
        <DraftAttachmentChips attachments={attachments} size="preview" />
        <DraftCards cards={draft.cards} onRemove={draft.removeCard} />
        <DraftInput
          editor={draft.editor}
          empty={draft.empty}
          label={t(addressed ? 'router.promptWorker' : 'router.prompt')}
          placeholder={
            hasProjects ? t(router ? 'thread.hint' : 'thread.hintNew') : t('router.prompt')
          }
        />
        {attachments.error ? (
          <p className="router-editor-error" role="alert">
            {attachments.error}
          </p>
        ) : null}
        <MentionMenu
          options={draft.options}
          query={draft.query}
          highlight={draft.highlight}
          onPick={draft.pick}
        />
        <div className="router-editor-foot">
          {!blank ? (
            <Button
              size="sm"
              variant="ghost"
              className="router-editor-send"
              disabled={!draft.canSend}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => void draft.submit()}
            >
              {sending || attachments.staging ? (
                <LoaderIcon size={15} className="animate-spin" />
              ) : null}
              {t(addressed ? 'router.sendWorker' : 'router.send')}
              <kbd>⌘ ↵</kbd>
            </Button>
          ) : null}
        </div>
      </div>
    </ThreadRow>
  )
}
