import {
  CHANNEL_GOAL_LIMIT,
  GOAL_TASK_LIMIT,
  type Goal,
  type GoalAction,
  type GoalCriterion,
  type GoalTask,
  nextGoalCheck,
  readyTask,
  sortGoals
} from '../../shared/goals.js'

/** The default daily check, in the user's local time. */
export const DEFAULT_GOAL_CHECK = '09:00'
/** The longest the check timer sleeps, so a clock change or sleep/wake is noticed within a minute. */
const MAX_SLEEP_MS = 60_000

export type GoalRecords = {
  list(): Goal[]
  put(goal: Goal): Goal
  remove(id: string): void
}

/** Why the goal's agent is woken: the user acted in the goal panel, or the daily check came due. */
export type GoalWakeReason = 'user' | 'check'

export type GoalDeps = {
  records: GoalRecords
  /** Wakes the Router that follows the goal up with one event. */
  wake(goal: Goal, reason: GoalWakeReason, text: string): void
  /** A channel's goals changed; the renderer reads them again. */
  changed(channelId: string): void
  now?: () => Date
}

/** A refusal the goal tools pass to the agent as is. */
export class GoalError extends Error {}

/** Where an agent's goal tool call comes from. */
export type GoalCaller = { channelId: string; threadId: string }

export type UpsertGoal = {
  goalId?: string
  title?: string
  criteria?: { text: string; met?: boolean }[]
  question?: string | null
  checkTime?: string | null
}

export type UpsertTask = {
  goalId: string
  taskId?: string
  title?: string
  assignee?: 'agent' | 'user'
  state?: GoalTask['state']
  dependsOn?: string[]
  workerId?: string | null
}

/**
 * Channel goals on this device: their records, the agent's edits through its tools, the
 * user's actions from the goal panel, and the daily check that wakes an active goal's
 * agent when one of its tasks is ready and nothing else woke it.
 */
export class GoalService {
  private readonly goals = new Map<string, Goal>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private closed = false

