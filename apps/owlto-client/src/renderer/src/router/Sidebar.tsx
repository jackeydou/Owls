import type { Router } from '@owlto/sdk/shared/app'
import {
  CardsIcon,
  FolderIcon,
  GaugeIcon,
  HashtagIcon,
  ListIcon,
  NetworkIcon,
  PlusIcon,
  SettingsIcon
} from '@renderer/components/ui/icons'
import { AnchoredPopover } from '@renderer/components/ui/popover'
import { ResizeHandle } from '@renderer/components/ui/resize-handle'
import { AnchoredTooltip } from '@renderer/components/ui/tooltip'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AgentUpdateEntry } from '../agent-updates/AgentUpdateEntry'
import { DreamingOwl } from '../app/OwlAvatar'
import { useAppStore } from '../app/store'
import { useDreaming } from '../memory/dreaming'
import { DeviceSwitcher } from '../remote/DeviceSwitcher'
import { type FleetThreadState, threadState, useFleetStore } from '../remote/fleet'
import { useViewingStore } from '../remote/viewing'
import { usageSummaryRows, useUsageStore, watchUsage } from '../usage/store'
import { UsagePanel } from '../usage/UsagePanel'
import { UsageSummary } from '../usage/UsageSummary'
import { byRecent, threadTitle, useThreadTitle } from './activity'
import { ChannelsPane, conversationState, useCurrentChannel } from './Channels'
import { usePaneWidth } from './pane-width'
import { useSingleThread, useViewedSingleThread } from './single-thread'
import './single-thread.css'
import { useRouterStore } from './store'
import { ThreadMenu, useThreadMenu } from './ThreadMenu'
import { ThreadTitleEditor } from './ThreadTitleEditor'

type ListedThread = { router: Router; state: FleetThreadState }

function ThreadEntry({ entry }: { entry: ListedThread }) {
  const { t } = useTranslation()
  const { router: thread, state } = entry
  const [renaming, setRenaming] = useState(false)
  const menu = useThreadMenu()
  const current = useAppStore((s) => s.view === 'chat' && s.threadId === thread.id)
  const untitled = useThreadTitle()
  // Dreaming reads only quiet threads, so it never hides a run or a wait.
  const dreaming = useDreaming(thread.id) && state === null
  const title = threadTitle(thread, untitled)
  const label = state
    ? t(`thread.state.${state}`, { title })
    : dreaming
      ? t('thread.state.dream', { title })
      : title
  if (renaming)
    return (
      <ThreadTitleEditor
        thread={thread}
        className="router-thread-rename"
        onClose={() => setRenaming(false)}
      />
    )
  return (
    <>
      <button
        type="button"
        className="router-thread"
        aria-label={label}
        aria-current={current || undefined}
        aria-haspopup="menu"
        aria-expanded={menu.point !== null}
        data-menu-open={menu.point !== null || undefined}
        onClick={() => useAppStore.getState().showThread(thread.id)}
        onContextMenu={menu.onContextMenu}
      >
        <span>{title}</span>
        {state ? <i className={state} aria-hidden /> : dreaming ? <DreamingOwl /> : null}
      </button>
      <ThreadMenu
        thread={thread}
        point={menu.point}
        row={menu.row}
        onClose={menu.close}
        onRename={() => setRenaming(true)}
      />
    </>
  )
}

/** A labeled group of thread rows; Pinned and the rest share one scrolling column. */
function ThreadGroup({ label, entries }: { label: string; entries: ListedThread[] }) {
  return (
    <section className="router-sidebar-group" aria-label={label}>
      <header>
        <h2>{label}</h2>
      </header>
      <div className="router-sidebar-list">
        {entries.map((entry) => (
          <ThreadEntry key={entry.router.id} entry={entry} />
        ))}
      </div>
    </section>
  )
}

/** Whether a thread shows in the list: it has a first message, and is not archived or an inbox. */
function listable(router: Router): boolean {
  // The single-thread inbox holds only the message router's questions.
  return Boolean(router.itemCount) && !router.archivedAt && !router.inbox
}

/**
 * Single-thread mode's first item: this Mac's one conversation, the channel everything can go
 * in. While the window shows another Mac it switches back here; a paired Mac's conversation
 * is the first row of that Mac's group under Channels. This Mac running plain threads (while
 * it shows a Mac that does not) gets a Threads item back to its thread list instead.
 */
function ConversationEntry() {
  const { t } = useTranslation()
  const own = useSingleThread()
  const remote = useViewingStore((s) => s.deviceId !== null)
  const onChat = useAppStore((s) => s.view === 'chat')
  const inChannel = useCurrentChannel() !== null
  const { newThread, showChat, viewDevice } = useAppStore()
  const routers = useRouterStore((s) => s.routers)
  const workers = useRouterStore((s) => s.workers)
  const local = useFleetStore((s) => s.local)
  // The router store holds the shown Mac's threads; this Mac's come from the fleet then.
  const state = useMemo(
    () =>
      own
        ? conversationState(remote ? (local ?? { routers: [], workers: [] }) : { routers, workers })
        : null,
    [own, remote, local, routers, workers]
  )
  const title = t(own ? 'singleThread.conversation' : 'thread.title')
  return (
    <button
      type="button"
      className="router-sidebar-item router-sidebar-action"
      aria-current={(onChat && !remote && !inChannel) || undefined}
      aria-label={state ? t(`thread.state.${state}`, { title }) : undefined}
      onClick={() => {
        if (remote) void viewDevice(null)
        else if (inChannel) newThread()
        else showChat()
      }}
    >
      {own ? <HashtagIcon size={17} /> : <ListIcon size={17} />}
      <span>{title}</span>
      {state ? <i className={state} aria-hidden /> : null}
    </button>
  )
}

