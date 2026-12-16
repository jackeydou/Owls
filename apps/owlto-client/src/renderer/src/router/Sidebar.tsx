import {
  AutomationIcon,
  CardsIcon,
  FolderIcon,
  GaugeIcon,
  NetworkIcon,
  PlusIcon,
  SettingsIcon
} from '@renderer/components/ui/icons'
import { AnchoredPopover } from '@renderer/components/ui/popover'
import { ResizeHandle } from '@renderer/components/ui/resize-handle'
import { AnchoredTooltip } from '@renderer/components/ui/tooltip'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DreamingOwl } from '../app/OwlAvatar'
import { useAppStore } from '../app/store'
import { useDreaming } from '../memory/dreaming'
import { DeviceFilter } from '../remote/DeviceFilter'
import { DeviceGlyphIcon, useDeviceIcon } from '../remote/device-icon'
import {
  type FleetThread,
  type FleetThreadState,
  inFilter,
  mergeFleet,
  threadState,
  useDeviceFilter,
  useFleetMode,
  useFleetStore
} from '../remote/fleet'
import { useRemoteStore } from '../remote/store'
import { useViewingRemote, useViewingStore, viewingDevice } from '../remote/viewing'
import { usageSummaryRows, useUsageStore, watchUsage } from '../usage/store'
import { UsagePanel } from '../usage/UsagePanel'
import { UsageSummary } from '../usage/UsageSummary'
import { byRecent, threadTitle, useThreadTitle } from './activity'
import { ProjectsPane } from './ProjectsSidebar'
import { usePaneWidth } from './pane-width'
import { useSingleThread } from './single-thread'
import './single-thread.css'
import { useRouterStore } from './store'
import { ThreadMenu, useThreadMenu } from './ThreadMenu'
import { ThreadTitleEditor } from './ThreadTitleEditor'

/** The device a thread runs on, in the list's device column; this Mac leaves it empty. */
function OwnerGlyph({ owner }: { owner: string }) {
  const name = useRemoteStore((s) => s.overview?.devices.find((d) => d.deviceId === owner)?.name)
  const icon = useDeviceIcon({ deviceId: owner, key: owner, kind: 'mac' })
  return <DeviceGlyphIcon icon={icon} size={14} label={name} />
}

/**
 * Opens a thread on the device that runs it, switching the window to that device first.
 * Resolves once the thread shows.
 */
async function openThread(thread: FleetThread): Promise<void> {
  const { viewDevice, showThread } = useAppStore.getState()
  if (viewingDevice() !== thread.owner) await viewDevice(thread.owner)
  showThread(thread.router.id)
}

function ThreadEntry({ entry, deviceColumn }: { entry: FleetThread; deviceColumn: boolean }) {
  const { t } = useTranslation()
  const { router: thread, owner, state } = entry
  const [renaming, setRenaming] = useState(false)
  const menu = useThreadMenu()
  // Its menu acts on the device that runs it, whichever device the window shows.
  const here = useViewingStore((s) => s.deviceId === owner)
  const current = useAppStore((s) => here && s.view === 'chat' && s.threadId === thread.id)
  const untitled = useThreadTitle()
  // Dreaming reads only quiet threads, so it never hides a run or a wait.
  const dreaming = useDreaming(thread.id) && state === null && here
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
        owner={owner}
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
        onClick={() => void openThread(entry)}
        onContextMenu={menu.onContextMenu}
      >
        <span>{title}</span>
        {state ? <i className={state} aria-hidden /> : dreaming ? <DreamingOwl /> : null}
        {deviceColumn ? (
          <b className="router-thread-device">{owner ? <OwnerGlyph owner={owner} /> : null}</b>
        ) : null}
      </button>
      <ThreadMenu
        thread={thread}
        owner={owner}
        point={menu.point}
        row={menu.row}
        onClose={menu.close}
        onRename={() => setRenaming(true)}
      />
    </>
  )
}
/** A labeled group of thread rows; Pinned and the rest share one scrolling column. */
function ThreadGroup({
  label,
  threads,
  deviceColumn
}: {
  label: string
  threads: FleetThread[]
  deviceColumn: boolean
}) {
  return (
    <section className="router-sidebar-group" aria-label={label}>
      <header>
        <h2>{label}</h2>
      </header>
      <div className="router-sidebar-list">
        {threads.map((entry) => (
          <ThreadEntry key={entry.router.id} entry={entry} deviceColumn={deviceColumn} />
        ))}
      </div>
    </section>
  )
}

/**
 * The threads the list shows. With paired devices, every device's threads in one list, each
 * on the device that runs it; otherwise the threads of the device the window shows.
 */
function useListedThreads(): { threads: FleetThread[]; fleet: boolean } {
  const fleet = useFleetMode()
  const localId = useRemoteStore((s) => s.overview?.deviceId ?? null)
  const local = useFleetStore((s) => s.local)
  const remote = useFleetStore((s) => s.remote)
  const routers = useRouterStore((s) => s.routers)
  const workers = useRouterStore((s) => s.workers)
  const viewing = useViewingStore((s) => s.deviceId)
  const threads = useMemo(
    () =>
      fleet
        ? mergeFleet(localId, local, remote)
        : routers.map((router) => ({
            router,
            owner: viewing,
            state: threadState(router, workers)
          })),
    [fleet, localId, local, remote, routers, workers, viewing]
  )
  return { threads, fleet }
}
/** One device's conversation in single-thread mode; `owner` is null for this Mac. */
function DeviceRow({
  owner,
  deviceId,
  name,
  state
}: {
  owner: string | null
  deviceId: string
  name: string
  state: FleetThreadState
}) {
  const { t } = useTranslation()
  const icon = useDeviceIcon({ deviceId, key: deviceId, kind: 'mac' })
  const here = useViewingStore((s) => s.deviceId === owner)
  const current = useAppStore((s) => here && s.view === 'chat')
  const label = state ? t(`thread.state.${state}`, { title: name }) : name
  return (
    <button
      type="button"
      className="router-thread router-device-row"
      aria-label={label}
      aria-current={current || undefined}
      onClick={async () => {
        const { viewDevice, showChat } = useAppStore.getState()
        if (viewingDevice() !== owner) await viewDevice(owner)
        showChat()
      }}
    >
      <DeviceGlyphIcon icon={icon} size={16} label={name} />
      <span>{name}</span>
      {state ? <i className={state} aria-hidden /> : null}
    </button>
  )
}

