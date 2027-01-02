import {
  CircleCheckIcon,
  HashtagIcon,
  SidebarRightIcon,
  StopIcon
} from '@renderer/components/ui/icons'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger
} from '@renderer/components/ui/menu'
import { type MouseEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../../app/store'
import { useViewingStore } from '../../remote/viewing'
import { workerTitle } from '../activity'
import { openThread } from '../open-worker'
import { useRouterStore } from '../store'
import { canResolve, type OverviewTask, unresolvedAt } from './tasks'

/** One context menu for cards and virtualized rows. Recheck the owner and status on updates. */
export function useTaskMenu(tasks: readonly OverviewTask[]) {
  const { t } = useTranslation()
  const [state, setState] = useState<{
    id: string
    owner: string | null
    x: number
    y: number
  } | null>(null)
  const focus = useRef<HTMLElement | null>(null)
  const viewed = useViewingStore((s) => s.deviceId)
  const onContextMenu = (event: MouseEvent<HTMLElement>) => {
    const from = (event.target as Element).closest<HTMLElement>('[data-overview-id]')
    if (!from) return
    const task = tasks.find((item) => item.worker.id === from.dataset.overviewId)
    if (!task) return
    event.preventDefault()
    const keyboard = event.button !== 2 && event.clientX === 0 && event.clientY === 0
    const box = from.getBoundingClientRect()
    focus.current = keyboard && event.target instanceof HTMLElement ? event.target : null
    setState({
      id: task.worker.id,
      owner: task.owner,
      x: keyboard ? box.left + 8 : event.clientX,
      y: keyboard ? box.bottom : event.clientY
    })
  }
  const task =
    state && tasks.find((item) => item.worker.id === state.id && item.owner === state.owner)
  if (!task) return { onContextMenu, menu: null }
  const { worker, owner, online, home, project } = task
  const { showPanel, resolveWorker, stopWorker } = useRouterStore.getState()
  const unresolved = unresolvedAt(tasks, task)
  const menu = (
    <Menu
      open
      modal={false}
      onOpenChange={(open) => {
        if (!open) setState(null)
      }}
    >
      <MenuTrigger asChild>
        <span aria-hidden className="thread-menu-anchor" style={{ left: state.x, top: state.y }} />
      </MenuTrigger>
      <MenuContent
        align="start"
        side="bottom"
        sideOffset={2}
        className="min-w-[200px]"
        aria-label={t('overview.nodeMenu', { title: workerTitle(worker) })}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          focus.current?.focus({ preventScroll: true })
          focus.current = null
        }}
      >
        <MenuItem
          onSelect={() => showPanel({ kind: 'worker', workerId: worker.id, device: owner })}
        >
          <SidebarRightIcon size={15} />
          {t('overview.openPanel')}
        </MenuItem>
        {online && (
          <MenuItem onSelect={() => void openThread(worker.routerId, owner)}>
            <HashtagIcon size={15} />
            {t('overview.openThread')}
          </MenuItem>
        )}
        {canResolve(task) && (
          <MenuItem onSelect={() => void resolveWorker(worker.routerId, worker.id, owner)}>
            <CircleCheckIcon size={15} />
            {t('overview.resolve')}
          </MenuItem>
        )}
        {online && worker.status === 'waiting' && (
          <MenuItem onSelect={() => void stopWorker(worker.routerId, worker.id, owner)}>
            <StopIcon size={15} />
            {t('overview.stop')}
          </MenuItem>
        )}
        {online && (owner === viewed || unresolved.length > 0) && (
          <>
            <MenuSeparator />
            <MenuLabel>{project.name}</MenuLabel>
            {owner === viewed && (
              <MenuItem onSelect={() => useAppStore.getState().showChat(home)}>
                <HashtagIcon size={15} />
                {t('overview.openChat')}
              </MenuItem>
            )}
            {unresolved.length > 0 && (
              <MenuItem
                onSelect={() => {
                  for (const item of unresolved)
                    void resolveWorker(item.worker.routerId, item.worker.id, owner)
                }}
              >
                <CircleCheckIcon size={15} />
                {t('overview.resolveAll', { count: unresolved.length })}
              </MenuItem>
            )}
          </>
        )}
      </MenuContent>
    </Menu>
  )
  return { menu, onContextMenu }
}
