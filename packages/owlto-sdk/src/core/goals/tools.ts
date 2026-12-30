import { z } from 'zod'
import {
  GOAL_CRITERIA_LIMIT,
  GOAL_QUESTION_LIMIT,
  GOAL_TITLE_LIMIT,
  type Goal,
  goalCheckTimeSchema
} from '../../shared/goals.js'
import { defineTool, type RouterTool } from '../router/tools.js'
import type { UpsertGoal, UpsertTask } from './service.js'

const goalId = z.string().trim().min(1).max(64).describe('The goal id (goal_…).')
const taskId = z.string().trim().min(1).max(64).describe('The task id within the goal (t1, t2, …).')
const title = z.string().trim().min(1).max(GOAL_TITLE_LIMIT)

export const upsertGoalInput = z
  .object({
    goalId: goalId.optional().describe('The goal to change. Leave out to draft a new goal.'),
    title: title
      .optional()
      .describe(
        "The outcome, with its deadline if there is one, in the user's language. Required for a new goal."
      ),
    criteria: z
      .array(
        z
          .object({
            text: title.describe('One checkable condition for the goal to be finished.'),
            met: z
              .boolean()
              .optional()
              .describe('true once it holds and you have the evidence. Defaults to false.')
          })
          .strict()
      )
      .max(GOAL_CRITERIA_LIMIT)
      .optional()
      .describe('The full list of completion criteria, replacing the old one.'),
    question: z
      .string()
      .trim()
      .min(1)
      .max(GOAL_QUESTION_LIMIT)
      .nullable()
      .optional()
      .describe('What you need the user to answer for this goal; null once they answered.'),
    checkTime: goalCheckTimeSchema
      .nullable()
      .optional()
      .describe(
        "Daily check time HH:MM in the user's local time (default 09:00), or null for none."
      )
  })
  .strict()

export const upsertTaskInput = z
  .object({
    goalId,
    taskId: taskId.optional().describe('The task to change. Leave out to add a task.'),
    title: title
      .optional()
      .describe("One concrete step, in the user's language. Required for a new task."),
    assignee: z
      .enum(['agent', 'user'])
      .optional()
      .describe('agent (you, through workers; the default) or user (only the user can do it).'),
    state: z
      .enum(['todo', 'running', 'done', 'skipped'])
      .optional()
      .describe('Set running with workerId when you dispatch it, done when it is finished.'),
    dependsOn: z
      .array(taskId)
      .max(40)
      .optional()
      .describe('Tasks of this goal that must be done before this one can start.'),
    workerId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .nullable()
      .optional()
      .describe('The worker doing this task.')
  })
  .strict()

const deleteGoalInput = z.object({ goalId }).strict()
const deleteTaskInput = z.object({ goalId, taskId }).strict()

export type GoalToolHandlers = {
  upsertGoal(input: UpsertGoal): unknown
  upsertTask(input: UpsertTask): unknown
  deleteGoal(goalId: string): unknown
  deleteTask(goalId: string, taskId: string): unknown
}

/** A goal as a tool result reads it: the ids the agent needs next, nothing else. */
export function describeGoal(goal: Goal) {
  return {
    goalId: goal.id,
    status: goal.status,
    tasks: goal.tasks.map((t) => ({
      taskId: t.id,
      state: t.state,
      ...(t.proposal ? { waitingForUser: t.proposal } : {})
    }))
  }
}

/** The goal tools of a channel thread's Router, sorted by name like the other Router tools. */
export function goalTools(handlers: GoalToolHandlers): RouterTool[] {
  return [
    defineTool(
      'delete_goal',
      'Delete goal',
      "Delete one of this channel's goals. A draft goes at once; for a goal the user started, this asks the user, who confirms it in the goal panel.",
      deleteGoalInput,
      (input) => handlers.deleteGoal(input.goalId)
    ),
    defineTool(
      'delete_task',
      'Delete task',
      'Delete a task from a goal. In a draft, or a task the user has not approved yet, it goes at once; otherwise this asks the user, who confirms it in the goal panel.',
      deleteTaskInput,
      (input) => handlers.deleteTask(input.goalId, input.taskId)
    ),
    defineTool(
      'upsert_goal',
      'Save goal',
      'Draft a new goal in this channel (leave out goalId) or change one. Fields you leave out stay as they are. A new goal starts as a draft the user reviews in the goal panel beside the channel; add its steps with upsert_task. Change the title or criteria of a started goal only after the user agreed to it in the conversation.',
      upsertGoalInput,
      (input) => handlers.upsertGoal(input)
    ),
    defineTool(
      'upsert_task',
      'Save task',
      "Add a task to a goal (leave out taskId) or change one: its title, who does it, what it waits on, its state, and its worker. On a goal the user already started, a new task waits for the user's OK in the goal panel before you may work on it.",
      upsertTaskInput,
      (input) => handlers.upsertTask(input)
    )
  ]
}
