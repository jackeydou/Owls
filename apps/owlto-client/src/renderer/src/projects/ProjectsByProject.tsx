import { WORKSPACE_ID } from '@owlto/sdk/shared/workspace'
import { Button } from '@renderer/components/ui/button'
import { IconButton } from '@renderer/components/ui/icon-button'
import { ArrowLeftIcon, FolderPlusIcon, SettingsIcon } from '@renderer/components/ui/icons'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import type { TFunction } from 'i18next'
import { useState } from 'react'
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

type Stats = { threads: number; working: number; waiting: number }

const placeId = (place: ProjectPlace) => place.project?.id ?? WORKSPACE_ID
const placeStats = (place: ProjectPlace): Stats => cardStats(place.group, placeId(place))

/** What a merged project shows, taken from the first device that has it. */
function describe(entry: MergedProject, t: TFunction) {
  const lead = entry.places[0]?.project ?? null
  return {
    lead,
    isWorkspace: entry.key === 'workspace',
    name: lead ? lead.name : t('workspace.name'),
    description: lead ? projectDescription(lead, t) : t('projectsPage.workspaceHint'),
    hue: lead ? projectHue(lead.id, lead.settings.color) : 'var(--color-muted-foreground)'
  }
}

/** Threads, workers at work, and workers waiting on the user, as one line. */
function StatsLine({ stats }: { stats: Stats }) {
  const { t } = useTranslation()
  return (
    <span className="projects-card-stats">
      <span>
        {stats.threads
          ? t('projectsPage.threads', { count: stats.threads })
          : t('projectsPage.noThreads')}
      </span>
      {stats.working ? (
        <span className="run">{t('projectsPage.working', { count: stats.working })}</span>
      ) : null}
      {stats.waiting ? (
        <span className="wait">{t('projectsPage.waiting', { count: stats.waiting })}</span>
      ) : null}
    </span>
  )
}

/** A device's owl on a card, named on hover; an offline device's owl is dimmed. */
function DeviceGlyph({ place }: { place: ProjectPlace }) {
  const { t } = useTranslation()
  const assistant = useAssistant(place.group.owner)
  const name = place.group.online
    ? assistant.deviceName
    : t('projectsPage.deviceOffline', { device: assistant.deviceName })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="projects-glyph" data-offline={!place.group.online || undefined}>
          <AssistantAvatar assistant={assistant} size={18} label={name} />
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom">{name}</TooltipContent>
    </Tooltip>
  )
}

/**
 * One project's card: what it is, the owls of the devices that have it, and the counts of all
 * of them together. Clicking it opens the project's details.
 */
function MergedCard({ entry, onOpen }: { entry: MergedProject; onOpen: () => void }) {
  const { t } = useTranslation()
  const { lead, isWorkspace, name, description, hue } = describe(entry, t)
  const total = entry.places.map(placeStats).reduce<Stats>(
    (sum, s) => ({
      threads: sum.threads + s.threads,
      working: sum.working + s.working,
      waiting: sum.waiting + s.waiting
    }),
    { threads: 0, working: 0, waiting: 0 }
  )
  return (
    <li
      className={isWorkspace ? 'projects-card default' : 'projects-card'}
      style={{ '--owl-c': hue } as React.CSSProperties}
    >
      <button
        type="button"
        className="projects-card-main"
        aria-label={t('projectsPage.details', { project: name })}
        onClick={onOpen}
      >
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
        <span className="projects-card-foot">
          <span className="projects-glyphs">
            {entry.places.map((place) => (
              <DeviceGlyph key={place.group.device ?? 'viewed'} place={place} />
            ))}
          </span>
          <StatsLine stats={total} />
        </span>
      </button>
    </li>
  )
}

/**
 * One device's copy on the details page: the device and whether it is online, the folder it
 * uses, its counts, and a way in. Settings live on each Mac, so only this Mac's has the gear.
 */
