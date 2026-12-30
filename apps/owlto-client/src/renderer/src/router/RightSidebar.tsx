import type { RightPanel } from '@owlto/sdk/shared/app'
import type { Card } from '@owlto/sdk/shared/cards'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  AutomationIcon,
  CardsIcon,
  FileCodeIcon,
  FlowIcon,
  FolderIcon,
  FolderOpenTiltIcon,
  GlobeIcon,
  MiniappIcon,
  PlusIcon,
  SidebarRightIcon,
  SmartphoneIcon
} from '@renderer/components/ui/icons'
import { ResizeHandle } from '@renderer/components/ui/resize-handle'
import { type ReactNode, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useMinuteClock, useRelativeTime } from '../app/relative-time'
import { useAppStore } from '../app/store'
import { AppStorePane, AppStoreTabIcon, useAppStoreTabVisible } from '../app-store/AppStorePane'
import { ScheduledPane } from '../automations/ScheduledPane'
import { BrowserPane } from '../browser/BrowserPane'
import { CardEditor, NEW_CARD } from '../cards/CardEditor'
import { plainExcerpt } from '../cards/list-groups'
import { useCardsStore } from '../cards/store'
import { FileViewerPane } from '../files/FileViewer'
import { MiniappsPane } from '../miniapps/MiniappsPane'
import { DeviceScope } from '../remote/device-scope'
import { SimulatorPane } from '../simulator/SimulatorPane'
import { WorkflowsPane } from '../workflows/WorkflowsPane'
import { ProjectsPane } from './ProjectsSidebar'
import { usePaneWidth } from './pane-width'
import { usePanelWorker } from './panel-worker'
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

function PanelTab({
  panel,
  current,
  icon
}: {
  panel: RightPanel
  /** The tab whose list shows, or null while a worker's conversation covers the lists. */
  current: RightPanel | null
  icon: ReactNode
}) {
  const { t } = useTranslation()
  const showRightPanel = useAppStore((s) => s.showRightPanel)
  const label = t(`router.panel.${panel}`)
  return (
    <IconButton
      className="router-right-tab"
      label={label}
      tooltip={label}
      tooltipSide="bottom"
      aria-pressed={panel === current}
      icon={icon}
      onClick={() => showRightPanel(panel)}
    />
  )
}

/** The right-hand sidebar: one list at a time, picked from the icons in its head. */
export function RightSidebar() {
  const { t } = useTranslation()
  const tab = useAppStore((s) => s.settings.layout.rightPanel)
  const open = usePanelWorker()
  const worker = open?.worker
  const openCardId = useCardsStore((s) => s.openCardId)
  const editorSession = useCardsStore((s) => s.editorSession)
  // An open worker covers the lists until the user goes back or picks a tab; an open note
  // covers them the same way, under the Notes tab.
  const miniapps = useAppStore((s) => s.settings.features.miniapps)
  // A saved Mini apps tab falls back to Projects while Mini apps are off.
  const notesOn = useAppStore((s) => s.settings.features.notes)
  const workflowsOn = useAppStore((s) => s.settings.features.workflows)
  // Saved tabs of features turned off fall back to Projects.
  const saved =
    (tab === 'miniapps' && !miniapps) ||
    (tab === 'cards' && !notesOn) ||
    (tab === 'workflows' && !workflowsOn)
      ? 'projects'
      : tab
  const panel = worker ? null : openCardId && notesOn ? 'cards' : saved
  // One width for every tab and an open worker, so switching never resizes the sidebar.
  const { width, handle } = usePaneWidth('right', 'left')
  const appStoreTab = useAppStoreTabVisible() || panel === 'appStore'
  return (
    <aside className="router-projects" style={{ width }} aria-label={t('router.rightSidebar')}>
      <header className="router-projects-head">
        <nav className="router-right-tabs" aria-label={t('router.rightSidebar')}>
          <PanelTab
            panel="projects"
            current={panel}
            icon={
              panel === 'projects' ? <FolderOpenTiltIcon size={18} /> : <FolderIcon size={18} />
            }
          />
          <PanelTab panel="scheduled" current={panel} icon={<AutomationIcon size={18} />} />
          {workflowsOn ? (
            <PanelTab panel="workflows" current={panel} icon={<FlowIcon size={18} />} />
          ) : null}
          {notesOn ? (
            <PanelTab panel="cards" current={panel} icon={<CardsIcon size={18} />} />
          ) : null}
          <PanelTab panel="files" current={panel} icon={<FileCodeIcon size={18} />} />
          <PanelTab panel="browser" current={panel} icon={<GlobeIcon size={18} />} />
          <PanelTab panel="simulator" current={panel} icon={<SmartphoneIcon size={18} />} />
          {miniapps ? (
            <PanelTab panel="miniapps" current={panel} icon={<MiniappIcon size={18} />} />
          ) : null}
          {appStoreTab ? (
            <PanelTab panel="appStore" current={panel} icon={<AppStoreTabIcon />} />
          ) : null}
        </nav>
      </header>
      {open ? (
        <DeviceScope value={open.device}>
          <WorkerDetail key={open.worker.id} {...open} />
        </DeviceScope>
      ) : openCardId && notesOn ? (
        <CardEditor key={editorSession} cardId={openCardId} />
      ) : panel === 'appStore' ? (
        <AppStorePane />
      ) : panel === 'miniapps' ? (
        <MiniappsPane />
      ) : panel === 'simulator' ? (
        <SimulatorPane />
      ) : panel === 'browser' ? (
        <BrowserPane />
      ) : panel === 'files' ? (
        <FileViewerPane />
      ) : panel === 'cards' ? (
        <CardsPane />
      ) : panel === 'scheduled' ? (
        <ScheduledPane />
      ) : panel === 'workflows' ? (
        <WorkflowsPane />
      ) : (
        <ProjectsPane />
      )}
      <ResizeHandle {...handle} />
    </aside>
  )
}
