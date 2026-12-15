import { pickedAgents } from '@owlto/sdk/shared/agents'
import type { Router, SessionItem } from '@owlto/sdk/shared/app'
import type { CardRef } from '@owlto/sdk/shared/cards'
import type { FileBase } from '@owlto/sdk/shared/file-preview'
import { ActionButton } from '@renderer/components/ui/action-button'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  AlertCircleIcon,
  AutomationIcon,
  ForwardIcon,
  GitPullRequestIcon,
  LoaderIcon,
  StopIcon
} from '@renderer/components/ui/icons'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ConversationItem } from '../app/Conversation'
import { failureMessage } from '../app/failures'
import { OwlAvatar } from '../app/OwlAvatar'
import { useAppStore } from '../app/store'
import { WorkingDots } from '../app/WorkingDots'
import { MessageCards, SaveCardAction } from '../cards/CardActions'
import { FileBaseContext } from '../files/FileLink'
import { useDreaming, useDreamingStore, useDreamLocked } from '../memory/dreaming'
import { runReason } from '../memory/SettingsMemory'
import { useViewingRemote } from '../remote/viewing'
import { DispatchGroup } from './DispatchGroup'
import { MessageAttachments } from './DraftAttachments'
import { HandoffMessage } from './HandoffMessage'
import { PeerMessage } from './PeerMessage'
import { isSetupFailure } from './RouterSetup'
import { SelectionActions } from './SelectionActions'
import { useRouterStore } from './store'
import { ThreadRow, ThreadTurn } from './ThreadRow'
import { UserText } from './UserText'
import { RouterIdContext, WorkerLink, workerMarkdown } from './WorkerLink'

type Entry = { id: string; item: SessionItem } | { id: string; workerIds: string[] }

/** Hides tool calls and folds the worker items between them into one dispatch group. */
function entriesOf(items: SessionItem[]): Entry[] {
  const entries: Entry[] = []
  for (const item of items) {
    if (item.kind === 'tool') continue
    const last = entries.at(-1)
    if (item.kind !== 'worker') entries.push({ id: item.id, item })
    else if (!item.workerId) continue
    else if (last && 'workerIds' in last) last.workerIds.push(item.workerId)
    else entries.push({ id: item.id, workerIds: [item.workerId] })
  }
  return entries
}
/** Runs of entries by the same speaker; a turn shows one avatar for all its rows. */
function turnsOf(entries: Entry[]): Entry[][] {
  const turns: Entry[][] = []
  for (const entry of entries) {
    const turn = turns.at(-1)
    if (turn && speakerOf(turn[0]) === speakerOf(entry)) turn.push(entry)
    else turns.push([entry])
  }
  return turns
}
const speakerOf = (entry: Entry) =>
  'item' in entry && (entry.item.kind === 'user' || entry.item.kind === 'forward')
    ? 'user'
    : 'router'
const canForward = (item: SessionItem) =>
  ['user', 'assistant', 'forward'].includes(item.kind) &&
  item.status !== 'running' &&
  Boolean(item.text)

/** Content brought from another thread: the user's note, then the frozen copy. */
function ForwardedMessage({ item }: { item: SessionItem }) {
  const { t } = useTranslation()
  const showThread = useAppStore((s) => s.showThread)
  const origin = item.forward
  return (
    <>
      {item.detail ? <div className="owlto-user-message">{item.detail}</div> : null}
      <blockquote className="router-forwarded">
        <button
          type="button"
          disabled={!origin}
          onClick={() => origin && showThread(origin.routerId)}
        >
          <ForwardIcon size={14} aria-hidden />
          {t('forward.from', { title: origin?.title ?? t('thread.untitled') })}
        </button>
        <p>{item.text}</p>
        {origin?.branch ? <code>{origin.branch}</code> : null}
      </blockquote>
    </>
  )
}
function ForwardAction({ item, router }: { item: SessionItem; router: Router }) {
  const { t } = useTranslation()
  const startForward = useRouterStore((s) => s.startForward)
  if (useViewingRemote()) return null
  return (
    <IconButton
      size="sm"
      label={t('forward.action')}
      tooltip={t('forward.action')}
      icon={<ForwardIcon size={15} />}
      onClick={() =>
        startForward({
          source: { kind: 'item', routerId: router.id, itemId: item.id },
          preview: item.text,
          projectId: router.projectId
        })
      }
    />
  )
}