/** Hovering shows each agent's tightest limit; a click opens the full Usage popover above it. */
function UsageEntry() {
  const { t } = useTranslation()
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const [peek, setPeek] = useState(false)
  const hasSummary = useUsageStore((s) => usageSummaryRows(s.overview).length > 0)
  useEffect(() => watchUsage(), [])
  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className="router-sidebar-item router-sidebar-action router-sidebar-usage"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-current={open || undefined}
        onClick={() => {
          setPeek(false)
          setOpen((value) => !value)
        }}
        onMouseEnter={() => setPeek(true)}
        onMouseLeave={() => setPeek(false)}
        onFocus={(event) => setPeek(event.currentTarget.matches(':focus-visible'))}
        onBlur={() => setPeek(false)}
      >
        <GaugeIcon size={17} />
        <span>{t('usage.title')}</span>
      </button>
      <AnchoredTooltip
        reference={anchor}
        open={peek && !open && hasSummary}
        placement="top-start"
        className="owlto-usage-peek"
      >
        <UsageSummary />
      </AnchoredTooltip>
      <AnchoredPopover
        anchor={anchor}
        open={open}
        onClose={() => setOpen(false)}
        label={t('usage.title')}
        placement="top-start"
      >
        <UsagePanel />
      </AnchoredPopover>
    </>
  )
}
export function Sidebar() {
  const { t } = useTranslation()
  const { width, handle } = usePaneWidth('sidebar', 'right')
  const onMap = useAppStore((s) => s.view === 'map')
  const onCards = useAppStore((s) => s.view === 'cards')
  const onProjects = useAppStore((s) => s.view === 'projects')
  const notesOn = useAppStore((s) => s.settings.features.notes)
  const drafting = useAppStore((s) => s.view === 'chat' && s.threadId === null)
  const { showMap, showCards, showProjects, showSettings, newThread } = useAppStore()
  const routers = useRouterStore((s) => s.routers)
  const workers = useRouterStore((s) => s.workers)
  const single = useViewedSingleThread()
  // A thread exists once it has its first message; this hides one whose send failed.
  // Archived threads are listed in Settings instead.
  // Pinned threads keep the order they were pinned in, newest first.
  const { pinned, threads } = useMemo(() => {
    const listed = routers
      .filter(listable)
      .map((router): ListedThread => ({ router, state: threadState(router, workers) }))
    return {
      pinned: listed
        .filter(({ router }) => router.pinnedAt)
        .sort(
          (a, b) =>
            (b.router.pinnedAt ?? '').localeCompare(a.router.pinnedAt ?? '') ||
            byRecent(a.router, b.router)
        ),
      threads: listed
        .filter(({ router }) => !router.pinnedAt)
        .sort((a, b) => byRecent(a.router, b.router))
    }
  }, [routers, workers])
  return (
    <nav className="router-sidebar" style={{ width }} aria-label={t('router.sidebar')}>
      <div className="router-sidebar-head" />
      {/* Single-thread mode reaches other Macs through their groups under Channels. */}
      {single ? null : <DeviceSwitcher />}
      {single ? (
        <ConversationEntry />
      ) : (
        <button
          type="button"
          className="router-sidebar-item router-sidebar-action"
          aria-current={drafting || undefined}
          onClick={() => newThread()}
        >
          <PlusIcon size={17} />
          <span>{t('thread.new')}</span>
          <kbd>⌘ N</kbd>
        </button>
      )}
      <button
        type="button"
        className="router-sidebar-item router-sidebar-action"
        aria-current={onMap || undefined}
        onClick={showMap}
      >
        <NetworkIcon size={17} />
        <span>{t('map.title')}</span>
        <kbd>⌘ J</kbd>
      </button>
      <button
        type="button"
        className="router-sidebar-item router-sidebar-action"
        aria-current={onProjects || undefined}
        onClick={showProjects}
      >
        <FolderIcon size={17} />
        <span>{t('projectsPage.title')}</span>
      </button>
      {notesOn ? (
        <button
          type="button"
          className="router-sidebar-item router-sidebar-action"
          aria-current={onCards || undefined}
          onClick={showCards}
        >
          <CardsIcon size={17} />
          <span>{t('cards.title')}</span>
          <kbd>⌘ K</kbd>
        </button>
      ) : null}
      {single ? (
        <div className="router-sidebar-threads router-sidebar-single owlto-scrollbar-none">
          <ChannelsPane />
        </div>
      ) : (
        <div className="router-sidebar-threads owlto-scrollbar-none">
          {pinned.length ? (
            <ThreadGroup label={t('threadActions.pinned')} entries={pinned} />
          ) : null}
          {threads.length ? (
            <ThreadGroup label={t('thread.title')} entries={threads} />
          ) : pinned.length ? null : (
            <section className="router-sidebar-group" aria-label={t('thread.title')}>
              <header>
                <h2>{t('thread.title')}</h2>
              </header>
              <p>{t('thread.none')}</p>
            </section>
          )}
        </div>
      )}
      <AgentUpdateEntry />
      <UsageEntry />
      <button
        type="button"
        className="router-sidebar-item router-sidebar-action router-sidebar-settings"
        onClick={() => showSettings()}
      >
        <SettingsIcon size={17} />
        <span>{t('settings')}</span>
      </button>
      <ResizeHandle {...handle} />
    </nav>
  )
}
