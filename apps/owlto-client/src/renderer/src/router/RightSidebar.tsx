import type { RightPanel } from '@owlto/sdk/shared/app'
import type { Card } from '@owlto/sdk/shared/cards'
import { IconButton } from '@renderer/components/ui/icon-button'
import { PlusIcon, SidebarRightIcon } from '@renderer/components/ui/icons'
import { ResizeHandle } from '@renderer/components/ui/resize-handle'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useMinuteClock, useRelativeTime } from '../app/relative-time'
import { useAppStore } from '../app/store'
import { AppStorePane } from '../app-store/AppStorePane'
import { ScheduledPane } from '../automations/ScheduledPane'
import { BrowserEmpty, BrowserPane } from '../browser/BrowserPane'
import { CardEditor } from '../cards/CardEditor'
import { plainExcerpt } from '../cards/list-groups'
import { NEW_CARD, useCardsStore } from '../cards/store'
import { FileViewerEmpty, FileViewerPane } from '../files/FileViewer'
import { MiniappsPane } from '../miniapps/MiniappsPane'
import { DeviceScope } from '../remote/device-scope'
import { SimulatorPane } from '../simulator/SimulatorPane'
import { WorkflowsPane } from '../workflows/WorkflowsPane'
import { ProjectsPane } from './ProjectsSidebar'
import { usePaneWidth } from './pane-width'
import { usePanelWorker } from './panel-worker'
import { RightLauncher, RightTabRow } from './RightTabs'
import type { RightTab } from './right-tab-list'
import { useRightTabs } from './right-tabs'
import { WorkerDetail } from './WorkerDetail'

/**
 * Opens and closes the right-hand sidebar from the window's top-right corner, whatever the view:
 * over the sidebar's head while it is open, and at the end of the title bar while it is closed.
 */
export function RightSidebarToggle() {
  const { t } = useTranslation()
  const open = useAppStore((s) => s.settings.layout.projectsOpen)
  const toggleProjects = useAppStore((s) => s.toggleProjects)
  const label = t(open ? 'router.hideRightSidebar' : 'router.showRightSidebar')
  return (
    <IconButton
      className="router-projects-toggle"
      label={label}
      tooltip={label}
      tooltipSide="bottom"
      aria-expanded={open}
      icon={<SidebarRightIcon size={18} />}
      onClick={toggleProjects}
    />
  )
}

const byUpdated = (a: Card, b: Card) =>
  b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)

/** The notes, newest first. A note opens right here, so the main view stays where it is. */
function CardsPane() {
  const { t } = useTranslation()
  const allCards = useCardsStore((s) => s.cards)
  const openCard = useCardsStore((s) => s.openCard)
  const now = useMinuteClock()
  const relative = useRelativeTime()
  const cards = useMemo(
    () => allCards.filter((card) => card.status === 'active').sort(byUpdated),
    [allCards]
  )
  return (
    <section className="router-right-pane" aria-label={t('router.panel.cards')}>
      <header>
        <h2>{t('router.panel.cards')}</h2>
        <IconButton
          size="sm"
          label={t('router.panel.newCard')}
          tooltip={t('router.panel.newCard')}
          tooltipSide="left"
          icon={<PlusIcon size={16} />}
          onClick={() => openCard(NEW_CARD)}
        />
      </header>
      {cards.length ? (
        <ul className="router-right-cards" aria-label={t('router.panel.cards')}>
          {cards.map((card) => (
            <li key={card.id}>
              <button type="button" onClick={() => openCard(card.id)}>
                <strong>{card.title}</strong>
                {card.body ? <span>{plainExcerpt(card.body, 160, true)}</span> : null}
                <small>
                  <time dateTime={card.updatedAt}>{relative(card.updatedAt, now)}</time>
                  {card.tags.slice(0, 3).map((tag) => (
                    <span key={tag}>#{tag}</span>
                  ))}
                </small>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>{t('router.panel.noCards')}</p>
      )}
    </section>
  )
}

/** A worker's conversation in its tab, from whichever device runs it. */
function WorkerTab({ workerId, device }: { workerId: string; device: string | null }) {
  const { t } = useTranslation()
  const target = useMemo(() => ({ workerId, device }), [workerId, device])
  const open = usePanelWorker(target)
  if (!open)
    return (
      <section className="router-right-pane right-tab-state" aria-busy>
        <p>{t('rightTabs.workerLoading')}</p>
      </section>
    )
  return (
    <DeviceScope value={open.device}>
      <WorkerDetail key={open.worker.id} {...open} />
    </DeviceScope>
  )
}

function ListPane({ panel }: { panel: RightPanel }) {
  switch (panel) {
    case 'appStore':
      return <AppStorePane />
    case 'miniapps':
      return <MiniappsPane />
    case 'simulator':
      return <SimulatorPane />
    case 'browser':
      return <BrowserEmpty />
    case 'files':
      return <FileViewerEmpty />
    case 'cards':
      return <CardsPane />
    case 'scheduled':
      return <ScheduledPane />
    case 'workflows':
      return <WorkflowsPane />
    case 'projects':
      return <ProjectsPane />
  }
}

function TabContent({ tab }: { tab: RightTab }) {
  const openCardId = useCardsStore((s) => s.openCardId)
  const editorSession = useCardsStore((s) => s.editorSession)
  switch (tab.kind) {
    case 'list':
      return <ListPane panel={tab.panel} />
    case 'worker':
      return <WorkerTab workerId={tab.workerId} device={tab.device} />
    case 'note':
      return openCardId === tab.cardId ? (
        <CardEditor key={editorSession} cardId={openCardId} />
      ) : null
    case 'file':
      return <FileViewerPane />
    case 'web':
      return <BrowserPane />
    case 'launcher':
      return <RightLauncher from={tab.key} />
  }
}

/**
 * The right-hand sidebar: browser-style tabs in its head, each showing a list or one worker,
 * note, file, or page. With no tab open it offers every kind of tab.
 */
export function RightSidebar() {
  const { t } = useTranslation()
  const tabs = useRightTabs((s) => s.tabs)
  const active = useRightTabs((s) => s.active)
  const tab = tabs.find((x) => x.key === active)
  // One width for every tab, so switching never resizes the sidebar.
  const { width, handle } = usePaneWidth('right', 'left')
  return (
    <aside className="router-projects" style={{ width }} aria-label={t('router.rightSidebar')}>
      <header className="router-projects-head">{tabs.length ? <RightTabRow /> : null}</header>
      {tab ? <TabContent tab={tab} /> : <RightLauncher />}
      <ResizeHandle {...handle} />
    </aside>
  )
}
