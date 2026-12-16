import { IconButton } from '@renderer/components/ui/icon-button'
import { AlertCircleIcon, ClockIcon, SidebarLeftIcon, XIcon } from '@renderer/components/ui/icons'
import { ResizeHandle } from '@renderer/components/ui/resize-handle'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { failureMessage } from '../app/failures'
import { SettingsPage } from '../app/Settings'
import { useAppStore } from '../app/store'
import { watchAppStore } from '../app-store/store'
import { AutomationsView } from '../automations/AutomationsView'
import { watchBrowser } from '../browser/store'
import { CaptureDialog, SendCardsDialog } from '../cards/CardDialogs'
import { CardsView } from '../cards/CardsView'
import { useCardsStore, watchCards } from '../cards/store'
import { FeedbackButton } from '../feedback/FeedbackButton'
import { watchDreaming } from '../memory/dreaming'
import { GuideEntry } from '../onboarding/GuideEntry'
import { Onboarding } from '../onboarding/Onboarding'
import { showGuideEntry } from '../onboarding/visibility'
import { ProjectsView } from '../projects/ProjectsView'
import { watchSimulator } from '../simulator/store'
import { ForwardDialog } from './ForwardDialog'
import { MapView } from './map/MapView'
import { usePaneWidth } from './pane-width'
import { RightSidebar, RightSidebarToggle } from './RightSidebar'
import { RouterChat } from './RouterChat'
import { RouterDetail } from './RouterDetail'
import { Sidebar } from './Sidebar'
import { useViewedSingleThread } from './single-thread'
import { useRouterStore } from './store'
import './router.css'

