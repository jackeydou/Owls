import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { GoalError, GoalService, goalNeedsUser, nextGoalCheck, renderBatch, renderGoals } =
  require('../../out/main/app/runtime.js')

const local = (...parts) => new Date(...parts)
const caller = { channelId: 'ch_1', threadId: 'th_1' }

function service(now = local(2026, 11, 30, 8, 0)) {
  let minutes = 60
  const rows = new Map()
  const wakes = []
  const changed = []
  const goals = new GoalService({
    records: {
      list: () => [...rows.values()],
      put: (goal) => {
        rows.set(goal.id, goal)
        return goal
      },
      remove: (id) => rows.delete(id)
    },
    wake: (goal, reason, text) =>
      wakes.push({ goalId: goal.id, threadId: goal.threadId, reason, text }),
    changed: (channelId) => changed.push(channelId),
    checkMinutes: () => minutes,
    now: () => now
  })
  return {
    goals,
    rows,
    wakes,
    changed,
    setNow: (value) => {
      now = value
    },
    setMinutes: (value) => {
      minutes = value
    }
  }
}

function draft(goals) {
  const goal = goals.upsertGoal(caller, {
    title: 'Move checkout to the new SDK',
    criteria: [{ text: 'e2e green' }]
  })
  goals.upsertTask(caller, { goalId: goal.id, title: 'Read the payment code' })
  goals.upsertTask(caller, { goalId: goal.id, title: 'Add the test key', assignee: 'user' })
  goals.upsertTask(caller, { goalId: goal.id, title: 'Switch the SDK', dependsOn: ['t1', 't2'] })
  return goals.get(goal.id)
}

test('an agent drafts a goal and edits it freely until the user starts it', (t) => {
  const { goals, rows, wakes, changed } = service()
  t.after(() => goals.close())
  const goal = draft(goals)
  assert.equal(goal.status, 'draft')
  assert.deepEqual(
    goal.tasks.map((task) => [task.id, task.assignee, task.proposal]),
    [
      ['t1', 'agent', null],
      ['t2', 'user', null],
      ['t3', 'agent', null]
    ]
  )
  assert.equal(rows.size, 1, 'the goal is saved')
  assert.ok(changed.every((id) => id === 'ch_1'))
  assert.equal(goals.deleteTask(caller, goal.id, 't2'), 'deleted', 'a draft task goes at once')
  assert.deepEqual(goals.get(goal.id).tasks[1].dependsOn, ['t1'], 'its dependents forget it')
  assert.equal(wakes.length, 0, 'drafting wakes nobody')
  assert.throws(
    () => goals.upsertTask({ channelId: 'ch_2', threadId: 'x' }, { goalId: goal.id, title: 'x' }),
    GoalError,
    'another channel cannot touch it'
  )
  assert.throws(
    () => goals.upsertTask(caller, { goalId: goal.id, title: 'x', dependsOn: ['t9'] }),
    GoalError
  )
})

test('starting a goal wakes its thread; later changes wait for the user', (t) => {
  const { goals, wakes } = service()
  t.after(() => goals.close())
  const goal = draft(goals)
  const started = goals.act({ kind: 'start', goalId: goal.id })
  assert.equal(started.status, 'active')
  assert.equal(started.nextCheckAt, local(2026, 11, 30, 9, 0).toISOString())
  assert.deepEqual(
    wakes.map((w) => [w.threadId, w.reason]),
    [['th_1', 'user']]
  )
  const { task } = goals.upsertTask(caller, { goalId: goal.id, title: 'Idempotency keys' })
  assert.equal(task.proposal, 'add', 'a new task on a started goal is a proposal')
  assert.throws(
    () => goals.upsertTask(caller, { goalId: goal.id, taskId: task.id, state: 'running' }),
    GoalError,
    'a proposal cannot start'
  )
  assert.equal(goals.deleteTask(caller, goal.id, 't1'), 'proposed')
  assert.equal(goalNeedsUser(goals.get(goal.id)), 3, 'user task + two proposals')
  goals.act({ kind: 'proposal', goalId: goal.id, taskId: task.id, accept: true })
  assert.equal(goals.get(goal.id).tasks.find((x) => x.id === task.id).proposal, null)
  assert.equal(wakes.length, 2, 'an approved task wakes the agent')
  goals.act({ kind: 'proposal', goalId: goal.id, taskId: 't1', accept: false })
  assert.equal(goals.get(goal.id).tasks[0].proposal, null, 'a refused delete keeps the task')
  assert.equal(goals.deleteGoal(caller, goal.id), 'proposed')
  assert.equal(goals.act({ kind: 'proposal', goalId: goal.id, taskId: null, accept: true }), null)
  assert.equal(goals.get(goal.id), undefined)
})

