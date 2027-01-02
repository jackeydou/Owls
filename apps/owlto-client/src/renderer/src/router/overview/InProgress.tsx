import type { Router } from '@owlto/sdk/shared/app'
import { LoaderIcon } from '@renderer/components/ui/icons'
import { memo, type ReactNode, useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { type AgentSpeaker, OwlAvatar } from '../../app/OwlAvatar'
import { elapsed, type LiveLine, threadTitle, useThreadTitle, workerTitle } from '../activity'
import { openThread, openWorker } from '../open-worker'
import type { OverviewAsk } from './asks'
import { noteDeparture } from './flight'
import { playScene, type SceneKind } from './scenes'
import { type BusyThread, type OverviewTask, plainExcerpt } from './tasks'
import { resolveColors, useThemeVersion } from './theme'
import { useCalm } from './useCalm'
import { useOpening } from './useOpening'
import { useLiveLine } from './useOverview'
import { type DeviceOf, DeviceTag, hueOf, ProjectTag } from './Where'

/** A stable phase per task, so windows side by side never move in step. */
function seedOf(id: string): number {
  let sum = 7
  for (let i = 0; i < id.length; i++) sum = (sum * 31 + id.charCodeAt(i)) % 9973
  return sum / 9973
}

function ActivityWindow({
  id,
  kind,
  hue,
  speaker
}: {
  id: string
  kind: SceneKind
  hue: string
  speaker: AgentSpeaker
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const theme = useThemeVersion()
  const calm = useCalm()
  // biome-ignore lint/correctness/useExhaustiveDependencies: `theme` changes what the colors resolve to.
  useEffect(() => {
    const element = canvas.current
    if (!element?.parentElement) return
    const [color, ink] = resolveColors(element.parentElement, [hue, 'var(--color-foreground)'])
    return playScene(element, { kind, hue: color, ink, seed: seedOf(id) }, calm)
  }, [id, kind, hue, calm, theme])
  return (
    <span className="overview-window" aria-hidden>
      <canvas ref={canvas} />
      <OwlAvatar speaker={speaker} />
    </span>
  )
}

function Unit({
  id,
  window,
  title,
  age,
  line,
  mono = false,
  where,
  dim = false,
  busy,
  onOpen
}: {
  id: string
  window: ReactNode
  title: string
  age: { unit: 'm' | 'h' | 'd'; value: number }
  line: string
  mono?: boolean
  where: ReactNode
  dim?: boolean
  busy: boolean
  onOpen(): void
}) {
  const { t } = useTranslation()
  const button = useRef<HTMLButtonElement>(null)
  // The element is still in place while this cleans up, so the light can start from it.
  useLayoutEffect(() => {
    const element = button.current
    return () => {
      if (element) noteDeparture(id, element.getBoundingClientRect())
    }
  }, [id])
  return (
    <li>
      <button
        ref={button}
        type="button"
        className="overview-task"
        data-overview-id={id}
        data-dim={dim || undefined}
        aria-busy={busy || undefined}
        onClick={onOpen}
      >
        {window}
        <span className="overview-task-text">
          <span className="overview-task-head">
            <b>{title}</b>
            {busy ? (
              <LoaderIcon size={13} className="animate-spin" aria-hidden />
            ) : (
              <time>{t(`overview.age.${age.unit}`, { count: age.value })}</time>
            )}
          </span>
          <span className={mono ? 'overview-task-line mono' : 'overview-task-line'}>{line}</span>
          <span className="overview-where">{where}</span>
        </span>
      </button>
    </li>
  )
}

const sceneOf = (line: LiveLine | null): SceneKind =>
  !line || line.kind === 'request' ? 'thinking' : line.kind

const WorkerUnit = memo(function WorkerUnit({ task, now }: { task: OverviewTask; now: number }) {
  const { t } = useTranslation()
  const { opening, open } = useOpening()
  const { worker, owner, online, project } = task
  const line = useLiveLine(worker.sessionId, owner)
  const queued = worker.status === 'queued'
  const mono = !queued && (line?.kind === 'command' || line?.kind === 'files')
  const text = !online
    ? t('overview.offlineNote')
    : queued
      ? t('overview.queued')
      : line
        ? mono
          ? line.text
          : plainExcerpt(line.text, 140)
        : t(worker.status === 'starting' ? 'overview.starting' : 'overview.thinking')
  return (
    <Unit
      id={worker.id}
      window={
        <ActivityWindow
          id={worker.id}
          kind={queued || !online ? 'queued' : sceneOf(line)}
          hue={hueOf(project)}
          speaker={worker.provider}
        />
      }
      title={workerTitle(worker)}
      age={elapsed(worker.createdAt, now)}
      line={text}
      mono={mono && online}
      dim={queued || !online}
      where={
        <>
          <ProjectTag project={project} />
          <DeviceTag owner={owner} online={online} />
        </>
      }
      busy={opening !== null}
      onOpen={() =>
        open(worker.id, () => openWorker({ workerId: worker.id, routerId: worker.routerId }, owner))
      }
    />
  )
})

/** A thread whose Router is thinking and has no worker out yet, such as one just asked. */
function ThreadUnit({ router, owner, online, now }: BusyThread & { router: Router; now: number }) {
  const { t } = useTranslation()
  const untitled = useThreadTitle()
  const { opening, open } = useOpening()
  return (
    <Unit
      id={router.id}
      window={
        <ActivityWindow
          id={router.id}
          kind="thinking"
          hue="var(--color-muted-foreground)"
          speaker="router"
        />
      }
      title={threadTitle(router, untitled)}
      age={elapsed(router.updatedAt, now)}
      line={t('overview.thinking')}
      where={<DeviceTag owner={owner} online={online} />}
      busy={opening !== null}
      onOpen={() => open(router.id, () => openThread(router.id, owner))}
    />
  )
}

/** An ask on its way to another device that has not started a worker for it yet. */
function AskUnit({ ask, deviceOf, now }: { ask: OverviewAsk; deviceOf: DeviceOf; now: number }) {
  const { t } = useTranslation()
  const { opening, open } = useOpening()
  return (
    <Unit
      id={ask.id}
      window={
        <ActivityWindow
          id={ask.id}
          kind={ask.status === 'running' ? 'thinking' : 'queued'}
          hue="var(--color-muted-foreground)"
          speaker="router"
        />
      }
      title={ask.title}
      age={elapsed(ask.createdAt, now)}
      line={t(`peer.status.${ask.status}`)}
      where={
        <>
          <DeviceTag {...deviceOf(ask.from)} />
          <span aria-hidden>→</span>
          <DeviceTag {...deviceOf(ask.to)} />
        </>
      }
      busy={opening !== null}
      onOpen={() =>
        open(ask.id, () => openThread(ask.thread.routerId, deviceOf(ask.thread.device).owner))
      }
    />
  )
}

/** What is moving right now, each opening its thread. */
export function InProgress({
  tasks,
  busy,
  asks,
  deviceOf,
  now
}: {
  tasks: OverviewTask[]
  busy: BusyThread[]
  asks: OverviewAsk[]
  deviceOf: DeviceOf
  now: number
}) {
  const { t } = useTranslation()
  return (
    <section className="overview-running" aria-label={t('overview.running')}>
      <h2>{t('overview.running')}</h2>
      <ul>
        {tasks.map((task) => (
          <WorkerUnit key={task.worker.id} task={task} now={now} />
        ))}
        {asks.map((ask) => (
          <AskUnit key={ask.id} ask={ask} deviceOf={deviceOf} now={now} />
        ))}
        {busy.map((thread) => (
          <ThreadUnit key={thread.router.id} {...thread} now={now} />
        ))}
      </ul>
    </section>
  )
}
