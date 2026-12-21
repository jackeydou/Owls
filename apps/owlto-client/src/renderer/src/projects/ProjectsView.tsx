import type { Project } from '@owlto/sdk/shared/app'
import { WORKSPACE_ID } from '@owlto/sdk/shared/workspace'
import { IconButton } from '@renderer/components/ui/icon-button'
import { FolderIcon, FolderPlusIcon, LaptopIcon, SettingsIcon } from '@renderer/components/ui/icons'
import { SegmentedControl } from '@renderer/components/ui/segmented-control'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { useWorkspaceStore } from '../app/workspace'
import { AssistantAvatar, useAssistant } from '../remote/assistant'
import { AddProjectMenu } from '../router/AddProjectMenu'
import { projectHue } from '../router/activity'
import { ProjectIcon } from '../router/ProjectIcon'
import { useWorkspaceRefresh } from '../router/ProjectsSidebar'
import { type ProjectGroup, useProjectGroups } from '../router/project-groups'
import { WorkspaceIcon } from '../router/WorkspaceIcon'
import { CardPath, cardStats, openProject, projectDescription } from './card-parts'
import { ProjectsByProject } from './ProjectsByProject'
import './projects.css'

type CardEntry = {
  /** The project id, or the Workspace's. */
  id: string
  name: string
  path: string
  description: string | null
  icon: React.ReactNode
  hue: string
  isDefault: boolean
  /** Settings live on this Mac, so another device's cards have none. */
  onEdit: (() => void) | null
}

function ProjectCard({ entry, group }: { entry: CardEntry; group: ProjectGroup }) {
  const { t } = useTranslation()
  const { threads, working, waiting } = cardStats(group, entry.id)
  const editLabel = t('projectsPage.edit', { project: entry.name })
  return (
    <li
      className={entry.isDefault ? 'projects-card default' : 'projects-card'}
      style={{ '--owl-c': entry.hue } as React.CSSProperties}
    >
      <button
        type="button"
        className="projects-card-main"
        aria-label={t('projectsPage.open', { project: entry.name })}
        onClick={() => void openProject(entry.id, group.owner)}
      >
        <span className="projects-card-head">
          {entry.icon}
          <strong>{entry.name}</strong>
          {entry.isDefault ? (
            <span className="projects-card-badge">{t('projectsPage.default')}</span>
          ) : null}
        </span>
        {entry.path ? <CardPath path={entry.path} /> : null}
        <span className={entry.description ? 'projects-card-body' : 'projects-card-body muted'}>
          {entry.description ?? t('projectsPage.noDescription')}
        </span>
        <span className="projects-card-stats">
          <span>
            {threads ? t('projectsPage.threads', { count: threads }) : t('projectsPage.noThreads')}
          </span>
          {working ? (
            <span className="run">{t('projectsPage.working', { count: working })}</span>
          ) : null}
          {waiting ? (
            <span className="wait">{t('projectsPage.waiting', { count: waiting })}</span>
          ) : null}
        </span>
      </button>
      {entry.onEdit ? (
        <IconButton
          size="sm"
          className="projects-card-edit"
          label={editLabel}
          tooltip={editLabel}
          icon={<SettingsIcon size={15} />}
          onClick={entry.onEdit}
        />
      ) : null}
    </li>
  )
}

