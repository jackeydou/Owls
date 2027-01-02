import { z } from 'zod'

/** Most goals one channel may hold, so a looping agent stays contained. */
export const CHANNEL_GOAL_LIMIT = 20
/** Most tasks one goal may hold. */
export const GOAL_TASK_LIMIT = 40
export const GOAL_TITLE_LIMIT = 200
export const GOAL_CRITERIA_LIMIT = 10
export const GOAL_QUESTION_LIMIT = 1000

export const goalIdSchema = z.string().min(1).max(64)
export const goalTaskIdSchema = z.string().min(1).max(64)

/** How often, in minutes, Owlto looks at active goals; the user picks one in Settings. */
export const GOAL_CHECK_MINUTES = [15, 30, 60, 120, 240, 1440] as const
export type GoalCheckMinutes = (typeof GOAL_CHECK_MINUTES)[number]
export const DEFAULT_GOAL_CHECK_MINUTES: GoalCheckMinutes = 60
export const goalCheckMinutesSchema = z
  .number()
  .refine((value): value is GoalCheckMinutes =>
    (GOAL_CHECK_MINUTES as readonly number[]).includes(value)
  )

/**
 * A step of a goal. `proposal` marks a change the agent asked for after the goal started:
 * `add` is a task waiting for the user's OK, `delete` a task the agent wants dropped.
 */
export const goalTaskSchema = z.object({
  id: goalTaskIdSchema,
  title: z.string().min(1).max(GOAL_TITLE_LIMIT),
  assignee: z.enum(['agent', 'user']),
  state: z.enum(['todo', 'running', 'done', 'skipped']),
  dependsOn: z.array(goalTaskIdSchema).max(GOAL_TASK_LIMIT),
  workerId: z.string().min(1).max(64).nullable(),
  proposal: z.enum(['add', 'delete']).nullable()
})
export type GoalTask = z.infer<typeof goalTaskSchema>

export const goalCriterionSchema = z.object({
  text: z.string().min(1).max(GOAL_TITLE_LIMIT),
  met: z.boolean()
})
export type GoalCriterion = z.infer<typeof goalCriterionSchema>

/**
 * `draft` until the user starts it; `active` while the agent follows it up; `paused` when
 * the user stops it; `done` once the user closes it.
 */
export const goalStatusSchema = z.enum(['draft', 'active', 'paused', 'done'])
export type GoalStatus = z.infer<typeof goalStatusSchema>

export const goalSchema = z.object({
  id: goalIdSchema,
  /** The channel's inbox thread id. */
  channelId: z.string().min(1).max(200),
  /** The channel thread whose Router follows the goal up. */
  threadId: z.string().min(1).max(200),
  title: z.string().min(1).max(GOAL_TITLE_LIMIT),
  criteria: z.array(goalCriterionSchema).max(GOAL_CRITERIA_LIMIT),
  status: goalStatusSchema,
  /** What the agent needs the user to answer, or null. */
  question: z.string().min(1).max(GOAL_QUESTION_LIMIT).nullable(),
  /** The agent wants the whole goal dropped and waits for the user's OK. */
  deleteProposed: z.boolean(),
  /** When Owlto next looks at an active goal; null while it is not active. */
  nextCheckAt: z.string().nullable(),
  tasks: z.array(goalTaskSchema).max(GOAL_TASK_LIMIT),
  createdAt: z.string(),
  updatedAt: z.string(),
  doneAt: z.string().nullable()
})
export type Goal = z.infer<typeof goalSchema>

/** What the user does from the goal panel. */
export const goalActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('start'), goalId: goalIdSchema }).strict(),
  z.object({ kind: z.literal('pause'), goalId: goalIdSchema }).strict(),
  z.object({ kind: z.literal('resume'), goalId: goalIdSchema }).strict(),
  z.object({ kind: z.literal('complete'), goalId: goalIdSchema }).strict(),
  z.object({ kind: z.literal('reopen'), goalId: goalIdSchema }).strict(),
  z.object({ kind: z.literal('remove'), goalId: goalIdSchema }).strict(),
  z
    .object({ kind: z.literal('task-done'), goalId: goalIdSchema, taskId: goalTaskIdSchema })
    .strict(),
  z
    .object({
      kind: z.literal('proposal'),
      goalId: goalIdSchema,
      /** The task the proposal is about, or null for the goal's own delete proposal. */
      taskId: goalTaskIdSchema.nullable(),
      accept: z.boolean()
    })
    .strict()
])
export type GoalAction = z.infer<typeof goalActionSchema>

export const goalListSchema = z.object({ channelId: z.string().min(1).max(200) }).strict()

/** A task the agent may start now: its own, still to do, nothing it waits on unfinished. */
export function readyTask(goal: Goal, task: GoalTask): boolean {
  if (task.assignee !== 'agent' || task.state !== 'todo' || task.proposal === 'add') return false
  return task.dependsOn.every((id) => {
    const dep = goal.tasks.find((t) => t.id === id)
    return !dep || dep.state === 'done' || dep.state === 'skipped'
  })
}

/** Tasks that count toward progress: everything but proposals still waiting. */
export function countedTasks(goal: Goal): GoalTask[] {
  return goal.tasks.filter((t) => t.proposal !== 'add' && t.state !== 'skipped')
}

/** Open asks for the user: their own tasks to do, the agent's proposals, and its question. */
export function goalNeedsUser(goal: Goal): number {
  if (goal.status === 'done') return 0
  const tasks = goal.tasks.filter(
    (t) => t.proposal !== null || (t.assignee === 'user' && t.state === 'todo')
  ).length
  return tasks + (goal.deleteProposed ? 1 : 0) + (goal.question ? 1 : 0)
}

/** Goals in the order the panel shows them: needs-you first, then active, drafts, paused, done. */
export function sortGoals(goals: Goal[]): Goal[] {
  const rank = (g: Goal) =>
    g.status === 'done'
      ? 4
      : goalNeedsUser(g) > 0
        ? 0
        : g.status === 'active'
          ? 1
          : g.status === 'draft'
            ? 2
            : 3
  return [...goals].sort(
    (a, b) =>
      rank(a) - rank(b) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
  )
}

/** The check `minutes` after `after`. */
export function nextGoalCheck(minutes: number, after: Date): Date {
  return new Date(after.getTime() + minutes * 60_000)
}