  constructor(private readonly deps: GoalDeps) {
    for (const goal of deps.records.list()) this.goals.set(goal.id, goal)
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  start(): void {
    if (this.closed) return
    this.arm()
  }

  close(): void {
    this.closed = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  /** One channel's goals in panel order. */
  list(channelId: string): Goal[] {
    return sortGoals([...this.goals.values()].filter((g) => g.channelId === channelId))
  }

  get(id: string): Goal | undefined {
    return this.goals.get(id)
  }

  /** The goal an agent names, which must belong to its channel. */
  private own(caller: GoalCaller, goalId: string): Goal {
    const goal = this.goals.get(goalId)
    if (!goal || goal.channelId !== caller.channelId)
      throw new GoalError(`No goal ${goalId} in this channel.`)
    return goal
  }

  private save(goal: Goal, previous?: Goal): Goal {
    const next = { ...goal, updatedAt: this.now().toISOString() }
    this.deps.records.put(next)
    this.goals.set(next.id, next)
    this.deps.changed(next.channelId)
    if (previous?.nextCheckAt !== next.nextCheckAt) this.arm()
    return next
  }

  private drop(goal: Goal): void {
    this.deps.records.remove(goal.id)
    this.goals.delete(goal.id)
    this.deps.changed(goal.channelId)
  }

  /** upsert_goal: creates a draft without `goalId`, or edits the named goal. */
  upsertGoal(caller: GoalCaller, input: UpsertGoal): Goal {
    const criteria = input.criteria?.map(
      (c): GoalCriterion => ({ text: c.text, met: c.met ?? false })
    )
    if (input.goalId) {
      const goal = this.own(caller, input.goalId)
      const checkTime = input.checkTime === undefined ? goal.checkTime : input.checkTime
      return this.save(
        {
          ...goal,
          title: input.title ?? goal.title,
          criteria: criteria ?? goal.criteria,
          question: input.question === undefined ? goal.question : input.question,
          checkTime,
          nextCheckAt:
            goal.status === 'active' && checkTime !== goal.checkTime
              ? this.nextCheck(checkTime)
              : goal.nextCheckAt,
          // The thread that edits a goal follows it up from then on.
          threadId: caller.threadId
        },
        goal
      )
    }
    if (!input.title) throw new GoalError('A new goal needs a title.')
    if (this.list(caller.channelId).filter((g) => g.status !== 'done').length >= CHANNEL_GOAL_LIMIT)
      throw new GoalError(
        `This channel already has ${CHANNEL_GOAL_LIMIT} open goals. Finish or delete one first.`
      )
    const at = this.now().toISOString()
    return this.save({
      id: `goal_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`,
      channelId: caller.channelId,
      threadId: caller.threadId,
      title: input.title,
      criteria: criteria ?? [],
      status: 'draft',
      question: input.question ?? null,
      deleteProposed: false,
      checkTime: input.checkTime === undefined ? DEFAULT_GOAL_CHECK : input.checkTime,
      nextCheckAt: null,
      tasks: [],
      createdAt: at,
      updatedAt: at,
      doneAt: null
    })
  }

  /** upsert_task: adds a task without `taskId` (a proposal once the goal started), or edits one. */
  upsertTask(caller: GoalCaller, input: UpsertTask): { goal: Goal; task: GoalTask } {
    const goal = this.own(caller, input.goalId)
    const ids = new Set(goal.tasks.map((t) => t.id))
    for (const dep of input.dependsOn ?? [])
      if (!ids.has(dep) || dep === input.taskId)
        throw new GoalError(`dependsOn names ${dep}, which is not another task of this goal.`)
    if (input.taskId) {
      const task = goal.tasks.find((t) => t.id === input.taskId)
      if (!task) throw new GoalError(`No task ${input.taskId} in goal ${goal.id}.`)
      if (task.proposal === 'add' && input.state && input.state !== 'todo')
        throw new GoalError(
          'This task waits for the user to approve it; it cannot start before that.'
        )
      const next: GoalTask = {
        ...task,
        title: input.title ?? task.title,
        assignee: input.assignee ?? task.assignee,
        state: input.state ?? task.state,
        dependsOn: input.dependsOn ?? task.dependsOn,
        workerId: input.workerId === undefined ? task.workerId : input.workerId
      }
      const saved = this.save(
        {
          ...goal,
          threadId: caller.threadId,
          tasks: goal.tasks.map((t) => (t.id === task.id ? next : t))
        },
        goal
      )
      return { goal: saved, task: next }
    }
    if (!input.title) throw new GoalError('A new task needs a title.')
    if (goal.tasks.length >= GOAL_TASK_LIMIT)
      throw new GoalError(`Goal ${goal.id} already has ${GOAL_TASK_LIMIT} tasks.`)
    if (goal.status === 'done') throw new GoalError(`Goal ${goal.id} is done.`)
    const proposed = goal.status !== 'draft'
    const number = Math.max(0, ...goal.tasks.map((t) => Number(t.id.slice(1)) || 0)) + 1
    const task: GoalTask = {
      id: `t${number}`,
      title: input.title,
      assignee: input.assignee ?? 'agent',
      state: proposed ? 'todo' : (input.state ?? 'todo'),
      dependsOn: input.dependsOn ?? [],
      workerId: proposed ? null : (input.workerId ?? null),
      proposal: proposed ? 'add' : null
    }
    const saved = this.save(
      { ...goal, threadId: caller.threadId, tasks: [...goal.tasks, task] },
      goal
    )
    return { goal: saved, task }
  }

  /** delete_goal: a draft goes at once; a started goal waits for the user's OK. */
  deleteGoal(caller: GoalCaller, goalId: string): 'deleted' | 'proposed' {
    const goal = this.own(caller, goalId)
    if (goal.status === 'draft') {
      this.drop(goal)
      return 'deleted'
    }
    this.save({ ...goal, deleteProposed: true }, goal)
    return 'proposed'
  }

  /** delete_task: in a draft, or a task the user has not approved yet, it goes at once. */
  deleteTask(caller: GoalCaller, goalId: string, taskId: string): 'deleted' | 'proposed' {
    const goal = this.own(caller, goalId)
    const task = goal.tasks.find((t) => t.id === taskId)
    if (!task) throw new GoalError(`No task ${taskId} in goal ${goal.id}.`)
    if (goal.status === 'draft' || task.proposal === 'add') {
      this.save(withoutTask(goal, taskId), goal)
      return 'deleted'
    }
    this.save(
      {
        ...goal,
        tasks: goal.tasks.map((t) => (t.id === taskId ? { ...t, proposal: 'delete' } : t))
      },
      goal
    )
    return 'proposed'
  }

  /** What the user did in the goal panel. Wakes the agent only when it has something to do. */
  act(action: GoalAction): Goal | null {
    const goal = this.goals.get(action.goalId)
    if (!goal) throw new GoalError('This goal no longer exists.')
    const wake = (saved: Goal, text: string) => {
      this.deps.wake(saved, 'user', text)
      return saved
    }
    switch (action.kind) {
      case 'start':
        if (goal.status !== 'draft') return goal
        return wake(
          this.save(
            { ...goal, status: 'active', nextCheckAt: this.nextCheck(goal.checkTime) },
            goal
          ),
          'The user started this goal: its tasks as listed are approved. Dispatch the ones that are ready now.'
        )
      case 'pause':
        if (goal.status !== 'active') return goal
        return this.save({ ...goal, status: 'paused', nextCheckAt: null }, goal)
      case 'resume':
        if (goal.status !== 'paused') return goal
        return wake(
          this.save(
            { ...goal, status: 'active', nextCheckAt: this.nextCheck(goal.checkTime) },
            goal
          ),
          'The user resumed this goal. Pick up where it stopped.'
        )
      case 'complete':
        return this.save(
          { ...goal, status: 'done', nextCheckAt: null, doneAt: this.now().toISOString() },
          goal
        )
      case 'reopen':
        if (goal.status !== 'done') return goal
        return wake(
          this.save(
            {
              ...goal,
              status: 'active',
              doneAt: null,
              nextCheckAt: this.nextCheck(goal.checkTime)
            },
            goal
          ),
          'The user reopened this goal: it is not finished yet. Ask what is missing if it is unclear.'
        )
      case 'remove':
        this.drop(goal)
        return null
      case 'task-done': {
        const task = goal.tasks.find((t) => t.id === action.taskId)
        if (!task) throw new GoalError('This task no longer exists.')
        const saved = this.save(
          {
            ...goal,
            tasks: goal.tasks.map((t) => (t.id === task.id ? { ...t, state: 'done' } : t))
          },
          goal
        )
        return saved.status === 'active'
          ? wake(saved, `The user finished task ${task.id} "${task.title}".`)
          : saved
      }
      case 'proposal': {
        if (action.taskId === null) {
          if (!goal.deleteProposed) return goal
          if (action.accept) {
            this.drop(goal)
            return null
          }
          return this.save({ ...goal, deleteProposed: false }, goal)
        }
        const task = goal.tasks.find((t) => t.id === action.taskId)
        if (!task?.proposal) return goal
        if (task.proposal === 'add') {
          if (!action.accept) return this.save(withoutTask(goal, task.id), goal)
          const saved = this.save(
            {
              ...goal,
              tasks: goal.tasks.map((t) => (t.id === task.id ? { ...t, proposal: null } : t))
            },
            goal
          )
          return saved.status === 'active'
            ? wake(saved, `The user approved the new task ${task.id} "${task.title}".`)
            : saved
        }
        if (action.accept) return this.save(withoutTask(goal, task.id), goal)
        return this.save(
          {
            ...goal,
            tasks: goal.tasks.map((t) => (t.id === task.id ? { ...t, proposal: null } : t))
          },
          goal
        )
      }
    }
  }

  /** The thread that follows a goal up moved, because the old one is gone. */
  reassign(goalId: string, threadId: string): void {
    const goal = this.goals.get(goalId)
    if (goal && goal.threadId !== threadId) this.save({ ...goal, threadId }, goal)
  }

  /** A deleted channel takes its goals with it. */
  channelRemoved(channelId: string): void {
    for (const goal of [...this.goals.values()])
      if (goal.channelId === channelId) {
        this.deps.records.remove(goal.id)
        this.goals.delete(goal.id)
      }
  }

  private nextCheck(checkTime: string | null): string | null {
    return nextGoalCheck(checkTime, this.now())?.toISOString() ?? null
  }

  private arm(): void {
    if (this.closed) return
    if (this.timer) clearTimeout(this.timer)
    const due = [...this.goals.values()]
      .filter((g) => g.status === 'active' && g.nextCheckAt)
      .map((g) => Date.parse(g.nextCheckAt as string))
    if (!due.length) {
      this.timer = null
      return
    }
    const wait = Math.max(0, Math.min(...due) - this.now().getTime())
    this.timer = setTimeout(() => this.tick(), Math.min(wait, MAX_SLEEP_MS))
  }

  /**
   * Runs the checks that came due. A check wakes the agent only when one of the goal's own
   * tasks is ready and none is running, so a goal waiting on workers or on the user spends
   * nothing.
   */
  tick(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    const now = this.now()
    for (const goal of [...this.goals.values()]) {
      if (goal.status !== 'active' || !goal.nextCheckAt) continue
      if (Date.parse(goal.nextCheckAt) > now.getTime()) continue
      const saved = this.save({ ...goal, nextCheckAt: this.nextCheck(goal.checkTime) }, goal)
      const ready = saved.tasks.filter((t) => readyTask(saved, t))
      const running = saved.tasks.some((t) => t.state === 'running')
      if (!ready.length || running) continue
      this.deps.wake(
        saved,
        'check',
        `Daily check: ${ready.map((t) => `${t.id} "${t.title}"`).join(', ')} ${ready.length === 1 ? 'is' : 'are'} ready and nothing is running. Dispatch them, or tell the user what blocks them.`
      )
    }
    this.arm()
  }
}

function withoutTask(goal: Goal, taskId: string): Goal {
  return {
    ...goal,
    tasks: goal.tasks
      .filter((t) => t.id !== taskId)
      .map((t) => ({ ...t, dependsOn: t.dependsOn.filter((id) => id !== taskId) }))
  }
}