/** The thread's details beside the view; a worker's conversation opens in the right sidebar. */
function Panel() {
  const router = useRouterStore((s) => {
    const panel = s.panel
    return panel?.kind === 'router' ? s.routers.find((r) => r.id === panel.routerId) : undefined
  })
  const open = useRouterStore((s) => s.panel?.kind === 'router')
  return open ? <RouterDetail router={router} /> : null
}
/** The stage around the current view and its details panel, whose width it owns. */
function Stage({
  sidebarHidden,
  projectsHidden
}: {
  sidebarHidden: boolean
  projectsHidden: boolean
}) {
  // Turning Notes off returns to the thread instead of a page with no way back.
  const view = useAppStore((s) =>
    s.view === 'cards' && !s.settings.features.notes ? 'chat' : s.view
  )
  const threadId = useAppStore((s) => s.threadId)
  const single = useViewedSingleThread()
  const showEntry = useAppStore((s) => showGuideEntry(s.settings, s.view))
  const panelOpen = useRouterStore((s) => s.panel?.kind === 'router')
  const { width, handle } = usePaneWidth('panel', 'left')
  return (
    <div
      className={[
        'router-stage',
        showEntry ? 'has-guide' : null,
        sidebarHidden ? 'sidebar-hidden' : null,
        projectsHidden ? 'projects-hidden' : null
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ '--owl-panel-width': `${width}px` } as React.CSSProperties}
    >
      {view === 'guide' ? (
        <Onboarding />
      ) : view === 'map' ? (
        <MapView />
      ) : view === 'cards' ? (
        <CardsView />
      ) : view === 'projects' ? (
        <ProjectsView />
      ) : view === 'automations' ? (
        <AutomationsView />
      ) : (
        <RouterChat key={single ? 'merged' : (threadId ?? 'new')} />
      )}
      {view === 'cards' || view === 'guide' ? null : <Panel />}
      {/* A sibling over the panel's left edge, so neither detail view has to carry it. */}
      {panelOpen && view !== 'guide' ? (
        <ResizeHandle {...handle} className="router-panel-resize" />
      ) : null}
      {showEntry ? <GuideEntry /> : null}
    </div>
  )
}
function ActionError() {
  const { t } = useTranslation()
  const error = useRouterStore((s) => s.error)
  const queued = useRouterStore((s) => s.queued)
  const clearError = useRouterStore((s) => s.clearError)
  if (!error && queued)
    return (
      <div className="owlto-error-toast is-info" role="status">
        <ClockIcon size={18} />
        <span>{t('remote.queued')}</span>
        <IconButton
          size="sm"
          label={t('dismissError')}
          icon={<XIcon size={16} />}
          onClick={clearError}
        />
      </div>
    )
  if (!error) return null
  return (
    <div className="owlto-error-toast" role="alert">
      <AlertCircleIcon size={18} />
      <span>{failureMessage(error)}</span>
      <IconButton
        size="sm"
        label={t('dismissError')}
        icon={<XIcon size={16} />}
        onClick={clearError}
      />
    </div>
  )
}
/** Keys whose ⌘ shortcuts the macOS application menu owns there; see main/app/menu.ts. */
const MENU_SHORTCUTS = new Set(window.owltoPlatform === 'darwin' ? [',', 'b', 'n', 'j', 'k'] : [])
/** Backs out one level at a time: Settings, then an open note or details, then the map. */
function stepBack() {
  const { panel, showPanel } = useRouterStore.getState()
  const { view, showChat, leaveSettings } = useAppStore.getState()
  if (view === 'guide') return void useAppStore.getState().leaveGuide()
  const cards = useCardsStore.getState()
  if (view !== 'settings' && cards.openCardId) {
    // Escape in a note's fields leaves the field, so an unsaved edit is not closed away.
    const focused = document.activeElement
    if (focused instanceof HTMLElement && focused.closest('.card-editor')) return focused.blur()
    return cards.openCard(null)
  }
  if (view === 'cards') {
    if (cards.selected.length) cards.setSelected([])
    return
  }
  if (view === 'settings') leaveSettings()
  else if (panel) showPanel(null)
  else if (view === 'map') showChat()
}
export function RouterShell() {
  const { t } = useTranslation()
  const view = useAppStore((s) => s.view)
  const collapsed = useAppStore((s) => s.settings.sidebarCollapsed)
  const projectsOpen = useAppStore((s) => s.settings.layout.projectsOpen) && view !== 'guide'
  const toggleSidebar = useAppStore((s) => s.toggleSidebar)
  const sidebarLabel = t(collapsed ? 'router.showSidebar' : 'router.hideSidebar')
  useEffect(() => watchCards(), [])
  useEffect(() => watchDreaming(), [])
  useEffect(() => watchBrowser(), [])
  useEffect(() => watchSimulator(), [])
  useEffect(() => watchAppStore(), [])
  // A worker's conversation and an open note live in the right sidebar, one at a time, so
  // opening either from anywhere opens the sidebar and closes the other.
  useEffect(() => {
    const offWorkers = useRouterStore.subscribe((state, prev) => {
      if (state.panel?.kind !== 'worker' || state.panel === prev.panel) return
      const cards = useCardsStore.getState()
      if (cards.openCardId) cards.openCard(null)
      useAppStore.getState().openRightSidebar()
    })
    const offCards = useCardsStore.subscribe((state, prev) => {
      if (!state.openCardId || state.editorSession === prev.editorSession) return
      const router = useRouterStore.getState()
      if (router.panel?.kind === 'worker') router.showPanel(null)
      useAppStore.getState().openRightSidebar()
    })
    return () => {
      offWorkers()
      offCards()
    }
  }, [])
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) return stepBack()
      if (!(event.metaKey || event.ctrlKey)) return
      if (MENU_SHORTCUTS.has(event.key.toLowerCase())) return
      const { view, showMap, showChat, showCards, showSettings, toggleSidebar, newThread } =
        useAppStore.getState()
      if (event.key === ',') {
        event.preventDefault()
        showSettings()
      }
      if (event.key.toLowerCase() === 'b') {
        event.preventDefault()
        // Settings' navigation is its only way between tabs, so it can't be hidden.
        if (view !== 'settings') toggleSidebar()
      }
      if (event.key.toLowerCase() === 'n') {
        event.preventDefault()
        newThread()
      }
      if (event.key.toLowerCase() === 'j') {
        event.preventDefault()
        if (view === 'map') showChat()
        else showMap()
      }
      if (
        event.key.toLowerCase() === 'k' &&
        !event.shiftKey &&
        useAppStore.getState().settings.features.notes
      ) {
        event.preventDefault()
        if (view === 'cards') showChat()
        else showCards()
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [])
  if (view === 'settings') {
    return (
      <>
        <SettingsPage />
        <ActionError />
      </>
    )
  }
  return (
    <>
      {collapsed ? null : <Sidebar />}
      <Stage sidebarHidden={collapsed} projectsHidden={!projectsOpen} />
      {projectsOpen ? <RightSidebar /> : null}
      {/* The toggles stay after the stage and the sidebars: Chromium applies app regions in
          document order, whatever the z-index, so a title bar later in the DOM would turn them
          back into drag areas. */}
      <IconButton
        className="router-sidebar-toggle"
        label={sidebarLabel}
        tooltip={sidebarLabel}
        tooltipSide="bottom"
        icon={<SidebarLeftIcon size={18} />}
        onClick={toggleSidebar}
      />
      {view !== 'guide' ? (
        <>
          <FeedbackButton />
          <RightSidebarToggle />
        </>
      ) : null}
      <ForwardDialog />
      <CaptureDialog />
      <SendCardsDialog />
      <ActionError />
    </>
  )
}
