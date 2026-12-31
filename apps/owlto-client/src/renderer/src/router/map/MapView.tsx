import { defaultDeviceIcon } from '@owlto/sdk/shared/device-icons'
import type { MapAsk } from '@owlto/sdk/shared/map-asks'
import {
  buildWorkerMap,
  type MapNode,
  type MapSide,
  projectKey
} from '@owlto/sdk/shared/worker-map'
import { WORKSPACE_ID } from '@owlto/sdk/shared/workspace'
import { Button } from '@renderer/components/ui/button'
import { ArrowLeftIcon, MouseIcon, TrackpadIcon } from '@renderer/components/ui/icons'
import { SegmentedControl } from '@renderer/components/ui/segmented-control'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMinuteClock } from '../../app/relative-time'
import { useAppStore } from '../../app/store'
import { DeviceFilter } from '../../remote/DeviceFilter'
import { deviceColorVar } from '../../remote/device-icon'
import { useRemoteStore } from '../../remote/store'
import { useViewingStore, viewingDevice } from '../../remote/viewing'
import { isWaitingOnUser, isWorking, openRequests, projectHue } from '../activity'
import { threadHome } from '../homes'
import { useThreadsHidden } from '../single-thread'
import { useRouterStore } from '../store'
import { MapTerritories } from './DeviceHub'
import { localDay } from './days'
import { MapAskArcs, MapAskChips, useMapAsks } from './MapAsks'
import { MapComposer, type MapDestination } from './MapComposer'
import { MapEdges } from './MapEdges'
import { MapNodeView } from './MapNode'
import { canResolve, MapNodeMenu, useNodeMenu } from './MapNodeMenu'
import { useMapProjects } from './projects'
import { useCamera } from './useCamera'
import { useMapMotion } from './useMapMotion'
import './map.css'

/** Outlives the view so reopening the map never swaps a project's side. */
const rememberedSides = new Map<string, MapSide>()

