import type { Project } from '@owlto/sdk/shared/app'
import type { RouterWorker } from '@owlto/sdk/shared/router'
import { isInPlay, isResolvable } from '@owlto/sdk/shared/worker-map'
import { promotableFolders, WORKSPACE_ID } from '@owlto/sdk/shared/workspace'
import { ActionButton, ActionIconButton } from '@renderer/components/ui/action-button'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  GitBranchIcon,
  SettingsIcon,
  XIcon
} from '@renderer/components/ui/icons'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { createContext, useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { useWorkspaceStore } from '../app/workspace'
import { AssistantAvatar, useAssistant } from '../remote/assistant'
import { viewingDevice } from '../remote/viewing'
import { AddProjectMenu } from './AddProjectMenu'
import { isWaitingOnUser, isWorking, projectHue, workerState, workerTitle } from './activity'
import { ProjectIcon } from './ProjectIcon'
import { type ProjectGroup, useProjectGroups } from './project-groups'
import { useRouterStore } from './store'
import { WorkerAvatar } from './WorkerLink'
import { WorkspaceIcon } from './WorkspaceIcon'

/** Opens a worker on the device that runs it, switching the window there first. */
async function openWorker(worker: RouterWorker, home: string, owner: string | null) {
  const { viewDevice } = useAppStore.getState()
  if (viewingDevice() !== owner) await viewDevice(owner)
  const { view, showThread, focusProject } = useAppStore.getState()
  // The conversation follows the worker; the map stays where it is.
  if (view === 'chat') showThread(worker.routerId)
  else focusProject(home)
  useRouterStore.getState().showPanel({ kind: 'worker', workerId: worker.id })
}

function WorkerRow({
  worker,
  home,
  owner
}: {
  worker: RouterWorker
  home: string
  owner: string | null
}) {
  const { t } = useTranslation()
  const resolveWorker = useRouterStore((s) => s.resolveWorker)
  const current = useRouterStore(
    (s) => s.panel?.kind === 'worker' && s.panel.workerId === worker.id
  )
  const title = workerTitle(worker)
  const resolvable = isResolvable(worker) && !worker.resolved
  const resolveLabel = t('router.project.resolve', { worker: title })
  return (
    <li
      className={resolvable ? 'router-sidebar-worker-row resolvable' : 'router-sidebar-worker-row'}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="router-sidebar-worker"
            aria-label={t('router.project.worker', {
              worker: title,
              state: t(`workerState.${workerState(worker)}`)
            })}
            aria-current={current || undefined}
            onClick={() => void openWorker(worker, home, owner)}
          >
            <WorkerAvatar worker={worker} />
            <span>{title}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="left">{title}</TooltipContent>
      </Tooltip>
      {resolvable ? (
        <ActionIconButton
          size="custom"
          className="router-worker-resolve"
          label={resolveLabel}
          tooltip={resolveLabel}
          tooltipSide="left"
          icon={<CircleCheckIcon size={14} />}
          onAction={async () => {
            await resolveWorker(worker.routerId, worker.id, owner)
            return 'quiet'
          }}
        />
      ) : null}
    </li>
  )
}
/** Whether project rows start folded: the left sidebar's list in single-thread mode. */
const FoldedByDefault = createContext(false)

/** Workers an opened project lists at first, and how many more each "Load more" click adds. */
const FIRST_WORKERS = 5
const EARLIER_WORKERS = 10
type HomeEntry = {
  /** The project id, or the Workspace's. */
  id: string
  name: string
  tooltip: string
  icon: React.ReactNode
  hue: string
  /** Settings live on this Mac, so another device's rows have none. */
  settings: { label: string; open(): void } | null
}
function HomeRow({
  entry,
  group,
  children
}: {
  entry: HomeEntry
  group: ProjectGroup
  children?: React.ReactNode
}) {
  const { t } = useTranslation()
  // The same project or Workspace id can turn up on several devices.
  const foldKey = group.device ? `${group.device}:${entry.id}` : entry.id
  // The store keeps the rows the user turned from the list's default.
  const foldedByDefault = useContext(FoldedByDefault)
  const turned = useRouterStore((s) => s.foldedProjects.has(foldKey))
  const folded = foldedByDefault ? !turned : turned
  const toggleProjectFold = useRouterStore((s) => s.toggleProjectFold)
  const [shown, setShown] = useState(FIRST_WORKERS)
  // Newest first, finished ones included, leaving out workers of archived threads.
  const workers = group.workers.get(entry.id) ?? []
  const inPlay = workers.filter(isInPlay)
  const state = inPlay.some(isWaitingOnUser) ? 'wait' : inPlay.some(isWorking) ? 'run' : null
  const label = state ? t(`router.project.${state}`, { project: entry.name }) : entry.name
  const foldLabel = t(folded ? 'router.project.showWorkers' : 'router.project.hideWorkers', {
    project: entry.name
  })
  const foldable = workers.length > 0
  const rowContent = (
    <>
      {entry.icon}
      <span>{entry.name}</span>
      {state ? <i className={state} aria-hidden /> : null}
      {foldable ? (
        <span className="router-project-fold" aria-hidden>
          {folded ? <ChevronRightIcon size={15} /> : <ChevronDownIcon size={15} />}
        </span>
      ) : null}
    </>
  )
  const settingsClass = foldable ? 'router-project-settings beside-fold' : 'router-project-settings'
  return (
    <div className="router-sidebar-project">
      <Tooltip>
        <TooltipTrigger asChild>
          {/* The row only folds its workers; a project with none has nothing to open. */}
          {foldable ? (
            <button
              type="button"
              className="router-project foldable"
              style={{ '--owl-c': entry.hue } as React.CSSProperties}
              aria-label={`${label}, ${foldLabel}`}
              aria-expanded={!folded}
              onClick={() => {
                // Each opening starts again from the most recent few.
                if (folded) setShown(FIRST_WORKERS)
                toggleProjectFold(foldKey)
              }}
            >
              {rowContent}
            </button>
          ) : (
            <div className="router-project" style={{ '--owl-c': entry.hue } as React.CSSProperties}>
              {rowContent}
              {state ? <span className="sr-only">{label}</span> : null}
            </div>
          )}
        </TooltipTrigger>
        <TooltipContent side="left">{entry.tooltip}</TooltipContent>
      </Tooltip>
      {entry.settings ? (
        <IconButton
          size="custom"
          className={settingsClass}
          label={entry.settings.label}
          tooltip={entry.settings.label}
          tooltipSide="left"
          icon={<SettingsIcon size={15} />}
          onClick={entry.settings.open}
        />
      ) : null}
      {children}
      {foldable && !folded ? (
        <ul
          className="router-sidebar-workers"
          aria-label={t('router.project.workers', { project: entry.name })}
        >
          {workers.slice(0, shown).map((worker) => (
            <WorkerRow key={worker.id} worker={worker} home={entry.id} owner={group.owner} />
          ))}
          {workers.length > shown ? (
            <li>
              <button
                type="button"
                className="router-sidebar-more"
                onClick={() => setShown((n) => n + EARLIER_WORKERS)}
              >
                <ChevronDownIcon size={13} aria-hidden />
                <span>{t('router.project.more')}</span>
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  )
}
function ProjectRow({ project, group }: { project: Project; group: ProjectGroup }) {
  const { t } = useTranslation()
  const showProjectSettings = useAppStore((s) => s.showProjectSettings)
  const label = t('projectSettings.open', { project: project.name })
  return (
    <HomeRow
      group={group}
      entry={{
        id: project.id,
        name: project.name,
        tooltip: project.path,
        icon: <ProjectIcon project={project} />,
        hue: projectHue(project.id, project.settings.color),
        settings:
          group.owner === null ? { label, open: () => showProjectSettings(project.id) } : null
      }}
    />
  )
}
/**
 * A light offer to make a git repository the workers made in the workspace its
 * own project. One repository at a time; the user can wave each one off.
 */
function PromotePrompt() {
  const { t } = useTranslation()
  const folders = useWorkspaceStore((s) => s.listing?.folders)
  const promote = useWorkspaceStore((s) => s.promote)
  const dismiss = useWorkspaceStore((s) => s.dismiss)
  const folder = folders ? promotableFolders(folders)[0] : undefined
  if (!folder) return null
  const dismissLabel = t('workspace.promptDismiss', { name: folder.name })
  return (
    <div className="router-workspace-prompt" role="status">
      <GitBranchIcon size={13} aria-hidden />
      <span>{t('workspace.prompt', { name: folder.name })}</span>
      <ActionButton
        size="sm"
        variant="ghost"
        className="router-workspace-promote"
        doneLabel={t('workspace.promoted')}
        onAction={async () => ((await promote(folder.path)) ? 'done' : 'quiet')}
      >
        {t('workspace.promote')}
      </ActionButton>
      <ActionIconButton
        size="custom"
        className="router-workspace-dismiss"
        label={dismissLabel}
        tooltip={dismissLabel}
        tooltipSide="left"
        icon={<XIcon size={13} />}
        onAction={async () => {
          await dismiss(folder.path)
          return 'quiet'
        }}
      />
    </div>
  )
}
/**
 * The Workspace's row: tasks outside any project, always listed first. The Workspace folder,
 * its settings, and the promote offer are this Mac's alone.
 */
function WorkspaceRow({ group }: { group: ProjectGroup }) {
  const { t } = useTranslation()
  const showSettings = useAppStore((s) => s.showSettings)
  const root = useWorkspaceStore((s) => s.listing?.root ?? '')
  const thisMac = group.owner === null
  return (
    <HomeRow
      group={group}
      entry={{
        id: WORKSPACE_ID,
        name: t('workspace.name'),
        tooltip: thisMac
          ? t('workspace.tooltip', { path: root })
          : t('workspace.tooltipDevice', { device: group.name }),
        icon: <WorkspaceIcon />,
        hue: 'var(--color-muted-foreground)',
        settings: thisMac
          ? { label: t('workspace.settings'), open: () => showSettings('workspace') }
          : null
      }}
    >
      {thisMac ? <PromotePrompt /> : null}
    </HomeRow>
  )
}
/** A device's heading in fleet mode: its glyph and name, and whether it is offline. */
function DeviceHeading({ group }: { group: ProjectGroup }) {
  const { t } = useTranslation()
  const assistant = useAssistant(group.owner)
  const name =
    assistant.name === assistant.deviceName
      ? assistant.name
      : t('remote.assistantOn', { name: assistant.name, device: assistant.deviceName })
  return (
    <h3 className="router-projects-device" data-offline={!group.online || undefined}>
      <AssistantAvatar assistant={assistant} size={16} />
      <span>{name}</span>
      {group.online ? null : <em>{t('remote.status.offline')}</em>}
    </h3>
  )
}
function GroupRows({ group }: { group: ProjectGroup }) {
  return (
    <>
      <WorkspaceRow group={group} />
      {group.projects.map((project) => (
        <ProjectRow key={project.id} project={project} group={group} />
      ))}
    </>
  )
}
function DeviceGroup({ group }: { group: ProjectGroup }) {
  const { t } = useTranslation()
  return (
    <section
      className="router-projects-group"
      aria-label={t('router.project.device', { device: group.name })}
    >
      <DeviceHeading group={group} />
      <GroupRows group={group} />
    </section>
  )
}
/**
 * Reads the workspace folders when the list opens, when the window comes back
 * into focus, and when a Workspace worker settles, since that is when a new
 * repository can appear.
 */
export function useWorkspaceRefresh() {
  const refresh = useWorkspaceStore((s) => s.refresh)
  const settled = useRouterStore((s) =>
    s.workers
      .filter((w) => w.projectId === null && !isInPlay(w))
      .map((w) => w.id)
      .join(' ')
  )
  const custom = useAppStore((s) => s.settings.workspacePath)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `settled` and `custom` are triggers.
  useEffect(() => {
    void refresh()
  }, [refresh, settled, custom])
  useEffect(() => {
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])
}
/**
 * The right-hand sidebar's projects list: the Workspace, then each project, with their
 * workers. With paired devices it follows the map: one group per device in the device filter.
 */
export function ProjectsPane({ foldedByDefault = false }: { foldedByDefault?: boolean }) {
  const { t } = useTranslation()
  const groups = useProjectGroups()
  useWorkspaceRefresh()
  return (
    <FoldedByDefault.Provider value={foldedByDefault}>
      <section className="router-right-pane" aria-label={t('router.projectsPanel')}>
        <header>
          <h2>{t('router.projectsPanel')}</h2>
          <AddProjectMenu />
        </header>
        <div className="router-sidebar-list">
          {groups.map((group) =>
            group.device ? (
              <DeviceGroup key={group.device} group={group} />
            ) : (
              <GroupRows key="viewed" group={group} />
            )
          )}
        </div>
      </section>
    </FoldedByDefault.Provider>
  )
}
