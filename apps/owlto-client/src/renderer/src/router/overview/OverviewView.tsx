import { isMainInbox } from '@owlto/sdk/shared/conversation'
import { Button } from '@renderer/components/ui/button'
import { ArrowLeftIcon, CircleCheckIcon, GitBranchIcon } from '@renderer/components/ui/icons'
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@renderer/components/ui/menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../../app/store'
import { DeviceFilter } from '../../remote/DeviceFilter'
import { useFleetMode } from '../../remote/fleet'
import { viewingDevice } from '../../remote/viewing'
import { workerTitle } from '../activity'
import { openThread } from '../open-worker'
import { RouterComposer } from '../RouterComposer'
import { useRouterStore } from '../store'
import { dayNumber } from './days'
import { flyFrom } from './flight'
import { HistoryDrawer } from './HistoryDrawer'
import { Horizon, type HorizonHandle } from './Horizon'
import { buildHistory, type DayRange, EMPTY_FILTER, type HistoryFilter } from './history'
import { InProgress } from './InProgress'
import { useLabels } from './labels'
import { NeedsYou } from './NeedsYou'
import { type OverviewTask, splitTasks } from './tasks'
import { useCalm } from './useCalm'
import { useOverviewTasks, useRequests } from './useOverview'
import { DeviceTag, hueOf } from './Where'
import './overview.css'

const MINUTE = 60_000
const SENT_MS = 6_000

function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE)
    return () => clearInterval(timer)
  }, [])
  return now
}