const boxOf = (n: MapNode) => ({ x0: n.x, y0: n.y, x1: n.x + n.width, y1: n.y + n.height })
/** Moves focus to the nearest node in a direction, weighing straight lines over diagonals. */
function nearestNode(from: MapNode, nodes: MapNode[], dx: number, dy: number): MapNode | null {
  const cx = (n: MapNode) => n.x + n.width / 2
  const cy = (n: MapNode) => n.y + n.height / 2
  let best: MapNode | null = null
  let score = Number.POSITIVE_INFINITY
  for (const node of nodes) {
    const ax = cx(node) - cx(from)
    const ay = cy(node) - cy(from)
    const along = ax * dx + ay * dy
    if (node === from || along <= 0) continue
    const value = along + (Math.abs(ax * dy) + Math.abs(ay * dx)) * 2.5
    if (value < score) [best, score] = [node, value]
  }
  return best
}
export function MapView() {
  const { t } = useTranslation()
  const stage = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const zoomLabel = useRef<HTMLSpanElement>(null)
  const mapInput = useAppStore((s) => s.settings.layout.mapInput)
  const setMapInput = useAppStore((s) => s.setMapInput)
  const camera = useCamera(stage, world, zoomLabel, mapInput)
  const { projects, devices } = useMapProjects()
  const localId = useRemoteStore((s) => s.overview?.deviceId ?? null)
  const viewing = useViewingStore((s) => s.deviceId)
  // The device the stores hold, by hub id; null without hubs.
  const viewedHub = devices ? (viewing ?? localId) : null
  const onViewed = useCallback(
    (node: MapNode) => !devices || node.device === null || node.device === viewedHub,
    [devices, viewedHub]
  )
  const now = useMinuteClock()
  // A focus on no project is a focus on the Workspace.
  const projectId = useAppStore((s) => threadHome(s.routerProjectId))
  const showChat = useAppStore((s) => s.showChat)
  const focusProject = useAppStore((s) => s.focusProject)
  const panel = useRouterStore((s) => s.panel)
  const openDone = useRouterStore((s) => s.openDone)
  const collapsed = useRouterStore((s) => s.collapsed)
  const flippedDays = useRouterStore((s) => s.flippedDays)
  const { showPanel, toggleDone, toggleDay } = useRouterStore()
  const selectedWorker = panel?.kind === 'worker' ? panel.workerId : null
  const [hover, setHover] = useState<string | null>(null)
  // Where the message box sends; null follows the conversation Back returns to.
  const [destination, setDestination] = useState<MapDestination | null>(null)
  const threadsHidden = useThreadsHidden()
  // Another device has its own channels and projects.
  // biome-ignore lint/correctness/useExhaustiveDependencies: starts over when the shown device changes.
  useEffect(() => setDestination(null), [viewing])
  // A joined string, so streaming never rebuilds the map; only a new or settled request does.
  const approvalSessions = useAppStore((s) =>
    s.sessions
      .filter((x) => openRequests(x).some((r) => r.kind !== 'question'))
      .map((x) => x.id)
      .join(' ')
  )
  const map = useMemo(() => {
    const sessions = new Set(approvalSessions.split(' '))
    return buildWorkerMap({
      projects,
      approvals: new Set(
        projects.flatMap((p) => p.workers).flatMap((w) => (sessions.has(w.sessionId) ? [w.id] : []))
      ),
      openDone,
      collapsed,
      flippedDays,
      dayOf: localDay,
      sides: rememberedSides,
      ...(devices ? { devices } : {})
    })
  }, [projects, devices, approvalSessions, openDone, collapsed, flippedDays])
  useEffect(() => {
    for (const [id, side] of map.sides) rememberedSides.set(id, side)
    camera.update({
      x0: Math.min(...map.nodes.map((n) => n.x)),
      y0: Math.min(...map.nodes.map((n) => n.y)),
      x1: Math.max(...map.nodes.map((n) => n.x + n.width)),
      y1: Math.max(...map.nodes.map((n) => n.y + n.height))
    })
  }, [map, camera])
  useMapMotion(map, projects, world)
  const byId = useMemo(() => new Map(map.nodes.map((n) => [n.id, n])), [map])
  const asks = useMapAsks(map, devices, now)
  const openAsk = useCallback(
    async (ask: MapAsk) => {
      const { viewDevice, showThread } = useAppStore.getState()
      const owner = ask.thread.device === localId ? null : ask.thread.device
      if (viewingDevice() !== owner) await viewDevice(owner)
      showThread(ask.thread.routerId)
    },
    [localId]
  )
  const parents = useMemo(() => new Map(map.edges.map((e) => [e.to, e.from])), [map])
  const focused = hover ?? selectedWorker
  const lit = useMemo(() => {
    if (!focused || !byId.has(focused)) return null
    const on = new Set<string>()
    for (let id: string | undefined = focused; id; id = parents.get(id)) on.add(id)
    const down = (id: string) => {
      on.add(id)
      for (const edge of map.edges) if (edge.from === id) down(edge.to)
    }
    down(focused)
    return on
  }, [focused, byId, parents, map])
  const byKey = useMemo(
    () => new Map(projects.map((p) => [projectKey(p.id, p.device), p])),
    [projects]
  )
  const deviceIcons = useAppStore((s) => s.settings.deviceIcons)
  const hueOf = useCallback(
    (node: MapNode) => {
      if (node.kind === 'root') return 'var(--color-muted-foreground)'
      if (node.kind === 'device')
        return deviceColorVar(
          (
            deviceIcons[node.deviceId] ??
            defaultDeviceIcon(node.deviceId, 'mac', node.deviceId === localId)
          ).color
        )
      if (node.projectId === WORKSPACE_ID) return 'var(--color-muted-foreground)'
      const record = byKey.get(projectKey(node.projectId, node.device))?.record
      return projectHue(node.projectId, record?.settings.color ?? null)
    },
    [byKey, deviceIcons, localId]
  )
  const select = useCallback(
    async (node: MapNode) => {
      if (node.kind === 'root') {
        showPanel(null)
        camera.reset()
        return
      }
      // The hub opens its own menu; folding and unfolding stays on the map.
      if (node.kind === 'device') return
      if (node.kind === 'done') return toggleDone(projectKey(node.projectId, node.device))
      if (node.kind === 'day') return toggleDay(projectKey(node.projectId, node.device), node.day)
      // Another device's project or worker opens once the window shows that device.
      if (node.device !== null) {
        const owner = node.device === localId ? null : node.device
        if (viewingDevice() !== owner) await useAppStore.getState().viewDevice(owner)
      }
      if (node.kind === 'project') {
        focusProject(node.projectId)
        showPanel(null)
        // A project picked on the map is where the next thread starts.
        if (!threadsHidden) setDestination({ kind: 'project', projectId: node.projectId })
      } else if (node.kind === 'kept') {
        focusProject(node.projectId)
        showPanel({ kind: 'router', routerId: node.worker.routerId })
      } else {
        focusProject(node.projectId)
        showPanel({ kind: 'worker', workerId: node.id })
        // The worker opens in the right sidebar, beside the map rather than over it.
        camera.reveal(boxOf(node), 0)
      }
    },
    [camera, focusProject, localId, showPanel, threadsHidden, toggleDay, toggleDone]
  )
  const nextWaiting = useCallback(() => {
    const waiting = map.nodes.filter((n) => n.kind === 'worker' && isWaitingOnUser(n.worker))
    if (!waiting.length) return
    const index = waiting.findIndex((n) => n.id === selectedWorker)
    const next = waiting[(index + 1) % waiting.length]
    void select(next)
    camera.focus(boxOf(next), 0)
  }, [camera, map, select, selectedWorker])
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const target = event.target as Element
      if (
        target.closest?.(
          'textarea, input, [contenteditable="true"], dialog, .router-panel, .worker-panel'
        ) ||
        event.metaKey ||
        event.ctrlKey
      )
        return
      const active = (document.activeElement as HTMLElement | null)?.dataset?.node
      const step = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1]
      }[event.key]
      if (step) {
        event.preventDefault()
        const from = byId.get(active ?? 'root')
        const best = from && nearestNode(from, map.nodes, step[0], step[1])
        if (!best) return
        stage.current
          ?.querySelector<HTMLElement>(`[data-node="${CSS.escape(best.id)}"]`)
          ?.focus({ preventScroll: true })
        setHover(best.id)
        camera.reveal(boxOf(best), 0)
      } else if (event.key === 'Enter') {
        const node = active ? byId.get(active) : undefined
        if (node?.kind === 'project' && onViewed(node)) showChat(node.projectId)
        else if (node) void select(node)
      } else if (event.key.toLowerCase() === 'f') camera.reset()
      else if (event.key.toLowerCase() === 'n') nextWaiting()
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [byId, camera, map, nextWaiting, onViewed, select, showChat])
  const nodeAt = (target: EventTarget) => {
    const id = (target as Element).closest<HTMLElement>('[data-node]')?.dataset.node
    return id ? byId.get(id) : undefined
  }
  const ownerOf = useCallback(
    (node: MapNode) =>
      node.kind === 'worker' || node.kind === 'project'
        ? node.device === null
          ? undefined
          : node.device === localId
            ? null
            : node.device
        : undefined,
    [localId]
  )
  const projectOf = (node: MapNode) =>
    node.kind === 'project' ? byKey.get(projectKey(node.projectId, node.device)) : undefined
  const workersOf = (node: MapNode) =>
    (projectOf(node)?.workers ?? []).filter((w) => w.status !== 'removed')
  const nodeMenu = useNodeMenu(
    nodeAt,
    (node) =>
      node.kind === 'worker' ||
      (node.kind === 'project' && (onViewed(node) || workersOf(node).some(canResolve)))
  )
  const workers = projects.flatMap((p) => p.workers).filter((w) => w.status !== 'removed')
  const waiting = workers.filter(isWaitingOnUser).length
  const working = workers.filter(isWorking).length
  const target = workers.find((w) => w.id === selectedWorker) ?? null
  const targetRouter = useRouterStore((s) =>
    target ? s.routers.find((r) => r.id === target.routerId) : undefined
  )
  return (
    <main className="map-view">
      <div className="map-stage" ref={stage}>
        <div className="map-world" ref={world}>
          <MapTerritories territories={map.territories} nodes={map.nodes} />
          <MapEdges map={map} projects={projects} lit={lit} hueOf={hueOf} />
          <MapAskArcs asks={asks} nodes={byId} />
          <div className="map-signals" aria-hidden="true" />
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: the window listener above handles keys. */}
          <div
            className="map-nodes"
            role="tree"
            aria-label={t('map.title')}
            onClick={(event) => {
              if ((event.target as Element).closest('button')) return
              const node = nodeAt(event.target)
              if (node) void select(node)
            }}
            onDoubleClick={(event) => {
              const node = nodeAt(event.target)
              if (node?.kind === 'project' && onViewed(node)) showChat(node.projectId)
            }}
            onContextMenu={nodeMenu.onContextMenu}
            onPointerOver={(event) => setHover(nodeAt(event.target)?.id ?? null)}
            onPointerLeave={() => setHover(null)}
          >
            {map.nodes.map((node) => (
              <MapNodeView
                key={node.id}
                node={node}
                project={
                  node.kind === 'project'
                    ? byKey.get(projectKey(node.projectId, node.device))
                    : undefined
                }
                hue={hueOf(node)}
                selected={
                  node.kind === 'worker'
                    ? node.id === selectedWorker
                    : node.kind === 'project' &&
                      node.projectId === projectId &&
                      onViewed(node) &&
                      !selectedWorker
                }
                dim={Boolean(lit && !lit.has(node.id))}
                now={now}
              />
            ))}
          </div>
          <MapAskChips asks={asks} nodes={byId} onOpen={(ask) => void openAsk(ask)} />
        </div>
      </div>
      <header className="map-hud">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="sm"
              variant="ghost"
              className="map-back"
              aria-label={t('map.back')}
              onClick={() => showChat()}
            >
              <ArrowLeftIcon size={15} aria-hidden />
              <span className="map-back-label">{t('map.backShort')}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {t('map.back')}
            <kbd className="map-back-kbd">⌘ J</kbd>
          </TooltipContent>
        </Tooltip>
        {devices ? <DeviceFilter /> : null}
        <span className="map-hud-summary">{t('map.summaryAgents', { count: working })}</span>
        {waiting ? (
          <Button size="sm" variant="outline" className="map-waiting" onClick={nextWaiting}>
            {t('map.waiting', { count: waiting })}
            <kbd>N</kbd>
          </Button>
        ) : null}
        <span className="map-hud-space" />
        <SegmentedControl
          className="map-input"
          label={t('map.input')}
          value={mapInput}
          onValueChange={setMapInput}
          options={[
            { value: 'trackpad', label: t('map.inputTrackpad'), icon: <TrackpadIcon size={14} /> },
            { value: 'mouse', label: t('map.inputMouse'), icon: <MouseIcon size={14} /> }
          ]}
        />
      </header>
      <div className="map-zoom">
        <button type="button" aria-label={t('map.zoomOut')} onClick={() => camera.zoomBy(0.8)}>
          −
        </button>
        <span ref={zoomLabel}>100%</span>
        <button type="button" aria-label={t('map.zoomIn')} onClick={() => camera.zoomBy(1.25)}>
          +
        </button>
        <button type="button" className="fit" onClick={() => camera.reset()}>
          {t('map.fit')}
        </button>
      </div>
      <div className="map-bar">
        <MapComposer
          picked={destination}
          onPick={setDestination}
          target={target}
          targetRouter={targetRouter}
          onClearTarget={() => showPanel(null)}
        />
      </div>
      <MapNodeMenu
        state={nodeMenu.state}
        onClose={nodeMenu.close}
        ownerOf={ownerOf}
        workersOf={workersOf}
        nameOf={(node) => projectOf(node)?.name ?? ''}
        onOpenPanel={(node) => void select(node)}
        onOpenChat={
          nodeMenu.state && onViewed(nodeMenu.state.node)
            ? (node) => node.kind === 'project' && showChat(node.projectId)
            : null
        }
      />
      {workers.length ? null : <p className="map-empty">{t('map.empty')}</p>}
    </main>
  )
}
