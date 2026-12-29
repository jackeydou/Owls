import type { WorkflowItem, WorkflowRunItem } from '@owlto/sdk/shared/workflows'
import { IconButton } from '@renderer/components/ui/icon-button'
import { ChevronRightIcon, EllipsisIcon, TrashIcon } from '@renderer/components/ui/icons'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@renderer/components/ui/menu'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMinuteClock, useRelativeTime } from '../app/relative-time'
import { useWorkflowsStore, watchWorkflows } from './store'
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
  const [open, setOpen] = useState(false)
  const last = workflow.runs[0]
  return (
    <li className={open ? 'workflow-row open' : 'workflow-row'}>
      <div className="workflow-head">
        <button
          type="button"
          className="workflow-main"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <span className="workflow-title">
            <ChevronRightIcon size={14} className="workflow-chevron" />
            <strong>{workflow.name}</strong>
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
            <span className={open ? 'workflow-description full' : 'workflow-description'}>
              {workflow.description}
            </span>
          ) : null}
        </button>
        <div className="workflow-side">
          <RowMenu workflow={workflow} />
        </div>
      </div>
      {open ? (
        <div className="workflow-detail">
          <span className="workflow-detail-meta">
            {t('workflows.updated', { time: relative(workflow.updatedAt, now) })}
          </span>
          {workflow.runs.length ? (
            <ul className="workflow-runs" aria-label={t('workflows.recentRuns')}>
              {workflow.runs.map((run) => (
                <li key={run.runId}>
                  <span className={`workflow-dot ${tone(run.status)}`} aria-hidden />
                  <span className="workflow-run-status">{t(`workflows.status.${run.status}`)}</span>
                  <time dateTime={run.createdAt}>{relative(run.createdAt, now)}</time>
                  {run.error ? <span className="workflow-run-error">{run.error}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <span className="workflow-detail-meta">{t('workflows.neverRun')}</span>
          )}
        </div>
      ) : null}
    </li>
  )
}

/** The right sidebar's reusable flows: the durable workflows agents saved, with recent runs. */
export function WorkflowsPane() {
  const { t } = useTranslation()
  const { workflows, failed } = useWorkflowsStore()
  const now = useMinuteClock()
  useEffect(() => watchWorkflows(), [])
  return (
    <section className="router-right-pane workflows-pane" aria-label={t('workflows.title')}>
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
      {workflows?.length ? <p className="workflows-note">{t('workflows.note')}</p> : null}
    </section>
  )
}
