import type { Router } from '@owlto/sdk/shared/app'
import {
  dividers,
  isMainInbox,
  MERGED_PAGE,
  mergedThreads,
  mergeThreads,
  openQuestion,
  type Segment,
  threadQuote
} from '@owlto/sdk/shared/conversation'
import { LoaderIcon } from '@renderer/components/ui/icons'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { WorkingDots } from '../app/WorkingDots'
import { GoalFloat, GoalSplit, GoalTopButton } from '../goals/Goals'
import { useChannelGoals, useGoalsStore, watchGoals } from '../goals/store'
import { useViewingRemote, useViewingStore } from '../remote/viewing'
import { ChannelHeading, ConversationHeading } from './Channels'
import { useDraftAttachments } from './DraftAttachments'
import { threadDraftKey } from './drafts'
import { FileDropOverlay, useFileDrop } from './FileDrop'
import { InboxComposer } from './InboxComposer'
import { RequestTray } from './RequestTray'
import { RouterSetupNotice, RouterStarting, useRouterSetup, useStartingAgent } from './RouterSetup'
import {
  canForward,
  entriesOf,
  lastUserEntry,
  RouterWorking,
  ThreadProblems,
  ThreadTurns
} from './RouterTimeline'
import { useRouterStore } from './store'
import { ThreadRow } from './ThreadRow'
import { TimelineFrame } from './TimelineFrame'
import './single-thread.css'

