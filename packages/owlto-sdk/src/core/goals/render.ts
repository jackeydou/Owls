import { type Goal, sortGoals } from '../../shared/goals.js'

const clean = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, ' ').replaceAll('"', "'").replaceAll('<', '‹').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

const RULES = [
  'Goals turn ongoing work in this channel into an outcome you follow up on your own. Manage them with upsert_goal, upsert_task, delete_goal, and delete_task; the user sees them in a goal panel beside the channel.',
  "- When the user describes work here that has a clear outcome and takes several steps, draft a goal from the channel's instructions and what the user said: a title, checkable criteria, and the tasks in order with what each waits on. Mark steps only the user can do with assignee user. Put anything you must know first in question. Then tell the user in one line that the draft is in the goal panel; do not repeat it in the conversation.",
  '- While a goal is a draft, change it freely as the user adds information. Only the user starts it, from the panel.',
  '- Once a goal is active: dispatch its ready tasks (yours, still todo, everything they wait on done) with dispatch_task, then mark each running with its workerId. When a worker reports, mark its task done, or keep it todo to retry it at most twice, and dispatch what became ready. Mark a criterion met once you have the evidence. Never call a goal finished yourself: the user closes it from the panel.',
  "- On a started goal, new tasks and deletions wait for the user's OK in the panel; say so in a few words.",
  '- A goal event means the user acted in the goal panel, or the daily check found ready tasks that nothing is working on.'
].join('\n')

function goalLines(goal: Goal): string[] {
  const check = goal.status === 'active' && goal.checkTime ? ` · daily check ${goal.checkTime}` : ''
  const head = `- ${goal.id} · ${goal.status}${check} · "${clean(goal.title, 160)}"`
  if (goal.status === 'done') return [head]
  const lines = [head]
  if (goal.deleteProposed) lines.push('  You asked to delete this goal; waiting for the user.')
  for (const c of goal.criteria) lines.push(`  [${c.met ? 'x' : ' '}] ${clean(c.text, 160)}`)
  if (goal.question) lines.push(`  Your open question: ${clean(goal.question, 300)}`)
  for (const t of goal.tasks) {
    const parts = [
      t.id,
      t.proposal === 'add' ? 'proposed, waiting for the user' : t.state,
      t.assignee
    ]
    if (t.proposal === 'delete') parts.push('you asked to delete it, waiting for the user')
    if (t.dependsOn.length) parts.push(`after ${t.dependsOn.join(', ')}`)
    if (t.workerId) parts.push(`worker ${t.workerId}`)
    lines.push(`  ${parts.join(' · ')} · "${clean(t.title, 160)}"`)
  }
  return lines
}

/**
 * The channel's goals as its threads' Routers read them, with the rules for the goal tools.
 * The text changes only when a goal does, so the batch sends it again only then.
 */
export function renderGoals(goals: Goal[]): string {
  const list = sortGoals(goals).flatMap(goalLines)
  const body = list.length ? `Goals now:\n${list.join('\n')}` : 'No goals yet.'
  return `<goals>\n${RULES}\n${body}\n</goals>`
}
