import { countedTasks, type Goal, type GoalTask, goalNeedsUser } from '@owlto/sdk/shared/goals'
import { ActionButton } from '@renderer/components/ui/action-button'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  ClockIcon,
  CollapseIcon,
  EllipsisIcon,
  GoalIcon,
  HandIcon,
  LoaderIcon,
  MoonZIcon,
  PlusIcon,
  TrashIcon
} from '@renderer/components/ui/icons'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger
} from '@renderer/components/ui/menu'
import { ResizeHandle } from '@renderer/components/ui/resize-handle'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AgentIcon } from '../router/AgentIcon'
import { usePaneWidth } from '../router/pane-width'
import { useRouterStore } from '../router/store'
import { goalAction, useGoalsStore } from './store'
import './goals.css'

/** Task numbers as the user reads them: t3 is 3. */
const taskNumber = (id: string) => id.replace(/^t/, '')

function Progress({ goal }: { goal: Goal }) {
  const tasks = countedTasks(goal)
  const done = tasks.filter((t) => t.state === 'done').length
  const share = tasks.length ? Math.round((done / tasks.length) * 100) : 0
  return (
    <span className="goal-progress">
      <span className="goal-progress-bar" aria-hidden>
        <span style={{ width: `${share}%` }} />
      </span>
      {done} / {tasks.length}
    </span>
  )
}

/** What sits at the end of a goal's head: its state, or its progress while it runs. */
function GoalState({ goal }: { goal: Goal }) {
  const { t } = useTranslation()
  if (goal.status === 'draft') return <span className="goal-tag">{t('goals.draft')}</span>
  if (goal.status === 'done')
    return (
      <span className="goal-state-done" role="img" aria-label={t('goals.done')}>
        <CircleCheckIcon size={15} />
      </span>
    )
  return (
    <>
      <Progress goal={goal} />
      {goal.status === 'paused' ? (
        <span className="goal-state-paused" role="img" aria-label={t('goals.paused')}>
          <MoonZIcon size={14} />
        </span>
      ) : null}
    </>
  )
}

function TaskMark({ goal, task }: { goal: Goal; task: GoalTask }) {
  const { t } = useTranslation()
  if (goal.status === 'draft')
    return <span className="goal-task-number">{taskNumber(task.id)}</span>
  if (task.state === 'done')
    return (
      <span className="goal-task-mark is-done" role="img" aria-label={t('goals.state.done')}>
        <CircleCheckIcon size={16} />
      </span>
    )
  if (task.state === 'running')
    return (
      <span className="goal-task-mark is-running" role="img" aria-label={t('goals.state.running')}>
        <LoaderIcon size={16} className="animate-spin" />
      </span>
    )
  if (task.assignee === 'user' && task.state === 'todo')
    return (
      <span className="goal-task-mark is-you" role="img" aria-label={t('goals.state.you')}>
        <HandIcon size={16} />
      </span>
    )
  return (
    <span
      className="goal-task-mark"
      role="img"
      aria-label={t(task.state === 'skipped' ? 'goals.state.skipped' : 'goals.state.todo')}
    >
      <CircleDashedIcon size={16} />
    </span>
  )
}

function Assignee({ task }: { task: GoalTask }) {
  const { t } = useTranslation()
  const provider = useRouterStore((s) =>
    task.workerId ? s.workers.find((w) => w.id === task.workerId)?.provider : undefined
  )
  if (task.assignee === 'user') return <span className="goal-you">{t('goals.you')}</span>
  return provider ? <AgentIcon provider={provider} /> : null
}

function TaskRow({ goal, task }: { goal: Goal; task: GoalTask }) {
  const { t } = useTranslation()
  const waits = goal.status !== 'done' && task.state === 'todo' && task.dependsOn.length > 0
  return (
    <li className="goal-task" data-state={task.state}>
      <TaskMark goal={goal} task={task} />
      <span className="goal-task-title">{task.title}</span>
      {waits ? (
        <span className="goal-task-after">
          {t('goals.after', { tasks: task.dependsOn.map(taskNumber).join(', ') })}
        </span>
      ) : null}
      <Assignee task={task} />
    </li>
  )
}