/** Where the list moves to another thread: a wavy line and the time, no title. */
function ThreadDivider({ at }: { at: string }) {
  const { i18n } = useTranslation()
  const date = new Date(at)
  const today = new Date().toDateString() === date.toDateString()
  const label = new Intl.DateTimeFormat(i18n.language, {
    ...(today ? {} : { month: 'short', day: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit'
  }).format(date)
  return (
    <div className="router-thread-divider">
      <span className="router-thread-wave" aria-hidden="true" />
      <time dateTime={at}>{label}</time>
      <span className="router-thread-wave" aria-hidden="true" />
    </div>
  )
}

/** The device's inbox: the thread its messages are sent to, made when first needed. */
function useInbox(): Router | undefined {
  const routers = useRouterStore((s) => s.routers)
  const createThread = useRouterStore((s) => s.createThread)
  const device = useViewingStore((s) => s.deviceId)
  const [madeId, setMadeId] = useState<string | null>(null)
  const inbox = routers.find(isMainInbox) ?? routers.find((r) => r.id === madeId)
  const missing = !inbox
  // biome-ignore lint/correctness/useExhaustiveDependencies: another device has its own inbox.
  useEffect(() => {
    if (!missing) return
    let live = true
    // A thread without a project is the device's inbox, General.
    void createThread(null).then((router) => {
      if (live && router) setMadeId(router.id)
    })
    return () => {
      live = false
    }
  }, [missing, createThread, device])
  return inbox
}

/**
 * Single-thread mode: one conversation for the device. Every thread's messages show in one
 * list in time order, a wavy line where it moves to another thread, and whatever the user
 * writes goes to the message router, which places it in a thread or asks first. A channel
 * works the same way with its own threads, whose Routers also read its instructions.
 */
export function MergedChat({ channel = null }: { channel?: Router | null }) {
  const { t } = useTranslation()
  const main = useInbox()
  const inbox = channel ?? main
  const routers = useRouterStore((s) => s.routers)
  const items = useRouterStore((s) => s.items)
  const itemsLoaded = useRouterStore((s) => s.itemsLoaded)
  const loadItems = useRouterStore((s) => s.loadItems)
  const send = useRouterStore((s) => s.send)
  const device = useViewingStore((s) => s.deviceId)
  // Starts with the latest threads; scrolling near the top brings in older ones.
  const [limit, setLimit] = useState(MERGED_PAGE)
  // biome-ignore lint/correctness/useExhaustiveDependencies: another device starts over.
  useEffect(() => setLimit(MERGED_PAGE), [device])
  const { threads, more } = useMemo(
    () => mergedThreads(routers, inbox, limit),
    [routers, inbox, limit]
  )
  const threadIds = threads.map((r) => r.id).join(' ')
  // biome-ignore lint/correctness/useExhaustiveDependencies: loads when the set of threads changes.
  useEffect(() => {
    for (const router of threads) void loadItems(router.id)
  }, [threadIds, loadItems])
  const loaded = threads.every((r) => itemsLoaded[r.id])
  // The first threads show together once all have loaded, so the list does not grow row by
  // row under the user; older ones loaded later join the rows already there.
  const [ready, setReady] = useState<string | null>(null)
  const scopeKey = `merged:${device ?? 'local'}`
  useEffect(() => {
    if (loaded) setReady(scopeKey)
  }, [loaded, scopeKey])
  const shown = ready === scopeKey
  const segments = useMemo(() => mergeThreads(threads, items), [threads, items])
  const divided = useMemo(() => dividers(segments), [segments])
  const entries = useMemo(
    () => segments.map((segment) => ({ segment, entries: entriesOf(segment.items) })),
    [segments]
  )
  const flat = useMemo(() => entries.flatMap((part) => part.entries), [entries])
  const itemOf = useCallback(
    (entryId: string) => {
      const entry = flat.find((e) => e.id === entryId)
      return entry && 'item' in entry && canForward(entry.item) ? entry.item : null
    },
    [flat]
  )
  const question = inbox ? openQuestion(items[inbox.id]) : null
  const choose = useCallback(
    (choice: string) => (inbox ? send(inbox.id, choice) : Promise.resolve(false)),
    [inbox, send]
  )
  const setup = useRouterSetup()
  const starting = useStartingAgent(setup)
  const draftKey = threadDraftKey(inbox?.id)
  const attachments = useDraftAttachments(draftKey)
  const remote = useViewingRemote()
  const drop = useFileDrop(remote ? null : attachments.add)
  // Goals live with the channel on its own Mac; another Mac's channel shows none.
  const goalsOn = useAppStore((s) => s.settings.features.goals)
  const goalChannel = goalsOn && channel?.channel && !remote ? channel.id : null
  useEffect(() => (goalChannel ? watchGoals(goalChannel) : undefined), [goalChannel])
  const goals = useChannelGoals(goalChannel)
  const sidebarOpen = useAppStore((s) => s.settings.layout.projectsOpen)
  const folded = useGoalsStore((s) => (goalChannel ? (s.folded[goalChannel] ?? false) : false))
  // Closing the right sidebar brings the split back, and the card with it next time.
  useEffect(() => {
    if (!sidebarOpen && goalChannel) useGoalsStore.getState().setFolded(goalChannel, false)
  }, [sidebarOpen, goalChannel])
  const hasGoals = goals.some((g) => g.status !== 'done')
  const working = threads.filter((r) => !r.inbox && r.status === 'running')
  const older = useCallback(() => {
    if (!more || !loaded) return false
    setLimit((value) => value + MERGED_PAGE)
    return true
  }, [more, loaded])
  return (
    <>
      <main className="owlto-chat router-chat router-merged" {...drop.handlers}>
        {drop.over ? <FileDropOverlay /> : null}
        <header className="owlto-topbar router-topbar">
          {channel ? <ChannelHeading channel={channel} /> : <ConversationHeading />}
          {goalChannel && hasGoals && sidebarOpen && folded ? (
            <GoalTopButton channelId={goalChannel} goals={goals} />
          ) : null}
        </header>
        {goalChannel && hasGoals && sidebarOpen && !folded ? (
          <GoalFloat channelId={goalChannel} goals={goals} />
        ) : null}
        <div className="owlto-conversation-column">
          <TimelineFrame
            scope={scopeKey}
            lastUser={lastUserEntry(flat)}
            loaded={loaded && shown}
            startAtEnd
            jumpLabel={t('singleThread.toBottom')}
            router={inbox}
            itemOf={itemOf}
            onNearTop={older}
            editor={
              <div className="router-editor-lock">
                {starting ? (
                  <RouterStarting agent={starting} />
                ) : setup ? (
                  <RouterSetupNotice need={setup} />
                ) : null}
                <RequestTray routerId={null} />
              </div>
            }
          >
            {!loaded ? (
              <div className="owlto-working" role="status">
                <LoaderIcon size={15} className="animate-spin" />
                {t('thread.loading')}
              </div>
            ) : null}
            {(shown ? entries : []).map(({ segment, entries: rows }, index) => (
              <SegmentRows
                key={segment.key}
                segment={segment}
                rows={rows}
                divider={divided[index] ?? false}
                question={
                  question && segment.router.id === inbox?.id
                    ? { itemId: question.id, choose }
                    : undefined
                }
              />
            ))}
            {(shown ? working : []).map((router) => (
              <RouterWorking
                key={router.id}
                router={router}
                quote={threadQuote(items[router.id])}
              />
            ))}
            {/* The message router at work looks like any Router at work: dots in a bubble. */}
            {shown && inbox?.status === 'running' && !working.length ? (
              <ThreadRow speaker="router">
                <div className="router-working" role="status" aria-label={t('router.working')}>
                  <WorkingDots speaker="router" />
                </div>
              </ThreadRow>
            ) : null}
          </TimelineFrame>
          {inbox ? (
            <InboxComposer
              key={draftKey}
              inbox={inbox}
              draftKey={draftKey}
              attachments={attachments}
              placeholder={
                channel?.channel
                  ? t('channels.placeholder', { name: channel.channel.name })
                  : undefined
              }
            />
          ) : null}
        </div>
      </main>
      {goalChannel && hasGoals && !sidebarOpen ? <GoalSplit goals={goals} /> : null}
    </>
  )
}

function SegmentRows({
  segment,
  rows,
  divider,
  question
}: {
  segment: Segment
  rows: ReturnType<typeof entriesOf>
  divider: boolean
  question?: { itemId: string; choose: (choice: string) => Promise<unknown> }
}) {
  const items = useRouterStore((s) => s.items[segment.router.id])
  return (
    <section className="router-merged-segment" data-thread={segment.router.id}>
      {divider ? <ThreadDivider at={segment.at} /> : null}
      <ThreadTurns
        router={segment.router}
        entries={rows}
        items={items}
        single
        question={question}
      />
      {segment.last ? <ThreadProblems router={segment.router} /> : null}
    </section>
  )
}
