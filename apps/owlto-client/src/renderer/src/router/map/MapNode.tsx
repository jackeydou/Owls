import { Button } from '@renderer/components/ui/button'
import { ChevronDownIcon, ChevronRightIcon, LoaderIcon } from '@renderer/components/ui/icons'
import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import type { MapNode } from '../../../../shared/worker-map'
import { WORKSPACE_ID } from '../../../../shared/workspace'
import { DreamingOwl, OwlAvatar } from '../../app/OwlAvatar'
import { useAppStore } from '../../app/store'
import { UserAvatar } from '../../app/UserAvatar'
import { useDreaming } from '../../memory/dreaming'
import {
  elapsed,
  isWaitingOnUser,
  isWorking,
  liveLine,
  openRequests,
  plainLine,
  workerState,
  workerTitle,
  workerTone
} from '../activity'
import { ProjectIcon } from '../ProjectIcon'
import { useRouterStore } from '../store'
import { WorkerAvatar } from '../WorkerLink'
import { WorkspaceIcon } from '../WorkspaceIcon'
import { DeviceHub } from './DeviceHub'
import { dayLabel } from './days'
import type { WorkerProject } from './projects'

type WorkerNode = Extract<MapNode, { kind: 'worker' }>
type ProjectNode = Extract<MapNode, { kind: 'project' }>
type DayNode = Extract<MapNode, { kind: 'day' }>

