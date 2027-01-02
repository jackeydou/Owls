import type { Router } from '@owlto/sdk/shared/app'
import { isOwnThread } from '@owlto/sdk/shared/conversation'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  CardsIcon,
  FolderIcon,
  GaugeIcon,
  HashtagIcon,
  NetworkIcon,
  PinIcon,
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
import { type FleetThreadState, threadState, useFleetStore } from '../remote/fleet'
import { useViewingStore, viewingDevice } from '../remote/viewing'
import { usageSummaryRows, useUsageStore, watchUsage } from '../usage/store'
import { UsagePanel } from '../usage/UsagePanel'
import { UsageSummary } from '../usage/UsageSummary'
import { byRecent, threadTitle, useThreadTitle } from './activity'
import { ChannelsPane, conversationState } from './Channels'
import { usePaneWidth } from './pane-width'
import { useHomeScreen, useThreadsHidden } from './single-thread'
import './single-thread.css'
import { useRouterStore } from './store'
import { ThreadMenu, useThreadMenu } from './ThreadMenu'
import { ThreadTitleEditor } from './ThreadTitleEditor'

type ListedThread = { router: Router; state: FleetThreadState }

/** Opens one of this Mac's threads, switching the window back from another Mac first. */
async function openOwnThread(threadId: string): Promise<void> {
  if (viewingDevice() !== null) await useAppStore.getState().viewDevice(null)
  useAppStore.getState().showThread(threadId)
}

function ThreadEntry({ entry }: { entry: ListedThread }) {
  const { t } = useTranslation()
  const { router: thread, state } = entry
  const [renaming, setRenaming] = useState(false)
  const menu = useThreadMenu()
  // While the window shows another Mac, its menu would act there, so the row only opens.
  const remote = useViewingStore((s) => s.deviceId !== null)
  const current = useAppStore((s) => s.view === 'chat' && s.threadId === thread.id) && !remote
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
        onClick={() => void openOwnThread(thread.id)}
        onContextMenu={remote ? undefined : menu.onContextMenu}
      >
        <span>{title}</span>
        {state ? (
          <i className={state} aria-hidden />
        ) : dreaming ? (
          <DreamingOwl />
        ) : thread.pinnedAt ? (
          <PinIcon size={13} className="router-thread-pin" aria-hidden />
        ) : null}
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

/** Whether a thread shows in Threads: one of the user's own with a first message, not archived. */
function listable(router: Router): boolean {
  return Boolean(router.itemCount) && !router.archivedAt && isOwnThread(router)
}

/**
 * This Mac's own threads, under Channels: pinned first, newest pinned on top, then the rest
 * by recency. Its button starts a new one. While the window shows another Mac, this Mac's
 * threads come from the fleet; that Mac's threads are in its group under Channels.
 */
function ThreadsPane() {
  const { t } = useTranslation()
  const remote = useViewingStore((s) => s.deviceId !== null)
  const shownRouters = useRouterStore((s) => s.routers)
  const shownWorkers = useRouterStore((s) => s.workers)
  const local = useFleetStore((s) => s.local)
  const drafting = useAppStore((s) => s.view === 'chat' && s.drafting && s.threadId === null)
  const routers = remote ? (local?.routers ?? []) : shownRouters
  const workers = remote ? (local?.workers ?? []) : shownWorkers
  // Archived threads are listed in Settings instead.
  const entries = useMemo(() => {
    const listed = routers
      .filter(listable)
      .map((router): ListedThread => ({ router, state: threadState(router, workers) }))
    const pinned = listed
      .filter(({ router }) => router.pinnedAt)
      .sort(
        (a, b) =>
          (b.router.pinnedAt ?? '').localeCompare(a.router.pinnedAt ?? '') ||
          byRecent(a.router, b.router)
      )
    const rest = listed
      .filter(({ router }) => !router.pinnedAt)
      .sort((a, b) => byRecent(a.router, b.router))
    return [...pinned, ...rest]
  }, [routers, workers])
  return (
    <section className="router-right-pane router-channels" aria-label={t('thread.title')}>
      <header>
        <h2>{t('thread.title')}</h2>
        <IconButton
          size="sm"
          label={t('thread.new')}
          tooltip={t('thread.new')}
          tooltipSide="bottom"
          icon={<PlusIcon size={16} />}
          aria-current={(drafting && !remote) || undefined}
          onClick={async () => {
            if (viewingDevice() !== null) await useAppStore.getState().viewDevice(null)
            useAppStore.getState().newThread()
          }}
        />
      </header>
      {entries.length ? (
        <div className="router-sidebar-list">
          {entries.map((entry) => (
            <ThreadEntry key={entry.router.id} entry={entry} />
          ))}
        </div>
      ) : null}
    </section>
  )
}

/**
 * The sidebar's first item: General, this Mac's one conversation, where everything can go.
 * While the window shows another Mac it switches back here; a paired Mac's General is the
 * first row of that Mac's group under Channels.
 */
function GeneralEntry() {
  const { t } = useTranslation()
  const remote = useViewingStore((s) => s.deviceId !== null)
  const onGeneral = useAppStore((s) => s.view === 'chat')
  const screen = useHomeScreen()
  const routers = useRouterStore((s) => s.routers)
  const workers = useRouterStore((s) => s.workers)
  const local = useFleetStore((s) => s.local)
  // The router store holds the shown Mac's threads; this Mac's come from the fleet then.
  const state = useMemo(
    () =>
      conversationState(remote ? (local ?? { routers: [], workers: [] }) : { routers, workers }),
    [remote, local, routers, workers]
  )
  const title = t('singleThread.conversation')
  const current = onGeneral && !remote && screen.kind === 'merged' && screen.channel === null
  return (
    <button
      type="button"
      className="router-sidebar-item router-sidebar-action"
      aria-current={current || undefined}
      aria-label={state ? t(`thread.state.${state}`, { title }) : undefined}
      onClick={() => {
        if (remote) void useAppStore.getState().viewDevice(null)
        else useAppStore.getState().showGeneral()
      }}
    >
      <HashtagIcon size={17} />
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
          if (!open) void useUsageStore.getState().loadAntigravity()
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
  const onOverview = useAppStore((s) => s.view === 'overview')
  const onCards = useAppStore((s) => s.view === 'cards')
  const onProjects = useAppStore((s) => s.view === 'projects')
  const notesOn = useAppStore((s) => s.settings.features.notes)
  const { showOverview, showCards, showProjects, showSettings } = useAppStore()
  const threadsHidden = useThreadsHidden()
  return (
    <nav className="router-sidebar" style={{ width }} aria-label={t('router.sidebar')}>
      <div className="router-sidebar-head" />
      {/* Other Macs are reached through their groups under Channels, not a device switcher. */}
      <GeneralEntry />
      <button
        type="button"
        className="router-sidebar-item router-sidebar-action"
        aria-current={onOverview || undefined}
        onClick={showOverview}
      >
        <NetworkIcon size={17} />
        <span>{t('overview.title')}</span>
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
      <div className="router-sidebar-threads router-sidebar-single owlto-scrollbar-none">
        <ChannelsPane />
        {threadsHidden ? null : <ThreadsPane />}
      </div>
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
