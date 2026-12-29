import type {
  WorkflowDetail,
  WorkflowItem,
  WorkflowOutlineStep,
  WorkflowRunItem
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
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMinuteClock, useRelativeTime } from '../app/relative-time'
import { CodeView } from '../files/CodeView'
import '../files/files.css'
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
            <span>{workflow.language.toUpperCase()}</span>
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

/** Starts a run by hand: params as JSON, `{}` when the script needs none. */
function RunForm({ name, onClose }: { name: string; onClose: () => void }) {
  const { t } = useTranslation()
  const run = useWorkflowsStore((s) => s.run)
  const id = useId()
  const [text, setText] = useState('{}')
  const [problem, setProblem] = useState<string | null>(null)
  const parsed = (): { ok: true; value: unknown } | { ok: false } => {
    if (!text.trim()) return { ok: true, value: {} }
    try {
      return { ok: true, value: JSON.parse(text) }
    } catch {
      return { ok: false }
    }
  }
  return (
    <div className="workflow-run-form">
      <label htmlFor={id}>{t('workflows.params')}</label>
      <textarea
        id={id}
        className="owlto-setting-textarea code"
        rows={4}
        spellCheck={false}
        value={text}
        aria-invalid={problem ? true : undefined}
        onChange={(event) => {
          setText(event.target.value)
          setProblem(null)
        }}
      />
      <p className="workflows-note">{t('workflows.paramsHelp')}</p>
      {problem ? (
        <p className="workflows-note bad" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="workflow-run-actions">
        <Button size="sm" variant="ghost" onClick={onClose}>
          {t('workflows.cancel')}
        </Button>
        <ActionButton
          size="sm"
          icon={<PlayIcon size={14} />}
          doneLabel={t('workflows.started')}
          onAction={async () => {
            const params = parsed()
            if (!params.ok) {
              setProblem(t('workflows.paramsInvalid'))
              return 'quiet'
            }
            await run(name, params.value)
            setTimeout(onClose, 900)
            return 'done'
          }}
        >
          {t('workflows.start')}
        </ActionButton>
      </div>
    </div>
  )
}

function Detail({ detail, now }: { detail: WorkflowDetail; now: number }) {
  const { t } = useTranslation()
  const relative = useRelativeTime()
  const item = useWorkflowsStore((s) => s.workflows?.find((w) => w.name === detail.name))
  const [view, setView] = useState<'flow' | 'code'>('flow')
  const [line, setLine] = useState<number | null>(null)
  const [running, setRunning] = useState(false)
  const openStep = (step: WorkflowOutlineStep) => {
    setLine(step.line)
    setView('code')
  }
  return (
    <>
      <div className="workflow-detail-head">
        <span className="workflow-meta">
          <span>{t('workflows.version', { version: detail.version })}</span>
          <span>{detail.language.toUpperCase()}</span>
          <span>{t('workflows.updated', { time: relative(detail.updatedAt, now) })}</span>
        </span>
        {detail.description ? (
          <p className="workflow-detail-description">{detail.description}</p>
        ) : null}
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
          {running ? null : (
            <Button size="sm" variant="outline" onClick={() => setRunning(true)}>
              <PlayIcon size={14} />
              {t('workflows.run')}
            </Button>
          )}
        </div>
        {running ? <RunForm name={detail.name} onClose={() => setRunning(false)} /> : null}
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
          {detail.lastRun ? (
            <p className="workflows-note">
              {t('workflows.chartMarks', {
                status: t(`workflows.status.${detail.lastRun.status}`)
              })}
            </p>
          ) : null}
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