/** A scheduled run: the automation's label, then the instructions it sent. */
function AutomationRun({ item }: { item: SessionItem }) {
  const { t } = useTranslation()
  const worker = useRouterStore((s) => s.workers.find((w) => w.id === item.workerId))
  return (
    <>
      <div className="router-automation-run">
        <AutomationIcon size={14} />
        <span>{t('automations.runLabel', { name: item.automation?.name ?? '' })}</span>
        {worker ? (
          <>
            <span>·</span>
            <span>{t('router.directedTo')}</span>
            <WorkerLink worker={worker} />
          </>
        ) : null}
      </div>
      <div className="owlto-user-message">{item.text}</div>
    </>
  )
}
/** GitHub activity on a worker's pull request: the pull request, who acts, then what changed. */
function GitHubActivity({ item }: { item: SessionItem }) {
  const { t } = useTranslation()
  const worker = useRouterStore((s) => s.workers.find((w) => w.id === item.workerId))
  return (
    <>
      <div className="router-automation-run">
        <GitPullRequestIcon size={14} />
        <span>{t('automations.githubLabel')}</span>
        <a href={item.github?.url} target="_blank" rel="noreferrer">
          {item.github?.label}
        </a>
        {worker ? (
          <>
            <span>·</span>
            <span>{t('router.directedTo')}</span>
            <WorkerLink worker={worker} />
          </>
        ) : null}
      </div>
      <div className="router-github-activity">{item.text}</div>
    </>
  )
}
function DirectedMessage({ item }: { item: SessionItem }) {
  const { t } = useTranslation()
  const worker = useRouterStore((s) => s.workers.find((w) => w.id === item.workerId))
  return (
    <>
      {worker ? (
        <div className="router-directed">
          <span>{t('router.directedTo')}</span>
          <WorkerLink worker={worker} />
        </div>
      ) : null}
      {item.attachments?.length ? (
        <MessageAttachments attachments={item.attachments} size="preview" />
      ) : null}
      {item.text ? <UserText text={item.text} chips={item.chips} /> : null}
    </>
  )
}
/**
 * A message from before chips were kept, whose workers must run on an agent the user picked:
 * those agents above the message. Newer messages show each agent as a chip where it was typed.
 */
function PickedAgentMessage({ item }: { item: SessionItem }) {
  const { t } = useTranslation()
  const agents = pickedAgents(item)
  if (!agents.length) return null
  return (
    <>
      <div className="router-directed router-directed-agent">
        {agents.map((agent) => (
          <OwlAvatar key={agent} speaker={agent} />
        ))}
        <span>
          {t('router.pickedAgent', {
            agent: agents.map((agent) => t(`agent.${agent}`)).join(t('router.agentSeparator'))
          })}
        </span>
      </div>
      <UserMessage item={item} />
    </>
  )
}
/** The notes a message carried that its text does not already show as chips. */
function attachedCards(item: SessionItem): CardRef[] {
  const inline = new Set(item.chips?.flatMap((chip) => (chip.kind === 'card' ? [chip.id] : [])))
  return (item.cards ?? []).filter((card) => !inline.has(card.id))
}
/** A message to the Router with files: the files above the text, as in the editor. */
function UserMessage({ item }: { item: SessionItem }) {
  return (
    <>
      <MessageAttachments attachments={item.attachments ?? []} size="preview" />
      {item.text ? <UserText text={item.text} chips={item.chips} /> : null}
    </>
  )
}
/** Room left above the editor when it is scrolled to the top. */
const TAIL_GAP = 16
/** How close to the natural end still counts as following the thread. */
const FOLLOW_SLACK = 120