function DayBody({ node, now }: { node: DayNode; now: number }) {
  const { t, i18n } = useTranslation()
  const label = dayLabel(node.day, now)
  const text =
    label.kind === 'date'
      ? new Intl.DateTimeFormat(i18n.language === 'zh-CN' ? 'zh-CN' : 'en', {
          month: 'short',
          day: 'numeric',
          weekday: 'short',
          ...(label.sameYear ? {} : { year: 'numeric' })
        }).format(label.date)
      : t(`map.day.${label.kind}`)
  return (
    <>
      {node.open ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
      <span className="map-day-label">{text}</span>
      <span className="map-day-count">{node.count}</span>
    </>
  )
}

function routerLine(project: WorkerProject | undefined): string | null {
  const preview = project?.router?.preview
  return preview ? plainLine(preview) : null
}
function ProjectBody({ node, project }: { node: ProjectNode; project?: WorkerProject }) {
  const { t } = useTranslation()
  const dreaming = useDreaming(project?.router?.id)
  const record = project?.record
  const icon =
    node.projectId === WORKSPACE_ID ? (
      <WorkspaceIcon />
    ) : record ? (
      <ProjectIcon project={record} />
    ) : null
  if (!project || node.quiet)
    return (
      <>
        <span className="map-project-head">
          {icon}
          <strong>{project?.name}</strong>
        </span>
      </>
    )
  const live = project.workers.filter((w) => w.status !== 'removed')
  const waiting = live.filter(isWaitingOnUser).length
  const working = live.filter(isWorking).length
  const busy = project.router?.status === 'running'
  return (
    <>
      <span className="map-project-head">
        {icon}
        <strong>{project.name}</strong>
        {waiting ? (
          <em className="wait">{t('router.statusWaiting', { count: waiting })}</em>
        ) : working ? (
          <em>{t('router.statusWorking', { count: working })}</em>
        ) : null}
      </span>
      {/* The project's Router speaks on this line, so it carries the Router's owl. */}
      {/* While Dreaming reads the thread, its own owl takes the line. */}
      {dreaming && !busy ? (
        <span className="map-project-line dreaming">
          <DreamingOwl />
          <span>{t('thread.dreamingShort')}</span>
        </span>
      ) : (
        <span className={busy ? 'map-project-line busy' : 'map-project-line'}>
          <OwlAvatar speaker="router" working={busy} />
          <span>
            {busy ? <LoaderIcon size={12} className="animate-spin" aria-hidden /> : null}
            {busy ? t('router.working') : (routerLine(project) ?? t('map.notStarted'))}
          </span>
        </span>
      )}
    </>
  )
}
function Approval({ node }: { node: WorkerNode }) {
  const { t } = useTranslation()
  const respond = useAppStore((s) => s.respond)
  const { sessionId } = node.worker
  const request = useAppStore((s) =>
    openRequests(s.sessions.find((x) => x.id === sessionId)).find((r) => r.kind !== 'question')
  )
  if (!request) return null
  const answer = (decision: 'accept' | 'decline') =>
    void respond({ sessionId, requestId: request.id, decision })
  const pending = request.status === 'answering'
  return (
    <>
      <pre>{request.title || request.detail}</pre>
      <span className="map-actions">
        <Button
          size="sm"
          tabIndex={-1}
          disabled={pending}
          onClick={(event) => {
            event.stopPropagation()
            answer('accept')
          }}
        >
          {t('approve')}
        </Button>
        <Button
          size="sm"
          variant="outline"
          tabIndex={-1}
          disabled={pending}
          onClick={(event) => {
            event.stopPropagation()
            answer('decline')
          }}
        >
          {t('decline')}
        </Button>
      </span>
    </>
  )
}
function WorkerBody({ node, now }: { node: WorkerNode; now: number }) {
  const { t } = useTranslation()
  const { worker } = node
  const toggleCollapsed = useRouterStore((s) => s.toggleCollapsed)
  // A primitive, so a node re-renders when its line changes and not on every streamed delta.
  const line = useAppStore((s) => {
    if (worker.status !== 'running' && worker.status !== 'waiting' && worker.status !== 'starting')
      return ''
    const live = liveLine(s.sessions.find((x) => x.id === worker.sessionId))
    return live ? `${live.mono ? 'm' : 't'}${live.text}` : ''
  })
  const hasQuestion = useAppStore((s) =>
    openRequests(s.sessions.find((x) => x.id === worker.sessionId)).some(
      (r) => r.kind === 'question'
    )
  )
  const state = workerState(worker)
  const age = elapsed(worker.createdAt, now)
  const tone = workerTone(worker)
  return (
    <>
      <span className="map-worker-head">
        <WorkerAvatar worker={worker} />
        <span className="map-worker-title">{workerTitle(worker)}</span>
        <span className="map-time">{t(`map.age.${age.unit}`, { count: age.value })}</span>
      </span>
      <span className="sr-only">{t(`workerState.${state}`)}</span>
      {node.height > 100 ? (
        <Approval node={node} />
      ) : hasQuestion ? (
        <span className="map-worker-line wait">{t('map.needsAnswer')}</span>
      ) : line ? (
        <span className={line[0] === 'm' ? 'map-worker-line mono' : 'map-worker-line'}>
          {line.slice(1)}
        </span>
      ) : node.height > 40 ? (
        <span className={`map-worker-line ${tone}`}>{t(`workerState.${state}`)}</span>
      ) : null}
      {node.childCount ? (
        <button
          type="button"
          className="map-toggle"
          tabIndex={-1}
          aria-label={t(node.collapsed ? 'map.expand' : 'map.collapse')}
          onClick={(event) => {
            event.stopPropagation()
            toggleCollapsed(worker.id)
          }}
        >
          {node.collapsed ? node.childCount : '−'}
        </button>
      ) : null}
    </>
  )
}
export const MapNodeView = memo(function MapNodeView({
  node,
  project,
  hue,
  selected,
  dim,
  now
}: {
  node: MapNode
  project?: WorkerProject
  hue: string
  selected: boolean
  dim: boolean
  now: number
}) {
  const { t } = useTranslation()
  const name = useAppStore((s) => s.settings.profile.name)
  const tone = node.kind === 'worker' ? workerTone(node.worker) : null
  const state =
    tone === 'wait' || tone === 'bad'
      ? tone
      : tone === 'run' || tone === 'queue'
        ? 'live'
        : tone
          ? 'ended'
          : ''
  const quiet =
    (node.kind === 'project' && node.quiet) || (node.kind === 'device' && !node.online)
      ? 'quiet'
      : ''
  return (
    <div
      role="treeitem"
      tabIndex={-1}
      data-node={node.id}
      aria-selected={selected}
      className={`map-node ${node.kind} ${state} ${quiet} ${node.side < 0 ? 'left' : ''} ${dim ? 'dim' : ''}`}
      style={
        {
          '--owl-c': hue,
          width: node.width,
          height: node.height,
          transform: `translate(${node.x}px, ${node.y}px)`
        } as React.CSSProperties
      }
    >
      {node.kind === 'root' ? (
        <>
          <UserAvatar />
          <strong>{name ?? t('map.you')}</strong>
        </>
      ) : node.kind === 'device' ? (
        <DeviceHub node={node} />
      ) : node.kind === 'project' ? (
        <ProjectBody node={node} project={project} />
      ) : node.kind === 'worker' ? (
        <WorkerBody node={node} now={now} />
      ) : node.kind === 'day' ? (
        <DayBody node={node} now={now} />
      ) : node.kind === 'done' ? (
        <>
          {node.open ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
          <span>{t('map.done', { count: node.count })}</span>
        </>
      ) : (
        <>
          <i className="router-dot hollow" aria-hidden />
          <span>{t('router.keptWorktrees')}</span>
        </>
      )}
    </div>
  )
})
