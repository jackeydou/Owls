import type { Project } from '@owlto/sdk/shared/app'
import { APPS_PROJECT_DESCRIPTION } from '@owlto/sdk/shared/projects'
import { isInPlay } from '@owlto/sdk/shared/worker-map'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import type { TFunction } from 'i18next'
import { useAppStore } from '../app/store'
import { viewingDevice } from '../remote/viewing'
import { isWaitingOnUser, isWorking } from '../router/activity'
import { threadHome } from '../router/homes'
import type { ProjectGroup } from '../router/project-groups'

/**
 * Thread and worker counts for one card, from the same homes the map and sidebar use. Inbox
 * records (a single-thread device's conversation and its channels) are not threads, as in the
 * sidebar, so they do not count toward the Workspace.
 */
export function cardStats(group: ProjectGroup, id: string) {
  const threads = group.routers.filter(
    (r) => r.itemCount && !r.archivedAt && !r.inbox && threadHome(r.projectId) === id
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
export function CardPath({ path }: { path: string }) {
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
export async function openProject(id: string, owner: string | null) {
  const { viewDevice } = useAppStore.getState()
  if (viewingDevice() !== owner) await viewDevice(owner)
  useAppStore.getState().showChat(id)
}

/** A project's description as people read it, or null when it has none. */
export function projectDescription(project: Project, t: TFunction): string | null {
  // The Apps project's built-in description is for the Router; people read it in their language.
  if (project.fixed === 'apps' && project.settings.description === APPS_PROJECT_DESCRIPTION)
    return t('projectsPage.appsHint')
  return project.settings.description.trim() || null
}
