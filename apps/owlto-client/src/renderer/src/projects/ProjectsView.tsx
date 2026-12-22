import type { Project } from '@owlto/sdk/shared/app'
import { APPS_PROJECT_DESCRIPTION } from '@owlto/sdk/shared/projects'
import { isInPlay } from '@owlto/sdk/shared/worker-map'
import { WORKSPACE_ID } from '@owlto/sdk/shared/workspace'
import { IconButton } from '@renderer/components/ui/icon-button'
import { FolderPlusIcon, SettingsIcon } from '@renderer/components/ui/icons'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { useWorkspaceStore } from '../app/workspace'
import { AssistantAvatar, useAssistant } from '../remote/assistant'
import { viewingDevice } from '../remote/viewing'
import { AddProjectMenu } from '../router/AddProjectMenu'
import { isWaitingOnUser, isWorking, projectHue } from '../router/activity'
import { threadHome } from '../router/homes'
import { ProjectIcon } from '../router/ProjectIcon'
import { useWorkspaceRefresh } from '../router/ProjectsSidebar'
import { type ProjectGroup, useProjectGroups } from '../router/project-groups'
import { WorkspaceIcon } from '../router/WorkspaceIcon'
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

/** Thread and worker counts for one card, from the same homes the map and sidebar use. */
function cardStats(group: ProjectGroup, id: string) {
  const threads = group.routers.filter(
    (r) => r.itemCount && !r.archivedAt && threadHome(r.projectId) === id
  ).length
  const mine = (group.workers.get(id) ?? []).filter(isInPlay)
  return {
    threads,
    working: mine.filter(isWorking).length,
    waiting: mine.filter(isWaitingOnUser).length
  }
}

/**
 * A folder path on one line. A long one loses the middle, not the end, so the folder's own
 * name stays readable; hovering shows the whole path.
 */
function CardPath({ path }: { path: string }) {
  const cut = path.lastIndexOf('/', path.length - 2)
  const head = cut > 0 ? path.slice(0, cut) : ''
  const tail = cut > 0 ? path.slice(cut) : path
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <code className="projects-card-path">
          {head ? <span className="head">{head}</span> : null}
          <span className="tail">{tail}</span>
        </code>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="break-all">
        {path}
      </TooltipContent>
    </Tooltip>
  )
}

/** Opens a project's latest thread on its device, switching the window there first. */
async function openProject(id: string, owner: string | null) {
  const { viewDevice } = useAppStore.getState()
  if (viewingDevice() !== owner) await viewDevice(owner)
  useAppStore.getState().showChat(id)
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
        {group.device ? <CardDevice group={group} /> : null}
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

/** Which device a card's project lives on, shown in the card in fleet mode. */
function CardDevice({ group }: { group: ProjectGroup }) {
  const { t } = useTranslation()
  const assistant = useAssistant(group.owner)
  const name =
    assistant.name === assistant.deviceName
      ? assistant.name
      : t('remote.assistantOn', { name: assistant.name, device: assistant.deviceName })
  return (
    <span className="projects-card-device" data-offline={!group.online || undefined}>
      <AssistantAvatar assistant={assistant} size={16} />
      <span>{name}</span>
      {group.online ? null : <em>{t('remote.status.offline')}</em>}
    </span>
  )
}

/** One device's card entries: the Workspace first as the default, then each project. */
function useGroupEntries(group: ProjectGroup): CardEntry[] {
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
    // The Apps project's built-in description is for the Router; people read it in their language.
    description:
      project.fixed === 'apps' && project.settings.description === APPS_PROJECT_DESCRIPTION
        ? t('projectsPage.appsHint')
        : project.settings.description.trim() || null,
    icon: <ProjectIcon project={project} />,
    hue: projectHue(project.id, project.settings.color),
    isDefault: false,
    onEdit: thisMac ? () => showProjectSettings(project.id) : null
  })
  return [workspace, ...group.projects.map(entry)]
}

/** One device's cards, laid straight into the shared grid. */
function GroupCards({ group }: { group: ProjectGroup }) {
  const entries = useGroupEntries(group)
  return entries.map((entry) => <ProjectCard key={entry.id} entry={entry} group={group} />)
}

/**
 * The Projects page: the Workspace first as the default, then each project, as cards in one
 * grid. With paired devices it follows the map's device order and filter, and each card names
 * its device.
 */
export function ProjectsView() {
  const { t } = useTranslation()
  const groups = useProjectGroups()
  useWorkspaceRefresh()
  const mine = groups.find((group) => group.owner === null)
  const showEmpty = mine ? !mine.projects.some((project) => !project.fixed) : false
  return (
    <main className="owlto-chat projects-view">
      <header className="owlto-topbar router-topbar">
        <div className="router-thread-heading">
          <strong>{t('projectsPage.title')}</strong>
          <span>{t('projectsPage.subtitle')}</span>
        </div>
        <div className="owlto-topbar-actions">
          <AddProjectMenu labeled />
        </div>
      </header>
      <div className="projects-body">
        <ul className="projects-grid" aria-label={t('projectsPage.list')}>
          {groups.map((group) => (
            <GroupCards key={group.device ?? 'viewed'} group={group} />
          ))}
          {/* The Apps project is always there, so only a project the user added hides the offer. */}
          {showEmpty ? (
            <li className="projects-empty">
              <FolderPlusIcon size={22} aria-hidden />
              <strong>{t('projectsPage.emptyTitle')}</strong>
              <p>{t('projectsPage.emptyBody')}</p>
              <AddProjectMenu labeled />
            </li>
          ) : null}
        </ul>
      </div>
    </main>
  )
}
