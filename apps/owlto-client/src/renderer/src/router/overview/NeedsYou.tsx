import type { AgentRequest } from '@owlto/sdk/shared/app'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { type ReactNode, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { UIError } from '../../app/failures'
import { OwlAvatar } from '../../app/OwlAvatar'
import { useAppStore } from '../../app/store'
import { backendFor } from '../../remote/backend'
import { useDeviceLook } from '../../remote/device-look'
import { elapsed, workerTitle } from '../activity'
import { openThread, openWorker } from '../open-worker'
import { useRouterStore } from '../store'
import type { OverviewAsk } from './asks'
import { type Need, plainExcerpt, quickAnswers } from './tasks'
import { useOpening } from './useOpening'
import { useSize } from './useSize'
import { type DeviceOf, DeviceTag, ProjectTag } from './Where'

/** A card's narrowest width and the gap between cards, as in overview.css. */
const CARD = 316
const GAP = 10
/** Two rows, or three cards one above another; the rest fold so work in progress stays in view. */
const roomFor = (width: number): number => Math.max(3, Math.floor((width + GAP) / (CARD + GAP)) * 2)

/** The heart of a request or report: what the user is asked to allow, answer, or decide. */
function NeedText({ need }: { need: Need }) {
  const { t } = useTranslation()
  const { kind, request, task } = need
  if (kind === 'approval' && request) {
    const text = request.title || request.detail
    // A command is shown whole, scrolling when long: it must be readable before it is allowed.
    if (request.kind === 'command' || text.includes('\n'))
      return (
        <>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a long command scrolls by keyboard too. */}
          <pre tabIndex={0}>{text}</pre>
          {request.title && request.detail ? <small>{request.detail}</small> : null}
        </>
      )
    return (
      <>
        <strong>{text}</strong>
        {request.title && request.detail ? <small>{request.detail}</small> : null}
      </>
    )
  }
  if (kind === 'question' && request)
    return <strong>{request.questions[0]?.question || request.title || request.detail}</strong>
  if (kind === 'waiting') return <strong>{t('overview.waitingBody')}</strong>
  const report = plainExcerpt(task.worker.report?.summary ?? '')
  return (
    <strong>
      {report || t(kind === 'failed' ? 'overview.failedBody' : 'overview.waitingBody')}
    </strong>
  )
}

function Actions({ need, onOpen, opening }: { need: Need; onOpen(): void; opening: boolean }) {
  const { t } = useTranslation()
  const respond = useAppStore((s) => s.respond)
  const resolveWorker = useRouterStore((s) => s.resolveWorker)
  const { task, kind, request } = need
  const { worker, owner } = task
  const open = (label: string, primary: boolean) => (
    <Button
      size="sm"
      variant={primary ? 'default' : 'ghost'}
      data-need-action={primary || undefined}
      pending={opening}
      onClick={onOpen}
    >
      {label}
    </Button>
  )
  // Nothing can be answered on a device that is not reachable.
  if (!task.online) return open(t('overview.open'), true)
  const reply = (input: Omit<Parameters<typeof respond>[0], 'sessionId' | 'requestId'>) => {
    const { id } = request as AgentRequest
    return respond({ sessionId: worker.sessionId, requestId: id, ...input }, owner)
  }
  const answering = request?.status === 'answering'
  if (kind === 'approval')
    return (
      <>
        <ActionButton
          size="sm"
          data-need-action
          pending={answering}
          onAction={() => reply({ decision: 'accept' })}
        >
          {t('approve')}
        </ActionButton>
        <ActionButton
          size="sm"
          variant="ghost"
          disabled={answering}
          onAction={() => reply({ decision: 'decline' })}
        >
          {t('decline')}
        </ActionButton>
      </>
    )
  const answers = quickAnswers(request)
  if (answers)
    return answers.map((answer, index) => (
      <ActionButton
        key={answer}
        size="sm"
        variant="outline"
        data-need-action={index === 0 || undefined}
        disabled={answering}
        onAction={() =>
          reply({
            decision: 'accept',
            answers: { [(request as AgentRequest).questions[0].id]: [answer] }
          })
        }
      >
        {answer}
      </ActionButton>
    ))
  if (kind === 'question') return open(t('overview.answer'), true)
  if (kind === 'waiting') return open(t('overview.open'), true)
  return (
    <>
      {open(t(kind === 'decision' ? 'overview.answer' : 'overview.open'), true)}
      <ActionButton
        size="sm"
        variant="ghost"
        onAction={async () => {
          await resolveWorker(worker.routerId, worker.id, owner)
          return 'quiet'
        }}
      >
        {t('overview.handled')}
      </ActionButton>
    </>
  )
}