/** Removed workers' worktrees that still hold changes, each opening its thread's details. */
function KeptWorktrees({ tasks }: { tasks: OverviewTask[] }) {
  const { t } = useTranslation()
  const open = async ({ worker, owner }: OverviewTask) => {
    await openThread(worker.routerId, owner)
    if (viewingDevice() === owner)
      useRouterStore.getState().showPanel({ kind: 'router', routerId: worker.routerId })
  }
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`${t('router.keptWorktrees')}: ${tasks.length}`}
        >
          <GitBranchIcon size={14} aria-hidden />
          {tasks.length}
        </Button>
      </MenuTrigger>
      <MenuContent align="end" className="w-[300px]">
        <MenuLabel>{t('router.keptWorktrees')}</MenuLabel>
        {tasks.map((task) => (
          <MenuItem key={task.worker.id} disabled={!task.online} onSelect={() => void open(task)}>
            <span className="min-w-0 flex-1 truncate">{workerTitle(task.worker)}</span>
            <DeviceTag owner={task.owner} online={task.online} />
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}

/** Starts a task in General without leaving the page, and says it went. */
function NewTask() {
  const { t } = useTranslation()
  const inbox = useRouterStore((s) => s.routers.find(isMainInbox))
  const [sent, setSent] = useState<{ thread: string; at: number } | null>(null)
  useEffect(() => {
    if (!sent) return
    const timer = setTimeout(() => setSent(null), SENT_MS)
    return () => clearTimeout(timer)
  }, [sent])
  return (
    <div className="overview-new">
      <div role="status">
        {sent ? (
          <p className="overview-sent">
            <CircleCheckIcon size={14} aria-hidden />
            {t('overview.sent')}
            <button type="button" onClick={() => void openThread(sent.thread, viewingDevice())}>
              {t('overview.viewChat')}
            </button>
          </p>
        ) : null}
      </div>
      <RouterComposer
        projectId={null}
        router={inbox}
        prompt={t('overview.newTask')}
        focusOnOpen={false}
        onSent={() => inbox && setSent({ thread: inbox.id, at: Date.now() })}
        onThread={(thread) => setSent({ thread, at: Date.now() })}
      />
    </div>
  )
}

/** Moves to the next task waiting on the user, whose first action takes the focus. */
function focusNextNeed(page: HTMLElement | null, calm: boolean): void {
  const actions = [...(page?.querySelectorAll<HTMLElement>('[data-need-action]') ?? [])]
  if (!actions.length) return
  const card = document.activeElement?.closest('.overview-need')
  const at = actions.findIndex((action) => card?.contains(action))
  const next = actions[(at + 1) % actions.length]
  next.focus({ preventScroll: true })
  const target = next.closest('.overview-need')
  target?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' })
  target?.animate([{ outlineColor: 'var(--owl-wait)' }, { outlineColor: 'transparent' }], {
    duration: 900
  })
}

/**
 * The Overview: what needs the user, what is in progress, and below it the ground that
 * finished work has built up, across every shown device.
 */
export function OverviewView() {
  const { t } = useTranslation()
  const page = useRef<HTMLElement>(null)
  const flights = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const horizon = useRef<HorizonHandle>(null)
  const loaded = useAppStore((s) => s.loaded)
  const showChat = useAppStore((s) => s.showChat)
  const fleet = useFleetMode()
  const calm = useCalm()
  const labels = useLabels()
  const now = useMinuteClock()
  const today = dayNumber(now)
  const { tasks, busy, kept, asks, owners, deviceOf } = useOverviewTasks()
  const requests = useRequests()
  const { needs, running } = useMemo(() => splitTasks(tasks, requests), [tasks, requests])
  const history = useMemo(() => buildHistory(tasks), [tasks])
  const toApprove = asks.filter((ask) => ask.status === 'approval' && ask.answerable)
  const moving = asks.filter((ask) => !toApprove.includes(ask))
  const waiting = needs.length + toApprove.length
  const working = running.length + busy.length + moving.length

  const [browsing, setBrowsing] = useState(false)
  const [filter, setFilter] = useState<HistoryFilter>(EMPTY_FILTER)
  const browse = useCallback((range: DayRange | null) => {
    setFilter((current) => ({ ...current, range, month: null }))
    setBrowsing(true)
  }, [])
  const close = useCallback(() => {
    setBrowsing(false)
    setFilter(EMPTY_FILTER)
  }, [])

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      const target = event.target as Element
      if (event.key === 'Escape') {
        // An open menu or picker closes itself first; then the history; then the Overview.
        if (!browsing || target.closest?.('[role="menu"], select:open, .worker-panel')) return
        event.preventDefault()
        return close()
      }
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        target.closest?.(
          'textarea, input, select, [contenteditable="true"], dialog, [role="menu"], .router-panel, .worker-panel'
        )
      )
        return
      if (event.key === '/') {
        event.preventDefault()
        if (browsing) search.current?.focus()
        else browse(null)
      } else if (event.key.toLowerCase() === 'n' && !browsing) focusNextNeed(page.current, calm)
    }
    // Before the window's own Escape, which would leave the Overview.
    window.addEventListener('keydown', keydown, true)
    return () => window.removeEventListener('keydown', keydown, true)
  }, [browsing, browse, close, calm])

  // A light goes from a task that just finished to where its grain falls.
  const finished = useRef<Set<string> | null>(null)
  useLayoutEffect(() => {
    const before = finished.current
    finished.current = new Set(history.map((item) => item.worker.id))
    if (!before || calm || !flights.current) return
    for (const item of history) {
      if (before.has(item.worker.id)) continue
      const to = horizon.current?.landing(item.worker.id)
      if (to) flyFrom(item.worker.id, to, hueOf(item.project), flights.current)
    }
  }, [history, calm])

  const state = !loaded
    ? null
    : waiting
      ? null
      : working
        ? 'clear'
        : history.length
          ? 'allDone'
          : 'empty'
  return (
    <main className="overview" ref={page} data-waiting={waiting > 0 || undefined}>
      <header className="overview-hud">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="sm"
              variant="ghost"
              className="overview-back"
              aria-label={t('overview.back')}
              onClick={() => showChat()}
            >
              <ArrowLeftIcon size={15} aria-hidden />
              <span>{t('overview.backShort')}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {t('overview.back')}
            <kbd className="ml-2 opacity-70">⌘ J</kbd>
          </TooltipContent>
        </Tooltip>
        {fleet ? <DeviceFilter /> : null}
        {working ? (
          <span className="overview-summary">{t('overview.runningCount', { count: working })}</span>
        ) : null}
        {waiting ? (
          <Button
            size="sm"
            variant="outline"
            className="overview-waiting"
            disabled={browsing}
            onClick={() => focusNextNeed(page.current, calm)}
          >
            {t('overview.waiting', { count: waiting })}
            <kbd>N</kbd>
          </Button>
        ) : null}
        <span className="overview-hud-space" />
        {kept.length ? <KeptWorktrees tasks={kept} /> : null}
      </header>
      <div className="overview-work" inert={browsing}>
        <div className="overview-scroll">
          <div className="overview-body" data-state={state ?? undefined}>
            {waiting ? (
              <NeedsYou needs={needs} asks={toApprove} deviceOf={deviceOf} now={now} />
            ) : null}
            {state ? (
              <div className="overview-state">
                <h1>{t(`overview.${state}`)}</h1>
                <p>{t(`overview.${state}Body`)}</p>
              </div>
            ) : null}
            {working ? (
              <InProgress tasks={running} busy={busy} asks={moving} deviceOf={deviceOf} now={now} />
            ) : null}
          </div>
        </div>
        <NewTask />
      </div>
      {browsing ? (
        <>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer shortcut; Escape and the close button do the same. */}
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: see above. */}
          <div className="overview-veil" onClick={close} />
          <div className="overview-drawer-space">
            <HistoryDrawer
              items={history}
              today={today}
              labels={labels}
              filter={filter}
              owners={owners}
              search={search}
              onFilter={setFilter}
              onClose={close}
            />
          </div>
        </>
      ) : null}
      <Horizon
        items={history}
        today={today}
        labels={labels}
        project={filter.project}
        opened={browsing ? filter.range : null}
        handle={horizon}
        onProject={(project) => setFilter((current) => ({ ...current, project }))}
        onOpen={browse}
      />
      <div className="overview-flights" ref={flights} aria-hidden />
    </main>
  )
}
