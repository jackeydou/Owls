import type { Project, Router } from '@owlto/sdk/shared/app'
import { channelsOf } from '@owlto/sdk/shared/conversation'
import { WORKSPACE_ID } from '@owlto/sdk/shared/workspace'
import { Button } from '@renderer/components/ui/button'
import { ChevronDownIcon, HashtagIcon } from '@renderer/components/ui/icons'
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuLabel,
  MenuTrigger
} from '@renderer/components/ui/menu'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../../app/store'
import { ProjectIcon } from '../ProjectIcon'
import { useThreadsHidden, useViewedHasGeneral } from '../single-thread'
import { useRouterStore } from '../store'
import { WorkspaceIcon } from '../WorkspaceIcon'

type Choices = {
  general: boolean
  channels: Router[]
  /** The Workspace first, then the device's projects; empty while Threads are hidden. */
  projects: { id: string; project: Project | null }[]
}

function useChoices(): Choices {
  const hasGeneral = useViewedHasGeneral()
  const hidden = useThreadsHidden()
  const routers = useRouterStore((s) => s.routers)
  const projects = useAppStore((s) => s.projects)
  const channels = useMemo(() => (hasGeneral ? channelsOf(routers) : []), [hasGeneral, routers])
  const list = useMemo(
    () => [
      { id: WORKSPACE_ID, project: null },
      ...projects.map((project) => ({ id: project.id, project }))
    ],
    [projects]
  )
  // Without General a device has only threads, so projects stay even when hidden here.
  return { general: hasGeneral, channels, projects: hidden && hasGeneral ? [] : list }
}

/** Choose where to write. Drafts and sending live in the destination conversation. */
export function DestinationPicker() {
  const { t } = useTranslation()
  const choices = useChoices()
  const showGeneral = useAppStore((s) => s.showGeneral)
  const showThread = useAppStore((s) => s.showThread)
  const newThread = useAppStore((s) => s.newThread)
  return (
    <Menu modal={false}>
      <MenuTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className="overview-destination"
          aria-label={t('overview.sendTo')}
        >
          <HashtagIcon size={14} aria-hidden />
          <span>{t('overview.sendTo')}</span>
          <ChevronDownIcon size={12} aria-hidden />
        </Button>
      </MenuTrigger>
      <MenuContent align="start" className="min-w-[220px]">
        {choices.general ? (
          <MenuItem onSelect={() => showGeneral()}>
            <HashtagIcon size={15} />
            <span className="min-w-0 flex-1 truncate">{t('singleThread.conversation')}</span>
          </MenuItem>
        ) : null}
        {choices.channels.length ? (
          <MenuGroup>
            <MenuLabel>{t('channels.title')}</MenuLabel>
            {choices.channels.map((channel) => (
              <MenuItem key={channel.id} onSelect={() => showThread(channel.id)}>
                <HashtagIcon size={15} />
                <span className="min-w-0 flex-1 truncate">{channel.channel?.name}</span>
              </MenuItem>
            ))}
          </MenuGroup>
        ) : null}
        {choices.projects.length ? (
          <MenuGroup>
            <MenuLabel>{t('overview.newThreadGroup')}</MenuLabel>
            {choices.projects.map(({ id, project }) => (
              <MenuItem key={id} onSelect={() => newThread(id)}>
                {project ? <ProjectIcon project={project} /> : <WorkspaceIcon />}
                <span className="min-w-0 flex-1 truncate">
                  {project ? project.name : t('workspace.name')}
                </span>
              </MenuItem>
            ))}
          </MenuGroup>
        ) : null}
      </MenuContent>
    </Menu>
  )
}
