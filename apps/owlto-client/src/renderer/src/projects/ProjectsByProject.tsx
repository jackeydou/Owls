import { WORKSPACE_ID } from '@owlto/sdk/shared/workspace'
import { IconButton } from '@renderer/components/ui/icon-button'
import { FolderPlusIcon, SettingsIcon } from '@renderer/components/ui/icons'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { useWorkspaceStore } from '../app/workspace'
import { AssistantAvatar, useAssistant } from '../remote/assistant'
import { AddProjectMenu } from '../router/AddProjectMenu'
import { projectHue } from '../router/activity'
import { ProjectIcon } from '../router/ProjectIcon'
import type { ProjectGroup } from '../router/project-groups'
import { WorkspaceIcon } from '../router/WorkspaceIcon'
import { CardPath, cardStats, openProject, projectDescription } from './card-parts'
import { type MergedProject, mergeByProject, type ProjectPlace } from './merge-projects'

/**
 * One device's copy of a project on its card: the device, the folder there, and its counts.
 * Clicking opens the project on that device; settings live on each Mac, so only this Mac's
 * copy has the gear.
 */
function PlaceRow({ place, name }: { place: ProjectPlace; name: string }) {
  const { t } = useTranslation()
  const { group, project } = place
  const assistant = useAssistant(group.owner)
  const root = useWorkspaceStore((s) => s.listing?.root ?? '')
  const showSettings = useAppStore((s) => s.showSettings)
  const showProjectSettings = useAppStore((s) => s.showProjectSettings)
  const thisMac = group.owner === null
  const id = project?.id ?? WORKSPACE_ID
  // The Workspace folder is known for this Mac alone.
  const path = project ? project.path : thisMac ? root : ''
  const { threads, working, waiting } = cardStats(group, id)
  const device = assistant.deviceName
  const editLabel = t('projectsPage.editOn', { project: name, device })
  return (
    <li className="projects-place" data-offline={!group.online || undefined}>
      <button
        type="button"
        className="projects-place-main"
        aria-label={t('projectsPage.openOn', { project: name, device })}
        onClick={() => void openProject(id, group.owner)}
      >
        <span className="projects-place-device">
          <AssistantAvatar assistant={assistant} size={16} />
          <span>{device}</span>
          {group.online ? null : <em>{t('remote.status.offline')}</em>}
        </span>
        {path ? <CardPath path={path} /> : null}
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
      {thisMac ? (
        <IconButton
          size="sm"
          className="projects-card-edit"
          label={editLabel}
          tooltip={editLabel}
          icon={<SettingsIcon size={15} />}
          onClick={() => (project ? showProjectSettings(project.id) : showSettings('workspace'))}
        />
      ) : null}
    </li>
  )
}

/** One project's card: what it is, from the first device that has it, then every copy. */
function MergedCard({ entry }: { entry: MergedProject }) {
  const { t } = useTranslation()
  const lead = entry.places[0]?.project ?? null
  const isWorkspace = entry.key === 'workspace'
  const name = lead ? lead.name : t('workspace.name')
  const description = lead ? projectDescription(lead, t) : t('projectsPage.workspaceHint')
  const hue = lead ? projectHue(lead.id, lead.settings.color) : 'var(--color-muted-foreground)'
  return (
    <li
      className={
        isWorkspace ? 'projects-card projects-merged default' : 'projects-card projects-merged'
      }
      style={{ '--owl-c': hue } as React.CSSProperties}
    >
      <div className="projects-merged-head">
        <span className="projects-card-head">
          {lead ? <ProjectIcon project={lead} /> : <WorkspaceIcon />}
          <strong>{name}</strong>
          {isWorkspace ? (
            <span className="projects-card-badge">{t('projectsPage.default')}</span>
          ) : null}
        </span>
        <span className={description ? 'projects-card-body' : 'projects-card-body muted'}>
          {description ?? t('projectsPage.noDescription')}
        </span>
      </div>
      <ul className="projects-places" aria-label={t('projectsPage.devicesOf', { project: name })}>
        {entry.places.map((place) => (
          <PlaceRow key={place.group.device ?? 'viewed'} place={place} name={name} />
        ))}
      </ul>
    </li>
  )
}

/**
 * The Projects page grouped by project: one card per project, listing every device that has
 * it and the folder it uses there. Devices store projects apart, so copies match by name.
 */
export function ProjectsByProject({ groups }: { groups: readonly ProjectGroup[] }) {
  const { t } = useTranslation()
  const merged = mergeByProject(groups)
  const added = groups.some((group) => group.projects.some((project) => !project.fixed))
  return (
    <ul className="projects-grid" aria-label={t('projectsPage.list')}>
      {merged.map((entry) => (
        <MergedCard key={entry.key} entry={entry} />
      ))}
      {added ? null : (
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
