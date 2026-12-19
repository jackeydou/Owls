import type { Router } from '@owlto/sdk/shared/app'
import { IconButton } from '@renderer/components/ui/icon-button'
import { ArrowUpIcon, LoaderIcon, PlusIcon } from '@renderer/components/ui/icons'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { uiFailure } from '../app/failures'
import { useAppStore } from '../app/store'
import { useViewingRemote } from '../remote/viewing'
import { ChannelDevicePicker } from './ChannelDevicePicker'
import { DraftAttachmentChips, type DraftAttachments } from './DraftAttachments'
import { DraftQuoteTags } from './DraftQuotes'
import { useQuoteStore, useThreadQuotes } from './quotes'
import { DraftCards, DraftInput, MentionMenu, useRouterDraft } from './RouterDraft'
import { type ChannelTarget, sendToCopy } from './shared-channels'
import { useRouterStore } from './store'
import { AgentPicker } from './ThreadAgentBar'

/**
 * Single-thread mode's message box: pinned under the conversation instead of at its end,
 * with files on the left and, on the right, the coding agent and model new threads start
 * on, then Send. What the user writes goes to the inbox, where the message router places it.
 */
export function InboxComposer({
  inbox,
  draftKey,
  attachments,
  placeholder,
  targets = []
}: {
  inbox: Router
  /** The empty box's hint; the main conversation's by default. */
  placeholder?: string
  /** Where the unsent draft waits while the user is elsewhere. */
  draftKey: string
  /** Files for the message, dropped anywhere on the page, pasted, or picked here. */
  attachments: DraftAttachments
  /** A channel's devices to run the message on, the shown one first; empty outside channels. */
  targets?: ChannelTarget[]
}) {
  const { t } = useTranslation()
  // Messages run on the shown device unless the user picks another for this channel.
  const [chosenKey, setChosenKey] = useState<string | null>(null)
  const chosen =
    targets.find((target) => (target.owner ?? 'local') === chosenKey && target.online) ??
    targets[0] ??
    null
  const elsewhere = chosen && !chosen.viewed ? chosen : null
  const showThread = useAppStore((s) => s.showThread)
  const quotes = useThreadQuotes(inbox.id)
  const { remove: removeQuote, clear: clearQuotes } = useQuoteStore()
  const draft = useRouterDraft({
    projectId: null,
    router: inbox,
    onThread: showThread,
    attachments,
    draftKey,
    quotes: { items: quotes, clear: () => clearQuotes(inbox.id) },
    deliver: elsewhere
      ? async (text) => {
          try {
            await sendToCopy(elsewhere, inbox, text, t('channels.greeting'))
            return true
          } catch (error) {
            useRouterStore.setState({ error: uiFailure(error) })
            return false
          }
        }
      : undefined
  })
  const { editor } = draft
  // A new quote is something to write about: the caret moves here.
  const quoteCount = useRef(quotes.length)
  useEffect(() => {
    if (quotes.length > quoteCount.current) editor.commands.focus('end')
    quoteCount.current = quotes.length
  }, [quotes.length, editor])
  const picker = useRef<HTMLInputElement>(null)
  // Files and agents are this Mac's; another device's conversation takes its own defaults.
  const remote = useViewingRemote() || Boolean(elsewhere)
  const sendLabel = t('singleThread.send')
  return (
    <div className="inbox-composer">
      <MentionMenu
        options={draft.options}
        query={draft.query}
        highlight={draft.highlight}
        onPick={draft.pick}
      />
      <fieldset className="owlto-composer" aria-label={t('router.prompt')}>
        <DraftQuoteTags quotes={quotes} onRemove={(id) => removeQuote(inbox.id, id)} />
        <DraftAttachmentChips attachments={attachments} />
        <DraftCards cards={draft.cards} onRemove={draft.removeCard} />
        <DraftInput
          editor={draft.editor}
          empty={draft.empty}
          label={t('router.prompt')}
          placeholder={placeholder ?? t('singleThread.placeholder')}
        />
        {attachments.error ? (
          <p className="worker-composer-error" role="alert">
            {attachments.error}
          </p>
        ) : null}
        <div className="owlto-composer-toolbar">
          {targets.length > 1 && chosen ? (
            <ChannelDevicePicker
              targets={targets}
              chosen={chosen}
              onChoose={(target) => setChosenKey(target.owner ?? 'local')}
            />
          ) : null}
          {remote ? (
            <span />
          ) : (
            <>
              <IconButton
                size="sm"
                className="inbox-composer-attach"
                label={t('workerComposer.attach')}
                tooltip={t('workerComposer.attach')}
                icon={<PlusIcon size={18} />}
                onClick={() => picker.current?.click()}
              />
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                tabIndex={-1}
                onChange={(event) => {
                  attachments.add([...(event.target.files ?? [])])
                  // The same file can be picked again after it was removed.
                  event.target.value = ''
                  editor.commands.focus()
                }}
              />
            </>
          )}
          <div className="inbox-composer-tools">
            {remote ? null : <AgentPicker />}
            <IconButton
              variant="default"
              className="owlto-send"
              label={sendLabel}
              tooltip={sendLabel}
              icon={
                draft.sending || attachments.staging ? (
                  <LoaderIcon size={18} className="animate-spin" />
                ) : (
                  <ArrowUpIcon size={19} />
                )
              }
              disabled={!draft.canSend}
              onClick={() => void draft.submit()}
            />
          </div>
        </div>
      </fieldset>
    </div>
  )
}
