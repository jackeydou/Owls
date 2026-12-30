import type {
  WorkflowDetail,
  WorkflowItem,
  WorkflowJsonSchema,
  WorkflowOutlineStep,
  WorkflowRunItem,
  WorkflowRunWait
} from '@owlto/sdk/shared/workflows'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  EllipsisIcon,
  PlayIcon,
  TrashIcon
} from '@renderer/components/ui/icons'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@renderer/components/ui/menu'
import { SegmentedControl } from '@renderer/components/ui/segmented-control'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMinuteClock, useRelativeTime } from '../app/relative-time'
import { CodeView } from '../files/CodeView'
import '../files/files.css'
import { checkValue, initialValue, SchemaForm } from './SchemaForm'
import { useWorkflowsStore, watchWorkflows } from './store'
import { WorkflowChart } from './WorkflowChart'
import './workflows.css'

const TONE: Record<WorkflowRunItem['status'], 'run' | 'wait' | 'done' | 'bad' | 'muted'> = {
  queued: 'run',
  running: 'run',
  waiting: 'wait',
  paused: 'wait',
  waitingForPause: 'wait',
  complete: 'done',
  errored: 'bad',
  terminated: 'muted'
}
const tone = (status: WorkflowRunItem['status']) => TONE[status]

function RowMenu({ workflow }: { workflow: WorkflowItem }) {
  const { t } = useTranslation()
  const remove = useWorkflowsStore((s) => s.remove)
  const [confirm, setConfirm] = useState(false)
  return (
    <Menu onOpenChange={(open) => open || setConfirm(false)}>
      <MenuTrigger asChild>
        <IconButton
          size="sm"
          label={t('workflows.more')}
          tooltip={t('workflows.more')}
          icon={<EllipsisIcon size={16} />}
        />
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem
          className="text-destructive"
          onSelect={(event) => {
            if (confirm) return void remove(workflow.name)
            event.preventDefault()
            setConfirm(true)
          }}
        >
          <TrashIcon size={14} />
          {t(confirm ? 'workflows.confirmDelete' : 'workflows.delete')}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

function Row({ workflow, now }: { workflow: WorkflowItem; now: number }) {
  const { t } = useTranslation()
  const relative = useRelativeTime()
  const show = useWorkflowsStore((s) => s.show)
  const last = workflow.runs[0]
  return (
    <li className="workflow-row">
      <div className="workflow-head">
        <button type="button" className="workflow-main" onClick={() => show(workflow.name)}>
          <span className="workflow-title">
            <strong>{workflow.name}</strong>
            <ChevronRightIcon size={14} className="workflow-chevron" />
          </span>
          <span className="workflow-meta">
            <span>{t('workflows.version', { version: workflow.version })}</span>
            {workflow.active ? (
              <span className="run">{t('workflows.active', { count: workflow.active })}</span>
            ) : last ? (
              <span className={tone(last.status)}>
                {t(`workflows.status.${last.status}`)} · {relative(last.createdAt, now)}
              </span>
            ) : (
              <span>{t('workflows.neverRun')}</span>
            )}
          </span>
          {workflow.description ? (
            <span className="workflow-description">{workflow.description}</span>
          ) : null}
        </button>
        <div className="workflow-side">
          <RowMenu workflow={workflow} />
        </div>
      </div>
    </li>
  )
}

function Runs({ runs, now }: { runs: WorkflowRunItem[]; now: number }) {
  const { t } = useTranslation()
  const relative = useRelativeTime()
  if (!runs.length) return <p className="workflows-note">{t('workflows.neverRun')}</p>
  return (
    <ul className="workflow-runs" aria-label={t('workflows.recentRuns')}>
      {runs.map((run) => (
        <li key={run.runId}>
          <span className={`workflow-dot ${tone(run.status)}`} aria-hidden />
          <span className="workflow-run-status">{t(`workflows.status.${run.status}`)}</span>
          <time dateTime={run.createdAt}>{relative(run.createdAt, now)}</time>
          {run.error ? <span className="workflow-run-error">{run.error}</span> : null}
        </li>
      ))}
    </ul>
  )
}

/** A form from a script's zod schema, checked before it is sent. */
function InputForm({
  schema,
  submitLabel,
  doneLabel,
  icon,
  onSubmit,
  onCancel
}: {
  schema: WorkflowJsonSchema
  submitLabel: string
  doneLabel: string
  icon?: ReactNode
  onSubmit: (value: unknown) => Promise<void>
  onCancel?: () => void
}) {
  const { t } = useTranslation()
  const [value, setValue] = useState(() => initialValue(schema))
  const [errors, setErrors] = useState<Record<string, string>>({})
  return (
    <div className="workflow-run-form">
      <SchemaForm
        schema={schema}
        value={value}
        errors={errors}
        onChange={(next) => {
          setValue(next)
          setErrors({})
        }}
      />
      <div className="workflow-run-actions">
        {onCancel ? (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            {t('workflows.cancel')}
          </Button>
        ) : null}
        <ActionButton
          size="sm"
          icon={icon}
          doneLabel={doneLabel}
          onAction={async () => {
            const found = checkValue(schema, value, t)
            if (Object.keys(found).length) {
              setErrors(found)
              return 'quiet'
            }
            await onSubmit(value)
            return 'done'
          }}
        >
          {submitLabel}
        </ActionButton>
      </div>
    </div>
  )
}

/** Where a run waits for the user: one form per waiting step that described its event. */
function Waits({ runId, waits }: { runId: string; waits: WorkflowRunWait[] }) {
  const { t } = useTranslation()
  const sendEvent = useWorkflowsStore((s) => s.sendEvent)
  return (
    <>
      {waits.map((wait) => (
        <section key={`${wait.step}:${wait.eventType}`} className="workflow-wait">
          <h3>
            <span className="workflow-dot wait" aria-hidden />
            {wait.step}
          </h3>
          <InputForm
            schema={wait.schema}
            submitLabel={t('workflows.send')}
            doneLabel={t('workflows.sent')}
            onSubmit={(payload) => sendEvent(runId, wait.eventType, payload)}
          />
        </section>
      ))}
    </>
  )
}

/** Starts a run: at once when the script takes no params, else through its params form. */
function RunButton({
  detail,
  running,
  onOpen
}: {
  detail: WorkflowDetail
  running: boolean
  onOpen: () => void
}) {
  const { t } = useTranslation()
  const run = useWorkflowsStore((s) => s.run)
  if (running) return null
  if (detail.paramsSchema)
    return (
      <Button size="sm" variant="outline" onClick={onOpen}>
        <PlayIcon size={14} />
        {t('workflows.run')}
      </Button>
    )
  return (
    <ActionButton
      size="sm"
      variant="outline"
      icon={<PlayIcon size={14} />}
      doneLabel={t('workflows.started')}
      onAction={async () => {
        await run(detail.name, {})
        return 'done'
      }}
    >
      {t('workflows.run')}
    </ActionButton>
  )
}

/** The description, cut to two lines; a click shows the rest when there is more. */
function Description({ text }: { text: string }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node || open) return
    const measure = () => setLong(node.scrollHeight > node.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [open, text])
  return (
    <button
      ref={ref}
      type="button"
      className="workflow-detail-description"
      data-open={open || undefined}
      data-long={long || undefined}
      aria-expanded={long || open ? open : undefined}
      disabled={!long && !open}
      onClick={() => setOpen(!open)}
    >
      {text}
    </button>
  )
}

function Detail({ detail, now }: { detail: WorkflowDetail; now: number }) {
  const { t } = useTranslation()
  const relative = useRelativeTime()
  const item = useWorkflowsStore((s) => s.workflows?.find((w) => w.name === detail.name))
  const [view, setView] = useState<'flow' | 'code'>('flow')
  const [line, setLine] = useState<number | null>(null)
  const [running, setRunning] = useState(false)
  const run = useWorkflowsStore((s) => s.run)
  const openStep = (step: WorkflowOutlineStep) => {
    setLine(step.line)
    setView('code')
  }
  return (
    <>
      <div className="workflow-detail-head">
        <span className="workflow-meta">
          <span>{t('workflows.version', { version: detail.version })}</span>
          <span>{t('workflows.updated', { time: relative(detail.updatedAt, now) })}</span>
        </span>
        {detail.description ? <Description text={detail.description} /> : null}
        <div className="workflow-detail-bar">
          <SegmentedControl
            label={t('workflows.view')}
            value={view}
            onValueChange={setView}
            options={[
              { value: 'flow', label: t('workflows.flow') },
              { value: 'code', label: t('workflows.code') }
            ]}
          />
          <RunButton detail={detail} running={running} onOpen={() => setRunning(true)} />
        </div>
        {running && detail.paramsSchema ? (
          <InputForm
            key={detail.version}
            schema={detail.paramsSchema}
            submitLabel={t('workflows.start')}
            doneLabel={t('workflows.started')}
            icon={<PlayIcon size={14} />}
            onSubmit={async (params) => {
              await run(detail.name, params)
              setTimeout(() => setRunning(false), 900)
            }}
            onCancel={() => setRunning(false)}
          />
        ) : null}
        {detail.lastRun?.waits.length ? (
          <Waits runId={detail.lastRun.runId} waits={detail.lastRun.waits} />
        ) : null}
      </div>
      {view === 'flow' ? (
        <div className="workflow-chart-wrap">
          {detail.outline.ok ? (
            detail.outline.steps.length ? (
              <WorkflowChart
                steps={detail.outline.steps}
                runSteps={detail.lastRun?.steps ?? null}
                onStep={openStep}
              />
            ) : (
              <p className="workflows-note">{t('workflows.noSteps')}</p>
            )
          ) : (
            <p className="workflows-note bad">
              {t('workflows.outlineFailed', { error: detail.outline.error })}
            </p>
          )}
        </div>
      ) : (
        <div className="file-viewer-body workflow-code">
          <CodeView text={detail.source} line={line} />
        </div>
      )}
      <h3 className="workflow-section">{t('workflows.recentRuns')}</h3>
      <Runs runs={item?.runs ?? []} now={now} />
    </>
  )
}

/** The right sidebar's Owlto Workflow tab: saved workflows, each with its flow, code and runs. */
export function WorkflowsPane() {
  const { t } = useTranslation()
  const { workflows, failed, open, show } = useWorkflowsStore()
  const now = useMinuteClock()
  useEffect(() => watchWorkflows(), [])
  const openItem = open ? workflows?.find((w) => w.name === open.name) : undefined
  return (
    <section className="router-right-pane workflows-pane" aria-label={t('workflows.title')}>
      {open ? (
        <>
          <header className="workflow-detail-title">
            <IconButton
              size="sm"
              label={t('workflows.back')}
              tooltip={t('workflows.back')}
              icon={<ArrowLeftIcon size={16} />}
              onClick={() => show(null)}
            />
            <h2>{open.name}</h2>
            {openItem ? <RowMenu workflow={openItem} /> : null}
          </header>
          {open.state === 'ready' ? (
            <Detail detail={open.detail} now={now} />
          ) : (
            <p className={open.state === 'loading' ? 'workflows-note' : 'workflows-note bad'}>
              {t(`workflows.detail.${open.state}`)}
            </p>
          )}
        </>
      ) : (
        <>
          <header>
            <h2>{t('workflows.title')}</h2>
          </header>
          {failed ? <p className="workflows-note bad">{t('workflows.failed')}</p> : null}
          {!workflows ? (
            failed ? null : (
              <p className="workflows-note">{t('workflows.loading')}</p>
            )
          ) : workflows.length ? (
            <ul className="workflows-list" aria-label={t('workflows.list')}>
              {workflows.map((workflow) => (
                <Row key={workflow.name} workflow={workflow} now={now} />
              ))}
            </ul>
          ) : (
            <p className="workflows-note">{t('workflows.empty')}</p>
          )}
        </>
      )}
    </section>
  )
}