function PlaceRow({ place, name }: { place: ProjectPlace; name: string }) {
  const { t } = useTranslation()
  const { group, project } = place
  const assistant = useAssistant(group.owner)
  const root = useWorkspaceStore((s) => s.listing?.root ?? '')
  const showSettings = useAppStore((s) => s.showSettings)
  const showProjectSettings = useAppStore((s) => s.showProjectSettings)
  const thisMac = group.owner === null
  // The Workspace folder is known for this Mac alone.
  const path = project ? project.path : thisMac ? root : ''
  const device = assistant.deviceName
  const editLabel = t('projectsPage.editOn', { project: name, device })
  return (
    <li className="projects-place" data-offline={!group.online || undefined}>
      <AssistantAvatar assistant={assistant} size={28} />
      <div className="projects-place-info">
        <span className="projects-place-device">
          <strong>{device}</strong>
          {thisMac ? <em>{t('projectsPage.thisMac')}</em> : null}
          {group.online ? null : <em>{t('remote.status.offline')}</em>}
        </span>
        {path ? (
          <CardPath path={path} />
        ) : (
          <span className="projects-place-nopath">{t('projectsPage.pathUnknown')}</span>
        )}
        <StatsLine stats={placeStats(place)} />
      </div>
      <div className="projects-place-actions">
        {thisMac ? (
          <IconButton
            size="sm"
            label={editLabel}
            tooltip={editLabel}
            icon={<SettingsIcon size={15} />}
            onClick={() => (project ? showProjectSettings(project.id) : showSettings('workspace'))}
          />
        ) : null}
        <Button
          size="sm"
          variant="outline"
          aria-label={t('projectsPage.openOn', { project: name, device })}
          // The window can only switch to a connected device, as in the device switcher.
          disabled={!group.online}
          onClick={() => void openProject(placeId(place), group.owner)}
        >
          {t('projectsPage.openHere')}
        </Button>
      </div>
    </li>
  )
}

/** A project's details: what it is, then every device that has it, with its folder there. */
function ProjectDetails({ entry, onBack }: { entry: MergedProject; onBack: () => void }) {
  const { t } = useTranslation()
  const { lead, isWorkspace, name, description, hue } = describe(entry, t)
  return (
    <section
      className="projects-details"
      aria-label={name}
      style={{ '--owl-c': hue } as React.CSSProperties}
    >
      <Button size="sm" variant="ghost" className="projects-details-back" onClick={onBack}>
        <ArrowLeftIcon size={15} aria-hidden />
        {t('projectsPage.allProjects')}
      </Button>
      <header className="projects-details-head">
        <span className="projects-card-head">
          {lead ? <ProjectIcon project={lead} /> : <WorkspaceIcon />}
          <h2>{name}</h2>
          {isWorkspace ? (
            <span className="projects-card-badge">{t('projectsPage.default')}</span>
          ) : null}
        </span>
        <p className={description ? undefined : 'muted'}>
          {description ?? t('projectsPage.noDescription')}
        </p>
      </header>
      <h3 className="projects-details-title">
        {t('projectsPage.devicesCount', { count: entry.places.length })}
      </h3>
      <ul className="projects-places" aria-label={t('projectsPage.devicesOf', { project: name })}>
        {entry.places.map((place) => (
          <PlaceRow key={place.group.device ?? 'viewed'} place={place} name={name} />
        ))}
      </ul>
    </section>
  )
}

/**
 * The Projects page grouped by project: one card per project with the owls of the devices
 * that have it, and a details page listing each device and the folder it uses there.
 * Devices store projects apart, so copies match by name.
 */
export function ProjectsByProject({ groups }: { groups: readonly ProjectGroup[] }) {
  const { t } = useTranslation()
  const [openKey, setOpenKey] = useState<string | null>(null)
  const merged = mergeByProject(groups)
  // A project that went away, or whose last device left the filter, falls back to the list.
  const open = openKey ? merged.find((entry) => entry.key === openKey) : undefined
  if (open) return <ProjectDetails entry={open} onBack={() => setOpenKey(null)} />
  const added = groups.some((group) => group.projects.some((project) => !project.fixed))
  return (
    <ul className="projects-grid" aria-label={t('projectsPage.list')}>
      {merged.map((entry) => (
        <MergedCard key={entry.key} entry={entry} onOpen={() => setOpenKey(entry.key)} />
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