test('the regular check wakes only a goal with ready work and nothing running', () => {
  const s = service()
  const goal = draft(s.goals)
  s.goals.act({ kind: 'start', goalId: goal.id })
  s.wakes.length = 0
  s.goals.upsertTask(caller, { goalId: goal.id, taskId: 't1', state: 'running', workerId: 'w1' })
  s.setNow(local(2026, 11, 30, 9, 1))
  s.goals.tick()
  assert.equal(s.wakes.length, 0, 'a running task means a worker will report')
  assert.equal(s.goals.get(goal.id).nextCheckAt, local(2026, 11, 30, 10, 1).toISOString())
  s.goals.upsertTask(caller, { goalId: goal.id, taskId: 't1', state: 'done' })
  s.setNow(local(2026, 11, 30, 10, 2))
  s.goals.tick()
  assert.equal(s.wakes.length, 0, 't3 still waits on the user task')
  s.goals.act({ kind: 'task-done', goalId: goal.id, taskId: 't2' })
  s.wakes.length = 0
  s.setNow(local(2026, 11, 30, 11, 3))
  s.goals.tick()
  assert.equal(s.wakes.length, 1)
  assert.equal(s.wakes[0].reason, 'check')
  assert.match(s.wakes[0].text, /t3/)
  s.goals.act({ kind: 'pause', goalId: goal.id })
  assert.equal(s.goals.get(goal.id).nextCheckAt, null, 'a paused goal is not checked')
  s.goals.close()
})

test('checks follow the interval the user picks', (t) => {
  assert.deepEqual(nextGoalCheck(60, local(2026, 11, 30, 10, 0)), local(2026, 11, 30, 11, 0))
  const s = service()
  t.after(() => s.goals.close())
  const goal = draft(s.goals)
  s.goals.act({ kind: 'start', goalId: goal.id })
  s.setMinutes(15)
  s.setNow(local(2026, 11, 30, 8, 30))
  s.goals.intervalChanged()
  assert.equal(s.goals.get(goal.id).nextCheckAt, local(2026, 11, 30, 8, 45).toISOString())
})

test('the goals block lists goals and tasks for the Router', (t) => {
  const { goals } = service()
  t.after(() => goals.close())
  assert.match(renderGoals([]), /No goals yet\./)
  const goal = draft(goals)
  const text = renderGoals(goals.list('ch_1'))
  assert.match(text, /^<goals>/)
  assert.match(text, new RegExp(`- ${goal.id} · draft · "Move checkout to the new SDK"`))
  assert.match(text, /\[ \] e2e green/)
  assert.match(text, /t3 · todo · agent · after t1, t2 · "Switch the SDK"/)
  const batch = renderBatch(
    'b_1',
    [
      {
        seq: 4,
        kind: 'goal',
        at: '2026-12-30T09:00:00.000Z',
        goalId: goal.id,
        title: goal.title,
        reason: 'check',
        text: 'Regular check: t1 is ready.'
      }
    ],
    null
  )
  assert.match(batch, /\[4\] goal · goal_\w+ · 09:00:00 · regular check · Move checkout/)
})
