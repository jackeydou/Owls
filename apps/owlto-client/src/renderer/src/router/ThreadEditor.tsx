import type { Router } from '@owlto/sdk/shared/app'
import { Button } from '@renderer/components/ui/button'
import { LoaderIcon } from '@renderer/components/ui/icons'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { DraftAttachmentChips, type DraftAttachments } from './DraftAttachments'
import { DraftQuoteTags } from './DraftQuotes'
import { useQuoteStore, useThreadQuotes } from './quotes'
import { DraftCards, DraftInput, MentionMenu, useRouterDraft } from './RouterDraft'
import { ThreadRow } from './ThreadRow'

/**
 * Where the user writes next: the thread's last line, not a box under it. The send
 * key is the user's pick in Settings → General; the other Enter starts a new line. A new thread has no
 * project until its message names one with `@`; until then its tasks run in the
 * workspace folder unless the Router names a project.
 */
export function ThreadEditor({
  router,
  draftKey,
  showSendWhenEmpty,
  attachments
}: {
  router: Router | undefined
  showSendWhenEmpty: boolean
  /** Where the unsent draft waits while the user is elsewhere. */
  draftKey: string
  /** Files for the message, dropped anywhere on the page or pasted here. */
  attachments: DraftAttachments
}) {
  const { t } = useTranslation()
  const hasProjects = useAppStore((s) => s.projects.length > 0)
  const notesOn = useAppStore((s) => s.settings.features.notes)
  const sendKey = useAppStore((s) => s.settings.sendKey)
  const showThread = useAppStore((s) => s.showThread)
  const quotes = useThreadQuotes(router?.id)
  const { remove: removeQuote, clear: clearQuotes } = useQuoteStore()
  const routerId = router?.id
  const draft = useRouterDraft({
    projectId: null,
    router,
    onThread: showThread,
    attachments,
    draftKey,
    quotes: routerId
      ? {
          items: quotes,
          clear: () => clearQuotes(routerId)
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
        <DraftQuoteTags quotes={quotes} onRemove={(id) => routerId && removeQuote(routerId, id)} />
        <DraftAttachmentChips attachments={attachments} size="preview" />
        <DraftCards cards={draft.cards} onRemove={draft.removeCard} />
        <DraftInput
          editor={draft.editor}
          empty={draft.empty}
          label={t(addressed ? 'router.promptWorker' : 'router.prompt')}
          placeholder={
            hasProjects
              ? t(`${router ? 'thread.hint' : 'thread.hintNew'}${notesOn ? '' : 'NoNotes'}`)
              : t('router.prompt')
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
          {!blank || showSendWhenEmpty ? (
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
              <kbd>{sendKey === 'mod-enter' ? '⌘ ↵' : '↵'}</kbd>
            </Button>
          ) : null}
        </div>
      </div>
    </ThreadRow>
  )
}