/**
 * The spacer below the thread is sized so the editor's top can reach the top of the view,
 * pushing the history out of sight. The "natural end" is the scroll position where the
 * editor's bottom meets the view's bottom; anything past it is spacer.
 */
function naturalEnd(scroller: HTMLElement, spacer: HTMLElement) {
  return Math.max(0, scroller.scrollHeight - scroller.clientHeight - spacer.offsetHeight)
}
function sizeSpacer(scroller: HTMLElement, content: HTMLElement, spacer: HTMLElement) {
  const editor = content.querySelector<HTMLElement>('.router-editor')
  if (!editor) {
    spacer.style.height = '0px'
    return
  }
  const below = content.getBoundingClientRect().bottom - editor.getBoundingClientRect().top
  spacer.style.height = `${Math.max(0, Math.round(scroller.clientHeight - below - TAIL_GAP))}px`
}

/** A focused editor under the rest; a click on the page's blank space lands there. */
function focusEditor(scroller: HTMLElement) {
  if (!window.getSelection()?.isCollapsed) return
  scroller
    .querySelector<HTMLElement>('.router-editor .router-draft-input')
    ?.focus({ preventScroll: true })
}
export function RouterTimeline({
  router,
  editor
}: {
  /** Undefined for a new thread: the editor still works, and creates it on the first send. */
  router: Router | undefined
  /** The thread's end: whatever is pending, then the line being written. */
  editor: ReactNode
}) {
  const { t } = useTranslation()
  const resolveBatch = useRouterStore((s) => s.resolveBatch)
  const interrupt = useRouterStore((s) => s.interrupt)
  const threadItems = useRouterStore((s) => (router ? s.items[router.id] : undefined))
  const loaded = useRouterStore((s) => (router ? s.itemsLoaded[router.id] : true))
  const entries = useMemo(
    () => entriesOf((threadItems ?? []).map((entry) => entry.item)),
    [threadItems]
  )
  const turns = useMemo(() => turnsOf(entries), [entries])
  const itemOf = useCallback(
    (entryId: string) => {
      const entry = entries.find((e) => e.id === entryId)
      return entry && 'item' in entry && canForward(entry.item) ? entry.item : null
    },
    [entries]
  )
  const scroll = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const spacer = useRef<HTMLDivElement>(null)
  const nearBottom = useRef(true)
  /** Set while a smooth scroll to a just-sent message runs, so following does not cut it off. */
  const pinning = useRef(false)
  const running = router?.status === 'running'
  const dreaming = useDreaming(router?.id)
  const locked = useDreamLocked(router?.id)
  const notice = useDreamingStore((s) => (s.notice?.threadId === router?.id ? s.notice : null))
  // Watches the size, not the entries: streaming, the tray, and the draft all grow the thread.
  // Following keeps the editor in view: past the natural end (history scrolled away) the view
  // stays put while a reply grows above the editor, until the editor reaches the bottom.
  useEffect(() => {
    const scroller = scroll.current
    const body = content.current
    const tail = spacer.current
    if (!scroller || !body || !tail) return
    const observer = new ResizeObserver(() => {
      sizeSpacer(scroller, body, tail)
      if (!nearBottom.current || pinning.current) return
      const end = naturalEnd(scroller, tail)
      if (scroller.scrollTop < end) scroller.scrollTop = end
    })
    observer.observe(body)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [])
  // A message the user just sent moves to the top, so the reply has the whole view below it.
  const routerId = router?.id
  const lastUser = [...entries].reverse().find((entry) => speakerOf(entry) === 'user')?.id
  const seen = useRef<{ routerId: string | undefined; lastUser: string | undefined } | null>(null)
  useLayoutEffect(() => {
    const previous = seen.current
    seen.current = loaded ? { routerId, lastUser } : null
    const scroller = scroll.current
    const tail = spacer.current
    if (!previous || previous.routerId !== routerId || !lastUser || previous.lastUser === lastUser)
      return
    const row = scroller?.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(lastUser)}"]`)
    if (!scroller || !tail || !content.current || !row) return
    sizeSpacer(scroller, content.current, tail)
    const top =
      scroller.scrollTop +
      row.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top -
      TAIL_GAP
    pinning.current = true
    nearBottom.current = true
    const done = () => {
      pinning.current = false
      scroller.removeEventListener('scrollend', done)
    }
    scroller.addEventListener('scrollend', done)
    scroller.scrollTo({ top: Math.max(top, 0), behavior: 'smooth' })
    // No scroll happens when the row is already in place, so no scrollend either.
    const fallback = window.setTimeout(done, 1000)
    return () => {
      window.clearTimeout(fallback)
      done()
    }
  }, [routerId, lastUser, loaded])
  const threadId = router?.id ?? null
  const fileBase = useMemo<FileBase>(
    () => (threadId ? { kind: 'thread', routerId: threadId } : { kind: 'none' }),
    [threadId]
  )
  return (
    <RouterIdContext.Provider value={router?.id ?? null}>
      <FileBaseContext.Provider value={fileBase}>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer shortcut; Tab reaches the editor. */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: a pointer shortcut; Tab reaches the editor. */}
        <div
          className="owlto-conversation-scroll"
          ref={scroll}
          onScroll={() => {
            const el = scroll.current
            if (el && spacer.current)
              nearBottom.current = el.scrollTop >= naturalEnd(el, spacer.current) - FOLLOW_SLACK
          }}
          onClick={(event) => {
            if (
              event.target === scroll.current ||
              event.target === content.current ||
              event.target === spacer.current
            )
              focusEditor(event.currentTarget)
          }}
        >
          <div className="owlto-conversation" ref={content}>
            {router?.itemCount && !loaded ? (
              <div className="owlto-working" role="status">
                <LoaderIcon size={15} className="animate-spin" />
                {t('thread.loading')}
              </div>
            ) : null}
            {turns.map((turn) => (
              // One avatar leads the turn; a Router turn folds as one block between user messages.
              <ThreadTurn key={turn[0].id} foldable={speakerOf(turn[0]) === 'router'}>
                {turn.map((entry, index) => {
                  const speaker = speakerOf(entry)
                  const forward =
                    router && 'item' in entry && canForward(entry.item) ? (
                      <>
                        <ForwardAction item={entry.item} router={router} />
                        <SaveCardAction
                          source={{ kind: 'item', routerId: router.id, itemId: entry.item.id }}
                          text={entry.item.text}
                          projectId={router.projectId}
                        />
                      </>
                    ) : null
                  return (
                    <ThreadRow
                      key={entry.id}
                      entryId={entry.id}
                      speaker={speaker}
                      follows={index > 0}
                    >
                      {'workerIds' in entry ? (
                        <DispatchGroup workerIds={entry.workerIds} />
                      ) : entry.item.kind === 'forward' ? (
                        <ForwardedMessage item={entry.item} />
                      ) : entry.item.kind === 'peer' ? (
                        <PeerMessage item={entry.item} />
                      ) : entry.item.kind === 'handoff' ? (
                        <HandoffMessage
                          item={entry.item}
                          source={sourceOf(threadItems, entry.item.handoff?.itemId)}
                        />
                      ) : entry.item.kind === 'user' && entry.item.automation ? (
                        <AutomationRun item={entry.item} />
                      ) : entry.item.kind === 'user' && entry.item.github ? (
                        <GitHubActivity item={entry.item} />
                      ) : entry.item.kind === 'user' && entry.item.workerId ? (
                        <DirectedMessage item={entry.item} />
                      ) : entry.item.kind === 'user' &&
                        !entry.item.chips?.length &&
                        pickedAgents(entry.item).length ? (
                        <PickedAgentMessage item={entry.item} />
                      ) : entry.item.kind === 'user' && entry.item.attachments?.length ? (
                        <UserMessage item={entry.item} />
                      ) : entry.item.kind === 'user' ? (
                        <UserText text={entry.item.text} chips={entry.item.chips} />
                      ) : (
                        <ConversationItem
                          item={entry.item}
                          agent={t('router.agent')}
                          speaker="router"
                          markdown={workerMarkdown}
                          actions={forward}
                        />
                      )}
                      {'item' in entry && attachedCards(entry.item).length ? (
                        <MessageCards cards={attachedCards(entry.item)} />
                      ) : null}
                      {/* A reply has its own action row (Copy); everything else gets one here. */}
                      {forward && 'item' in entry && entry.item.kind !== 'assistant' ? (
                        <div className="owlto-message-actions">
                          <div className="owlto-message-actions-group">{forward}</div>
                        </div>
                      ) : null}
                    </ThreadRow>
                  )
                })}
              </ThreadTurn>
            ))}
            {router && running ? (
              <ThreadRow speaker="router" working>
                <div className="router-working" role="status">
                  <WorkingDots speaker="router" />
                  <span className="sr-only">{t('router.working')}</span>
                  <ActionButton
                    size="custom"
                    variant="outline"
                    className="router-working-stop"
                    icon={<StopIcon size={11} />}
                    aria-label={t('router.stop')}
                    onAction={() => interrupt(router.id)}
                  >
                    {t('router.stopShort')}
                  </ActionButton>
                </div>
              </ThreadRow>
            ) : null}
            {router && (dreaming || locked) && !running ? (
              <ThreadRow speaker="dreaming">
                <div className="owlto-working router-dreaming" role="status">
                  {t(locked ? 'thread.dreamingLocked' : 'thread.dreaming')}
                </div>
              </ThreadRow>
            ) : notice ? (
              <ThreadRow speaker="dreaming">
                <div className="owlto-working router-dreaming" role="status">
                  {notice.kind === 'nothing'
                    ? t('thread.dreamNothing')
                    : notice.run
                      ? t('thread.dreamFailedReason', { reason: runReason(notice.run, t) })
                      : t('thread.dreamFailed')}
                </div>
              </ThreadRow>
            ) : null}
            {router?.unknownBatches.map((batch) => (
              <div className="owlto-inline-error router-unknown-batch" role="alert" key={batch.id}>
                <AlertCircleIcon size={17} />
                <span>{t('router.unknownBatch', { count: batch.events })}</span>
                <ActionButton
                  size="sm"
                  variant="outline"
                  onAction={() => resolveBatch(router.id, batch.id, 'retry')}
                >
                  {t('router.retryBatch')}
                </ActionButton>
                <ActionButton
                  size="sm"
                  variant="ghost"
                  onAction={() => resolveBatch(router.id, batch.id, 'ignore')}
                >
                  {t('router.ignoreBatch')}
                </ActionButton>
              </div>
            ))}
            {router?.error && !isSetupFailure(router.error) ? (
              <div className="owlto-inline-error" role="alert">
                <AlertCircleIcon size={17} />
                <span>{failureMessage(router.error)}</span>
              </div>
            ) : null}
            {editor}
          </div>
          <div className="router-tail-space" ref={spacer} aria-hidden="true" />
        </div>
        <SelectionActions scroller={scroll} router={router} itemOf={itemOf} />
      </FileBaseContext.Provider>
    </RouterIdContext.Provider>
  )
}

/** The message a hand-off sends, from the thread's loaded items. */
function sourceOf(
  items: { item: SessionItem }[] | undefined,
  itemId: string | undefined
): SessionItem | undefined {
  return itemId ? items?.find((entry) => entry.item.id === itemId)?.item : undefined
}
