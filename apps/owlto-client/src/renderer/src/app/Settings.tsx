import { Button } from '@renderer/components/ui/button'
import {
  AppStoreIcon,
  ArchiveIcon,
  ArrowLeftIcon,
  BrainIcon,
  ChartIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FileCodeIcon,
  FolderIcon,
  GitBranchIcon,
  type IconComponent,
  InfoIcon,
  LaptopIcon,
  ScrollTextIcon,
  SlidersIcon,
  SparklesIcon,
  TerminalIcon,
  ToggleIcon
} from '@renderer/components/ui/icons'
import { ResizeHandle } from '@renderer/components/ui/resize-handle'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingsMemoryPane } from '../memory/SettingsMemory'
import { useRemoteRouterEnabled } from '../remote/enabled'
import { DevicesSettingsPane } from '../remote/SettingsDevices'
import { projectHue } from '../router/activity'
import { ProjectIcon } from '../router/ProjectIcon'
import { usePaneWidth } from '../router/pane-width'
import { UsageStatsPane } from '../usage/UsageStatsPane'
import { AgentsSettingsPane } from './SettingsAgents'
import { ArchivesSettingsPane } from './SettingsArchives'
import { DevToolsSettingsPane } from './SettingsDevTools'
import { FeaturesSettingsPane } from './SettingsFeatures'
import { GeneralSettingsPane } from './SettingsGeneral'
import { ProjectSettingsPane } from './SettingsProject'
import { ToolkitSettingsPane } from './SettingsToolkit'
import { WorkspaceSettingsPane } from './SettingsWorkspace'
import {
  type ProjectSettingsPage,
  projectSettingsPages,
  type SettingsTab,
  useAppStore
} from './store'

type TabEntry = {
  id: Exclude<SettingsTab, 'project' | 'workspace' | 'usage' | 'toolkit'>
  label: string
  icon: IconComponent
}

const TABS: TabEntry[] = [
  { id: 'general', label: 'general.title', icon: SlidersIcon },
  { id: 'agents', label: 'agents.title', icon: TerminalIcon },
  { id: 'memory', label: 'memory.title', icon: BrainIcon },
  { id: 'devTools', label: 'devTools.title', icon: FileCodeIcon },
  { id: 'archives', label: 'archives.title', icon: ArchiveIcon },
  { id: 'devices', label: 'remote.title', icon: LaptopIcon },
  { id: 'features', label: 'features.title', icon: ToggleIcon }
]

const PROJECT_PAGE_ICONS: Record<ProjectSettingsPage, IconComponent> = {
  general: InfoIcon,
  agents: TerminalIcon,
  git: GitBranchIcon,
  instructions: ScrollTextIcon,
  appStore: AppStoreIcon
}

/**
 * Every project, with the pages of the open one listed under it. Clicking the open project
 * folds its pages away; clicking another opens it on its general page.
 */