/** One device's cards: the Workspace first as the default, then each project. */
function GroupGrid({ group }: { group: ProjectGroup }) {
  const { t } = useTranslation()
  const showSettings = useAppStore((s) => s.showSettings)
  const showProjectSettings = useAppStore((s) => s.showProjectSettings)
  const root = useWorkspaceStore((s) => s.listing?.root ?? '')
  const thisMac = group.owner === null
  const workspace: CardEntry = {
    id: WORKSPACE_ID,
    name: t('workspace.name'),
    // The Workspace folder is known for this Mac alone.
    path: thisMac ? root : '',
    description: t('projectsPage.workspaceHint'),
    icon: <WorkspaceIcon />,
    hue: 'var(--color-muted-foreground)',
    isDefault: true,
    onEdit: thisMac ? () => showSettings('workspace') : null
  }
  const entry = (project: Project): CardEntry => ({
    id: project.id,
    name: project.name,
    path: project.path,
    description: projectDescription(project, t),
    icon: <ProjectIcon project={project} />,
    hue: projectHue(project.id, project.settings.color),
    isDefault: false,
    onEdit: thisMac ? () => showProjectSettings(project.id) : null
  })
  return (
    <ul
      className="projects-grid"
      aria-label={
        group.device ? t('projectsPage.deviceList', { device: group.name }) : t('projectsPage.list')
      }
    >
      <ProjectCard entry={workspace} group={group} />
      {group.projects.map((project) => (
        <ProjectCard key={project.id} entry={entry(project)} group={group} />
      ))}
      {/* The Apps project is always there, so only a project the user added hides the offer. */}
      {group.projects.some((project) => !project.fixed) || !thisMac ? null : (
        <li className="projects-empty">
          <FolderPlusIcon size={22} aria-hidden />
          <strong>{t('projectsPage.emptyTitle')}</strong>
          <p>{t('projectsPage.emptyBody')}</p>
          <AddProjectMenu labeled />
        </li>
      )}
    </ul>
  )
}

/** A device's heading on the page in fleet mode: its glyph and name, and whether it is offline. */
function DeviceHeading({ group }: { group: ProjectGroup }) {
  const { t } = useTranslation()
  const assistant = useAssistant(group.owner)
  const name =
    assistant.name === assistant.deviceName
      ? assistant.name
      : t('remote.assistantOn', { name: assistant.name, device: assistant.deviceName })
  return (
    <h2 className="projects-device" data-offline={!group.online || undefined}>
      <AssistantAvatar assistant={assistant} size={18} />
      <span>{name}</span>
      {group.online ? null : <em>{t('remote.status.offline')}</em>}
    </h2>
  )
}

/** Switches the page between one group per device and one card per project; saved with the layout. */
function GroupingToggle() {
  const { t } = useTranslation()
  const view = useAppStore((s) => s.settings.layout.projectsView)
  const setProjectsView = useAppStore((s) => s.setProjectsView)
  return (
    <SegmentedControl
      label={t('projectsPage.groupBy')}
      value={view}
      onValueChange={setProjectsView}
      options={[
        { value: 'project', label: t('projectsPage.byProject'), icon: <FolderIcon size={14} /> },
        { value: 'device', label: t('projectsPage.byDevice'), icon: <LaptopIcon size={14} /> }
      ]}
    />
  )
}

/**
 * The Projects page: the Workspace first as the default, then each project, as cards. With
 * paired devices it follows the map, one group per device in the device filter, or, when the
 * user picks it, one card per project listing every device that has it.
 */
export function ProjectsView() {
  const { t } = useTranslation()
  const groups = useProjectGroups()
  const view = useAppStore((s) => s.settings.layout.projectsView)
  useWorkspaceRefresh()
  // Outside fleet mode there is one device, so both groupings are the same list.
  const fleet = groups.some((group) => group.device)
  return (
    <main className="owlto-chat projects-view">
      <header className="owlto-topbar router-topbar">
        <div className="router-thread-heading">
          <strong>{t('projectsPage.title')}</strong>
          <span>{t('projectsPage.subtitle')}</span>
        </div>
        <div className="owlto-topbar-actions">
          {fleet ? <GroupingToggle /> : null}
          <AddProjectMenu labeled />
        </div>
      </header>
      <div className="projects-body">
        {fleet && view === 'project' ? (
          <ProjectsByProject groups={groups} />
        ) : (
          groups.map((group) =>
            group.device ? (
              <section key={group.device} className="projects-device-group">
                <DeviceHeading group={group} />
                <GroupGrid group={group} />
              </section>
            ) : (
              <GroupGrid key="viewed" group={group} />
            )
          )
        )}
      </div>
    </main>
  )
}