/** A change the agent asked for after the goal started, with the user's two answers. */
function ProposalRow({ goal, task }: { goal: Goal; task: GoalTask | null }) {
  const { t } = useTranslation()
  const adding = task?.proposal === 'add'
  const label = task
    ? adding
      ? t('goals.proposedAdd')
      : t('goals.proposedDelete')
    : t('goals.proposedDeleteGoal')
  const answer = (accept: boolean) => () =>
    goalAction({ kind: 'proposal', goalId: goal.id, taskId: task?.id ?? null, accept })
  return (
    <div className="goal-proposal">
      <span className="goal-proposal-icon" aria-hidden>
        {adding ? <PlusIcon size={14} /> : <TrashIcon size={14} />}
      </span>
      <span className="goal-proposal-text">
        <span className="goal-proposal-kind">{label}</span>
        {task ? task.title : null}
      </span>
      <ActionButton size="sm" variant="ghost" onAction={answer(false)}>
        {adding ? t('goals.rejectAdd') : t('goals.reject')}
      </ActionButton>
      <ActionButton size="sm" variant="outline" onAction={answer(true)}>
        {adding ? t('goals.accept') : t('goals.acceptDelete')}
      </ActionButton>
    </div>
  )
}

/** A task only the user can do, at the top of its goal, with the button that finishes it. */
function UserTaskRow({ goal, task }: { goal: Goal; task: GoalTask }) {
  const { t } = useTranslation()
  return (
    <div className="goal-ask">
      <HandIcon size={15} />
      <span className="goal-ask-text">{task.title}</span>
      {goal.status === 'draft' ? null : (
        <ActionButton
          size="sm"
          onAction={() => goalAction({ kind: 'task-done', goalId: goal.id, taskId: task.id })}
        >
          {t('goals.finishedTask')}
        </ActionButton>
      )}
    </div>
  )
}

