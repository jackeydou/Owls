import type { RouterWorker } from '@owlto/sdk/shared/router'
import { isResolvable, type MapNode } from '@owlto/sdk/shared/worker-map'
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
  MenuSeparator,
  MenuTrigger
} from '@renderer/components/ui/menu'
import { type MouseEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../../app/store'
import { viewingDevice } from '../../remote/viewing'
import { workerTitle } from '../activity'
import { useRouterStore } from '../store'

type Point = { x: number; y: number }
export type NodeMenuState = { node: MapNode; point: Point; from: HTMLElement }

/** Failed or undecided work the user has not marked as handled yet. */
export const canResolve = (worker: RouterWorker): boolean =>
  isResolvable(worker) && !worker.resolved

/**
 * The right-click menu of a map node. It opens where the pointer is, or under the node when
 * the menu key or Shift-F10 opened it. Only workers and projects have one.
 */
export function useNodeMenu(
  nodeAt: (target: EventTarget) => MapNode | undefined,
  /** Whether a node's menu would hold anything; a node without one keeps the default. */
  hasMenu: (node: MapNode) => boolean
) {
  const [state, setState] = useState<NodeMenuState | null>(null)
  const onContextMenu = (event: MouseEvent<HTMLElement>) => {
    const node = nodeAt(event.target)
    if (!node || !hasMenu(node)) return
    event.preventDefault()
    const from = (event.target as Element).closest<HTMLElement>('[data-node]')
    if (!from) return
    const fromKeyboard = event.button !== 2 && event.clientX === 0 && event.clientY === 0
    const box = from.getBoundingClientRect()
    const point = fromKeyboard
      ? { x: box.left + 8, y: box.bottom }
      : { x: event.clientX, y: event.clientY }
    setState({ node, point, from })
  }
  return { state, close: () => setState(null), onContextMenu }
}

export function MapNodeMenu({
  state,
  onClose,
  ownerOf,
  workersOf,
  nameOf,
  onOpenPanel,
  onOpenChat
}: {
  state: NodeMenuState | null
  onClose: () => void
  /** The device a node's work runs on, for the store's calls: undefined is the one shown. */
  ownerOf: (node: MapNode) => string | null | undefined
  /** A project node's own workers. */
  workersOf: (node: MapNode) => RouterWorker[]
  /** A project node's name, for the menu's label. */
  nameOf: (node: MapNode) => string
  onOpenPanel: (node: MapNode) => void
  /** Opens a project node's conversation; null when the window can't show it. */
  onOpenChat: ((node: MapNode) => void) | null
}) {
  const { t } = useTranslation()
  const pointer = useRef(false)
  const resolveWorker = useRouterStore((s) => s.resolveWorker)
  const stopWorker = useRouterStore((s) => s.stopWorker)
  const node = state?.node
  const owner = node ? ownerOf(node) : undefined
  const openThread = async (worker: RouterWorker) => {
    const { viewDevice, showThread } = useAppStore.getState()
    if (owner !== undefined && viewingDevice() !== owner) await viewDevice(owner)
    showThread(worker.routerId)
  }
  const title = node?.kind === 'worker' ? workerTitle(node.worker) : node ? nameOf(node) : ''
  const stale = node?.kind === 'project' ? workersOf(node).filter(canResolve) : []
  return (
    <Menu open={state !== null} onOpenChange={(open) => (open ? null : onClose())} modal={false}>
      <MenuTrigger asChild>
        <span
          aria-hidden
          className="thread-menu-anchor"
          style={state ? { left: state.point.x, top: state.point.y } : undefined}
        />
      </MenuTrigger>
      <MenuContent
        align="start"
        side="bottom"
        sideOffset={2}
        className="map-node-menu min-w-[200px]"
        aria-label={t('map.nodeMenu', { title })}
        onPointerDown={() => {
          pointer.current = true
        }}
        onKeyDown={() => {
          pointer.current = false
        }}
        onCloseAutoFocus={(event) => {
          // The anchor can't hold focus: a keyboard close hands it back to the node.
          event.preventDefault()
          if (!pointer.current) state?.from.focus({ preventScroll: true })
          pointer.current = false
        }}
      >
        {node?.kind === 'worker' ? (
          <>
            <MenuItem onSelect={() => onOpenPanel(node)}>
              <SidebarRightIcon size={15} />
              {t('map.openPanel')}
            </MenuItem>
            <MenuItem onSelect={() => void openThread(node.worker)}>
              <HashtagIcon size={15} />
              {t('map.openThread')}
            </MenuItem>
            {canResolve(node.worker) ? (
              <>
                <MenuSeparator />
                <MenuItem
                  onSelect={() => void resolveWorker(node.worker.routerId, node.worker.id, owner)}
                >
                  <CircleCheckIcon size={15} />
                  {t('map.resolve')}
                </MenuItem>
              </>
            ) : node.worker.status === 'waiting' ? (
              <>
                <MenuSeparator />
                <MenuItem
                  onSelect={() => void stopWorker(node.worker.routerId, node.worker.id, owner)}
                >
                  <StopIcon size={15} />
                  {t('map.stop')}
                </MenuItem>
              </>
            ) : null}
          </>
        ) : node?.kind === 'project' ? (
          <>
            {onOpenChat ? (
              <MenuItem onSelect={() => onOpenChat(node)}>
                <HashtagIcon size={15} />
                {t('map.openChat')}
              </MenuItem>
            ) : null}
            {stale.length ? (
              <>
                {onOpenChat ? <MenuSeparator /> : null}
                <MenuItem
                  onSelect={() => {
                    for (const worker of stale)
                      void resolveWorker(worker.routerId, worker.id, owner)
                  }}
                >
                  <CircleCheckIcon size={15} />
                  {t('map.resolveAll', { count: stale.length })}
                </MenuItem>
              </>
            ) : null}
          </>
        ) : null}
      </MenuContent>
    </Menu>
  )
}