/**
 * Single-thread mode lists devices instead of threads: each row is that device's one
 * conversation, this Mac first, then the paired Macs when the window shows them all.
 */
function DeviceConversations({ threads, fleet }: { threads: FleetThread[]; fleet: boolean }) {
  const { t } = useTranslation()
  const overview = useRemoteStore((s) => s.overview)
  const rows = useMemo(() => {
    const activity = (owner: string | null): FleetThreadState => {
      const states = threads.filter((x) => x.owner === owner).map((x) => x.state)
      return states.includes('wait') ? 'wait' : states.includes('run') ? 'run' : null
    }
    const local = {
      owner: null,
      deviceId: overview?.deviceId ?? 'local',
      name: overview?.deviceName ?? t('singleThread.thisDevice'),
      state: activity(null)
    }
    const others = fleet
      ? [...(overview?.devices ?? [])]
          .sort((a, b) => a.name.localeCompare(b.name) || a.deviceId.localeCompare(b.deviceId))
          .map((d) => ({
            owner: d.deviceId,
            deviceId: d.deviceId,
            name: d.name,
            state: activity(d.deviceId)
          }))
      : []
    return [local, ...others]
  }, [overview, threads, fleet, t])
  return (
    <section className="router-sidebar-group" aria-label={t('singleThread.devices')}>
      <header>
        <h2>{t('singleThread.devices')}</h2>
      </header>
      <div className="router-sidebar-list">
        {rows.map((row) => (
          <DeviceRow key={row.deviceId} {...row} />
        ))}
      </div>
    </section>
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
  const onAutomations = useAppStore((s) => s.view === 'automations')
  const notesOn = useAppStore((s) => s.settings.features.notes)
  // Another device's Router shows only its threads and Overview; the rest is this Mac's. With the
  // merged list those stay in reach and switch the window back to this Mac.
  const remote = useViewingRemote()
  const drafting = useAppStore((s) => s.view === 'chat' && s.threadId === null)
  const { showMap, showCards, showProjects, showAutomations, showSettings, newThread } =
    useAppStore()
  const { threads: all, fleet } = useListedThreads()
  const single = useSingleThread()
  const filter = useDeviceFilter()
  const localId = useRemoteStore((s) => s.overview?.deviceId ?? null)
  // A thread exists once it has its first message; this hides one whose send failed.
  // Archived threads are listed in Settings instead.
  // Pinned threads keep the order they were pinned in, newest first.
  const { pinned, threads } = useMemo(() => {
    const listed = all.filter(
      ({ router, owner }) =>
        // The single-thread inbox holds only the message router's questions.
        router.itemCount &&
        !router.archivedAt &&
        !router.inbox &&
        (!fleet || inFilter(filter, owner, localId))
    )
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
  }, [all, fleet, filter, localId])
  // With one device left in the filter, the device column says nothing.
  const deviceColumn = fleet && filter?.length !== 1
  const mine = remote && !fleet
  const onThisMac = (show: () => void) => async () => {
    if (viewingDevice()) await useAppStore.getState().viewDevice(null)
    show()
  }
  // With one device in the filter, a new thread starts there.
  const startThread = async () => {
    const only = fleet && filter?.length === 1 ? filter[0] : undefined
    const owner = only === undefined ? undefined : only === localId ? null : only
    if (owner !== undefined && viewingDevice() !== owner)
      await useAppStore.getState().viewDevice(owner)
    newThread()
  }
  return (
    <nav className="router-sidebar" style={{ width }} aria-label={t('router.sidebar')}>
      <div className="router-sidebar-head" />
      {fleet && !single ? <DeviceFilter threads={all} /> : null}
      {single ? null : (
        <button
          type="button"
          className="router-sidebar-item router-sidebar-action"
          aria-current={drafting || undefined}
          onClick={() => void startThread()}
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
      {mine ? null : (
        <>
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
              onClick={() => void onThisMac(showCards)()}
            >
              <CardsIcon size={17} />
              <span>{t('cards.title')}</span>
              <kbd>⌘ K</kbd>
            </button>
          ) : null}
          <button
            type="button"
            className="router-sidebar-item router-sidebar-action"
            aria-current={onAutomations || undefined}
            onClick={() => void onThisMac(showAutomations)()}
          >
            <AutomationIcon size={17} />
            <span>{t('automations.title')}</span>
          </button>
        </>
      )}
      {single ? (
        <div className="router-sidebar-threads router-sidebar-single owlto-scrollbar-none">
          <DeviceConversations threads={all} fleet={fleet} />
          <ProjectsPane />
        </div>
      ) : (
        <div className="router-sidebar-threads owlto-scrollbar-none">
          {pinned.length ? (
            <ThreadGroup
              label={t('threadActions.pinned')}
              threads={pinned}
              deviceColumn={deviceColumn}
            />
          ) : null}
          {threads.length ? (
            <ThreadGroup label={t('thread.title')} threads={threads} deviceColumn={deviceColumn} />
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
      {mine ? null : <UsageEntry />}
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