function GoalMenu({ goal }: { goal: Goal }) {
  const { t } = useTranslation()
  const run = (kind: 'pause' | 'resume' | 'complete' | 'reopen' | 'remove') => () =>
    void goalAction({ kind, goalId: goal.id })
  return (
    <Menu modal={false}>
      <MenuTrigger asChild>
        <IconButton
          size="sm"
          className="goal-more"
          label={t('goals.more', { title: goal.title })}
          icon={<EllipsisIcon size={15} />}
        />
      </MenuTrigger>
      <MenuContent align="end" className="min-w-[168px]">
        {goal.status === 'active' ? (
          <MenuItem onSelect={run('pause')}>{t('goals.pause')}</MenuItem>
        ) : null}
        {goal.status === 'paused' ? (
          <MenuItem onSelect={run('resume')}>{t('goals.resume')}</MenuItem>
        ) : null}
        {goal.status === 'active' || goal.status === 'paused' ? (
          <MenuItem onSelect={run('complete')}>{t('goals.complete')}</MenuItem>
        ) : null}
        {goal.status === 'done' ? (
          <MenuItem onSelect={run('reopen')}>{t('goals.reopen')}</MenuItem>
        ) : null}
        {goal.status === 'draft' ? null : <MenuSeparator />}
        <MenuItem className="text-(--owl-bad)" onSelect={run('remove')}>
          {t('goals.delete')}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

function GoalBody({ goal }: { goal: Goal }) {
  const { t } = useTranslation()
  const open = goal.status !== 'done'
  const userTasks = open
    ? goal.tasks.filter((t) => t.assignee === 'user' && t.state === 'todo' && !t.proposal)
    : []
  const proposals = open ? goal.tasks.filter((t) => t.proposal !== null) : []
  const tasks = goal.tasks.filter((t) => t.proposal !== 'add')
  const allMet = goal.criteria.length > 0 && goal.criteria.every((c) => c.met)
  return (
    <div className="goal-body">
      {goal.status !== 'draft'
        ? userTasks.map((task) => <UserTaskRow key={task.id} goal={goal} task={task} />)
        : null}
      {goal.deleteProposed && open ? <ProposalRow goal={goal} task={null} /> : null}
      {goal.criteria.length ? (
        <>
          <h4 className="goal-heading">{t('goals.criteria')}</h4>
          <ul className="goal-criteria">
            {goal.criteria.map((c) => (
              <li key={c.text} data-met={c.met}>
                {goal.status === 'draft' ? (
                  <span className="goal-dot" aria-hidden />
                ) : c.met ? (
                  <CircleCheckIcon size={15} />
                ) : (
                  <CircleDashedIcon size={15} />
                )}
                <span>{c.text}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {tasks.length ? (
        <>
          <h4 className="goal-heading">{t('goals.tasks')}</h4>
          <ol className="goal-tasks">
            {tasks.map((task) => (
              <TaskRow key={task.id} goal={goal} task={task} />
            ))}
          </ol>
        </>
      ) : null}
      {proposals.length ? (
        <div className="goal-proposals">
          {proposals.map((task) => (
            <ProposalRow key={task.id} goal={goal} task={task} />
          ))}
        </div>
      ) : null}
      {goal.question && open ? (
        <p className="goal-question">
          <strong>{t('goals.question')}</strong>
          {goal.question}
        </p>
      ) : null}
      {goal.checkTime && open ? (
        <div className="goal-meta">
          <ClockIcon size={13} />
          {t('goals.check', { time: goal.checkTime })}
        </div>
      ) : null}
      {goal.status === 'draft' ? (
        <div className="goal-actions">
          <ActionButton size="sm" onAction={() => goalAction({ kind: 'start', goalId: goal.id })}>
            {t('goals.start')}
          </ActionButton>
        </div>
      ) : goal.status === 'active' && allMet ? (
        <div className="goal-actions">
          <ActionButton
            size="sm"
            onAction={() => goalAction({ kind: 'complete', goalId: goal.id })}
          >
            {t('goals.complete')}
          </ActionButton>
        </div>
      ) : null}
    </div>
  )
}

function GoalItem({ goal, open, onToggle }: { goal: Goal; open: boolean; onToggle: () => void }) {
  const { t } = useTranslation()
  return (
    <section className="goal-item" data-status={goal.status} data-open={open}>
      <div className="goal-head">
        <button
          type="button"
          className="goal-toggle"
          aria-expanded={open}
          aria-label={t('goals.toggle', { title: goal.title })}
          onClick={onToggle}
        >
          {open ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
          <span className="goal-title">{goal.title}</span>
        </button>
        <GoalState goal={goal} />
        <GoalMenu goal={goal} />
      </div>
      {open ? <GoalBody goal={goal} /> : null}
    </section>
  )
}

/** The goals as a flat list; the first one is open until the user picks. */
function GoalList({ goals, initial }: { goals: Goal[]; initial?: string }) {
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(initial ? [initial] : goals[0] && goals[0].status !== 'done' ? [goals[0].id] : [])
  )
  const shown = goals.filter((g) => g.status !== 'done' || open.has(g.id))
  return (
    <div className="goal-list">
      {shown.map((goal) => (
        <GoalItem
          key={goal.id}
          goal={goal}
          open={open.has(goal.id)}
          onToggle={() =>
            setOpen((current) => {
              const next = new Set(current)
              if (next.has(goal.id)) next.delete(goal.id)
              else next.add(goal.id)
              return next
            })
          }
        />
      ))}
    </div>
  )
}

/** The goals' title with how many there are and how many need the user. */
function GoalsTitle({ goals }: { goals: Goal[] }) {
  const { t } = useTranslation()
  const open = goals.filter((g) => g.status !== 'done')
  const needs = open.reduce((sum, g) => sum + goalNeedsUser(g), 0)
  return (
    <span className="goal-panel-title">
      <GoalIcon size={16} />
      <strong>{t('goals.title')}</strong>
      <span className="goal-panel-count">{open.length}</span>
      {needs ? (
        <span className="goal-needs" role="img" aria-label={t('goals.needsYou', { count: needs })}>
          {needs}
        </span>
      ) : null}
    </span>
  )
}

/** Goals beside the channel while the right sidebar is closed. */
export function GoalSplit({ goals }: { goals: Goal[] }) {
  const { t } = useTranslation()
  const { width, handle } = usePaneWidth('goals', 'left')
  return (
    <aside className="goal-split" style={{ flexBasis: width }} aria-label={t('goals.title')}>
      <ResizeHandle {...handle} />
      <header className="goal-split-head">
        <GoalsTitle goals={goals} />
      </header>
      <div className="goal-split-body">
        <GoalList key={goals[0]?.channelId} goals={goals} />
      </div>
    </aside>
  )
}

/**
 * Goals as a card over the channel's top right while the right sidebar is open: one row a
 * goal, the user's own tasks first. A row opens that goal in the card; the fold button moves
 * the card into the top bar.
 */
export function GoalFloat({ channelId, goals }: { channelId: string; goals: Goal[] }) {
  const { t } = useTranslation()
  const setFolded = useGoalsStore((s) => s.setFolded)
  const [expanded, setExpanded] = useState<string | null>(null)
  const open = goals.filter((g) => g.status !== 'done')
  const asks = open.flatMap((goal) =>
    goal.status === 'draft'
      ? []
      : goal.tasks
          .filter((t) => t.assignee === 'user' && t.state === 'todo' && !t.proposal)
          .map((task) => ({ goal, task }))
  )
  return (
    <div className="goal-float" role="dialog" aria-label={t('goals.title')}>
      <div className="goal-float-head">
        {expanded ? (
          <button
            type="button"
            className="goal-float-back"
            aria-label={t('goals.back')}
            onClick={() => setExpanded(null)}
          >
            <GoalsTitle goals={goals} />
          </button>
        ) : (
          <GoalsTitle goals={goals} />
        )}
        <IconButton
          size="sm"
          label={t('goals.fold')}
          tooltip={t('goals.fold')}
          icon={<CollapseIcon size={15} />}
          onClick={() => setFolded(channelId, true)}
        />
      </div>
      {expanded ? (
        <div className="goal-float-body">
          <GoalList key={expanded} goals={goals} initial={expanded} />
        </div>
      ) : (
        <div className="goal-float-rows">
          {asks.map(({ goal, task }) => (
            <div key={`${goal.id}:${task.id}`} className="goal-float-row is-ask">
              <HandIcon size={14} />
              <span className="goal-float-text">{task.title}</span>
              <ActionButton
                size="sm"
                onAction={() => goalAction({ kind: 'task-done', goalId: goal.id, taskId: task.id })}
              >
                {t('goals.finishedTask')}
              </ActionButton>
            </div>
          ))}
          {open.map((goal) => (
            <button
              key={goal.id}
              type="button"
              className="goal-float-row"
              aria-label={t('goals.expand', { title: goal.title })}
              onClick={() => setExpanded(goal.id)}
            >
              {goal.status === 'paused' ? <MoonZIcon size={14} /> : <GoalIcon size={14} />}
              <span className="goal-float-text">{goal.title}</span>
              {goal.status === 'draft' ? (
                <span className="goal-tag">{t('goals.draft')}</span>
              ) : (
                <Progress goal={goal} />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** The folded card in the channel's top bar; a click brings the card back. */
export function GoalTopButton({ channelId, goals }: { channelId: string; goals: Goal[] }) {
  const { t } = useTranslation()
  const setFolded = useGoalsStore((s) => s.setFolded)
  return (
    <button
      type="button"
      className="goal-top-button"
      aria-label={t('goals.unfold')}
      onClick={() => setFolded(channelId, false)}
    >
      <GoalsTitle goals={goals} />
    </button>
  )
}