function ProjectsNav() {
  const { t } = useTranslation()
  const all = useAppStore((s) => s.projects)
  // The Apps project's settings live under Features → Mini apps.
  const projects = useMemo(() => all.filter((project) => project.fixed !== 'apps'), [all])
  const current = useAppStore((s) => (s.settingsTab === 'project' ? s.settingsProject : null))
  const showProjectSettings = useAppStore((s) => s.showProjectSettings)
  const [folded, setFolded] = useState(false)
  // Opening any project page, from here or the Projects sidebar, unfolds it again.
  useEffect(() => {
    if (current) setFolded(false)
  }, [current])
  if (!projects.length) return null
  return (
    <>
      <hr />
      <h2 className="owlto-settings-group">{t('projectSettings.group')}</h2>
      {projects.map((project) => {
        const selected = current?.projectId === project.id
        const open = selected && !folded
        const Chevron = open ? ChevronDownIcon : ChevronRightIcon
        return (
          <Fragment key={project.id}>
            <button
              type="button"
              className="router-sidebar-item owlto-settings-project"
              style={
                {
                  '--owl-c': projectHue(project.id, project.settings.color)
                } as React.CSSProperties
              }
              aria-expanded={open}
              onClick={() => {
                if (selected) setFolded(!folded)
                else showProjectSettings(project.id)
              }}
            >
              <ProjectIcon project={project} />
              <span>{project.name}</span>
              <Chevron size={16} className="owlto-settings-chevron" aria-hidden="true" />
            </button>
            {open ? (
              <ul
                className="owlto-settings-subnav"
                aria-label={t('projectSettings.pages', { project: project.name })}
              >
                {projectSettingsPages.map((page) => {
                  const Icon = PROJECT_PAGE_ICONS[page]
                  return (
                    <li key={page}>
                      <button
                        type="button"
                        className="router-sidebar-item"
                        aria-current={current?.page === page || undefined}
                        onClick={() => showProjectSettings(project.id, page)}
                      >
                        <Icon size={17} />
                        <span>{t(`projectSettings.page.${page}`)}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </Fragment>
        )
      })}
    </>
  )
}

type AgentPage = 'agents' | 'toolkit' | 'workspace' | 'usage'
/**
 * Sub-pages of the Agents entry: the agents, the skills and MCP servers they get,
 * the Workspace they run in, and their usage.
 */
const AGENT_PAGES: Array<{ id: AgentPage; label: string; icon: IconComponent }> = [
  { id: 'agents', label: 'agents.title', icon: TerminalIcon },
  { id: 'toolkit', label: 'toolkit.title', icon: SparklesIcon },
  { id: 'workspace', label: 'workspace.name', icon: FolderIcon },
  { id: 'usage', label: 'usageStats.title', icon: ChartIcon }
]
const isAgentPage = (tab: SettingsTab): tab is AgentPage =>
  AGENT_PAGES.some((page) => page.id === tab)

/**
 * The Agents entry, which folds open to its pages. Clicking it while one of them is open
 * folds them away; otherwise it opens the Agents page.
 */
function AgentsNav() {
  const { t } = useTranslation()
  const current = useAppStore((s) => s.settingsTab)
  const showSettings = useAppStore((s) => s.showSettings)
  const selected = isAgentPage(current)
  const [folded, setFolded] = useState(false)
  // Opening one of its pages from anywhere unfolds it again.
  useEffect(() => {
    if (selected) setFolded(false)
  }, [selected])
  const open = selected && !folded
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon
  return (
    <>
      <button
        type="button"
        className="router-sidebar-item"
        aria-expanded={open}
        onClick={() => (selected ? setFolded(!folded) : showSettings('agents'))}
      >
        <TerminalIcon size={17} />
        <span>{t('agents.title')}</span>
        <Chevron size={16} className="owlto-settings-chevron" aria-hidden="true" />
      </button>
      {open ? (
        <ul className="owlto-settings-subnav" aria-label={t('agents.title')}>
          {AGENT_PAGES.map((page) => (
            <li key={page.id}>
              <button
                type="button"
                className="router-sidebar-item"
                aria-current={current === page.id || undefined}
                onClick={() => showSettings(page.id)}
              >
                <page.icon size={17} />
                <span>{t(page.label)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
}

function SettingsNav() {
  const { t } = useTranslation()
  const current = useAppStore((s) => s.settingsTab)
  const showSettings = useAppStore((s) => s.showSettings)
  const fromGuide = useAppStore((s) => s.lastView === 'guide')
  const leaveSettings = useAppStore((s) => s.leaveSettings)
  // Shares the main sidebar's width, so switching to Settings keeps the same edge.
  const { width, handle } = usePaneWidth('sidebar', 'right')
  const remoteRouter = useRemoteRouterEnabled()
  const memoryPage = useAppStore((s) => s.settings.features.memoryPage)
  const tabs = TABS.filter(
    (tab) => (remoteRouter || tab.id !== 'devices') && (memoryPage || tab.id !== 'memory')
  )
  return (
    <nav
      className="router-sidebar owlto-settings-nav"
      style={{ width }}
      aria-label={t('settingsTitle')}
    >
      <div className="router-sidebar-head">
        <Button
          size="custom"
          variant="ghost"
          className="owlto-settings-back"
          onClick={leaveSettings}
        >
          <ArrowLeftIcon size={17} />
          {t(fromGuide ? 'guide.return' : 'back')}
        </Button>
      </div>
      <h1>{t('settingsTitle')}</h1>
      {tabs.map((tab) =>
        tab.id === 'agents' ? (
          <AgentsNav key={tab.id} />
        ) : (
          <button
            type="button"
            key={tab.id}
            className="router-sidebar-item"
            aria-current={tab.id === current || undefined}
            onClick={() => showSettings(tab.id)}
          >
            <tab.icon size={17} />
            <span>{t(tab.label)}</span>
          </button>
        )
      )}
      <ProjectsNav />
      <ResizeHandle {...handle} />
    </nav>
  )
}

const PANES: Record<SettingsTab, () => React.JSX.Element> = {
  general: GeneralSettingsPane,
  agents: AgentsSettingsPane,
  memory: SettingsMemoryPane,
  usage: UsageStatsPane,
  archives: ArchivesSettingsPane,
  devTools: DevToolsSettingsPane,
  features: FeaturesSettingsPane,
  project: ProjectSettingsPane,
  workspace: WorkspaceSettingsPane,
  toolkit: ToolkitSettingsPane,
  devices: DevicesSettingsPane
}

export function SettingsPage() {
  const openTab = useAppStore((s) => s.settingsTab)
  const memoryPage = useAppStore((s) => s.settings.features.memoryPage)
  const project = useAppStore((s) => s.settingsProject)
  // The Memory page is hidden until it is turned on in Features.
  const tab = openTab === 'memory' && !memoryPage ? 'general' : openTab
  const Pane = PANES[tab]
  const key = tab === 'project' && project ? `project:${project.projectId}:${project.page}` : tab
  return (
    <>
      <SettingsNav />
      <main className="owlto-settings-page">
        <div className="owlto-settings-drag" />
        {/* Keyed so each tab opens at its top. */}
        <div className="owlto-settings-scroll" key={key}>
          <div className="owlto-settings-content">
            <Pane />
          </div>
        </div>
      </main>
    </>
  )
}