function Card({
  workerId,
  tone,
  avatar,
  title,
  label,
  age,
  text,
  where,
  actions,
  onOpen
}: {
  workerId?: string
  tone: 'wait' | 'bad'
  avatar: ReactNode
  title: string
  label: string
  age: { unit: 'm' | 'h' | 'd'; value: number }
  text: ReactNode
  where: ReactNode
  actions: ReactNode
  onOpen(): void
}) {
  const { t } = useTranslation()
  return (
    <li data-overview-id={workerId} className={`overview-need ${tone}`}>
      <div className="overview-need-head">
        {avatar}
        <button type="button" aria-label={t('overview.openTask', { title })} onClick={onOpen}>
          {title}
        </button>
        <em>{label}</em>
        <time>{t(`overview.age.${age.unit}`, { count: age.value })}</time>
      </div>
      <div className="overview-need-text">{text}</div>
      <div className="overview-need-foot">
        <div className="overview-where">{where}</div>
        <div className="overview-need-actions">{actions}</div>
      </div>
    </li>
  )
}

function NeedCard({ need, now }: { need: Need; now: number }) {
  const { t } = useTranslation()
  const { opening, open } = useOpening()
  const { task, kind } = need
  const { worker, owner, online, project } = task
  const onOpen = () =>
    open(worker.id, () => openWorker({ workerId: worker.id, routerId: worker.routerId }, owner))
  return (
    <Card
      workerId={worker.id}
      tone={kind === 'failed' ? 'bad' : 'wait'}
      avatar={<OwlAvatar speaker={worker.provider} />}
      title={workerTitle(worker)}
      label={t(`overview.kind.${kind}`)}
      age={elapsed(worker.updatedAt, now)}
      text={<NeedText need={need} />}
      where={
        <>
          <ProjectTag project={project} />
          <DeviceTag owner={owner} online={online} />
        </>
      }
      actions={<Actions need={need} onOpen={onOpen} opening={opening !== null} />}
      onOpen={onOpen}
    />
  )
}

/** Another device's Router asks to have something done on one of the user's devices. */
function AskCard({ ask, deviceOf, now }: { ask: OverviewAsk; deviceOf: DeviceOf; now: number }) {
  const { t } = useTranslation()
  const { opening, open } = useOpening()
  const { owner, online } = deviceOf(ask.to)
  const from = deviceOf(ask.from)
  const asker = useDeviceLook(from.owner)
  const onOpen = () =>
    open(ask.id, () => openThread(ask.thread.routerId, deviceOf(ask.thread.device).owner))
  const resolve = async (allow: boolean) => {
    const reply = await backendFor(owner).resolvePeerAsk({ askId: ask.id, allow })
    if (!reply.ok) throw new UIError(reply.error)
  }
  return (
    <Card
      tone="wait"
      avatar={<OwlAvatar speaker="router" />}
      title={t('overview.askFrom', { device: asker.name })}
      label={t('overview.kind.ask')}
      age={elapsed(ask.createdAt, now)}
      text={<strong>{ask.title}</strong>}
      where={
        <>
          <DeviceTag {...from} />
          <span aria-hidden>→</span>
          <DeviceTag owner={owner} online={online} />
        </>
      }
      actions={
        online ? (
          <>
            <ActionButton size="sm" data-need-action onAction={() => resolve(true)}>
              {t('peer.allow')}
            </ActionButton>
            <ActionButton size="sm" variant="ghost" onAction={() => resolve(false)}>
              {t('peer.decline')}
            </ActionButton>
          </>
        ) : (
          <Button size="sm" data-need-action pending={opening !== null} onClick={onOpen}>
            {t('overview.open')}
          </Button>
        )
      }
      onOpen={onOpen}
    />
  )
}

/** What is stuck until the user acts, answerable in place. */
export function NeedsYou({
  needs,
  asks,
  deviceOf,
  now
}: {
  needs: Need[]
  asks: OverviewAsk[]
  deviceOf: DeviceOf
  now: number
}) {
  const { t } = useTranslation()
  const [all, setAll] = useState(false)
  const section = useRef<HTMLElement>(null)
  const { width } = useSize(section)
  const room = Math.max(0, roomFor(width) - asks.length)
  const hidden = needs.length - room
  return (
    <section ref={section} className="overview-needs" aria-label={t('overview.needs')}>
      <h2>{t('overview.needs')}</h2>
      <ul>
        {asks.map((ask) => (
          <AskCard key={ask.id} ask={ask} deviceOf={deviceOf} now={now} />
        ))}
        {(all ? needs : needs.slice(0, room)).map((need) => (
          <NeedCard key={need.task.worker.id} need={need} now={now} />
        ))}
      </ul>
      {hidden > 0 ? (
        <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t('overview.fewerNeeds') : t('overview.moreNeeds', { count: hidden })}
        </Button>
      ) : null}
    </section>
  )
}
