import type { AgentRequest, Project, Router } from '@owlto/sdk/shared/app'
import type { RouterWorker } from '@owlto/sdk/shared/router'
import { isInPlay, isResolvable, workerState } from '@owlto/sdk/shared/worker-state'
import { WORKSPACE_ID } from '@owlto/sdk/shared/workspace'

/**
 * What the Overview shows, worked out from every shown device's threads and workers. Pure, so
 * tests can run it without a window.
 */

/** One device's threads, workers, and projects, as the window's stores or the fleet hold them. */
export type DeviceSource = {
  /** Null is this Mac, else the paired device's id. */
  owner: string | null
  online: boolean
  projects: Project[]
  routers: Router[]
  workers: RouterWorker[]
  /** Where each worker counts: a project id or the Workspace's (`workerHome`). */
  homes: ReadonlyMap<string, string>
}
export type OverviewProject = {
  /** The same for projects of one name on several devices, so they share a color and a filter. */
  key: string
  name: string
  /** The project that gives the color; the first device that has it decides. Null: Workspace. */
  hueOf: { id: string; color: number | null } | null
}
export type OverviewTask = {
  worker: RouterWorker
  owner: string | null
  online: boolean
  project: OverviewProject
  home: string
}
export const canResolve = ({ worker, online }: OverviewTask) =>
  online && isResolvable(worker) && !worker.resolved

/** The history filter can group projects by name. A bulk action must stay in one project on one device. */
export function unresolvedAt(tasks: readonly OverviewTask[], target: OverviewTask): OverviewTask[] {
  if (!target.online) return []
  return tasks.filter(
    (item) => item.owner === target.owner && item.home === target.home && canResolve(item)
  )
}

/** A thread whose Router is at work while none of its workers is. */
export type BusyThread = { router: Router; owner: string | null; online: boolean }

export type Collected = {
  tasks: OverviewTask[]
  busy: BusyThread[]
  /** Removed workers whose worktrees still hold uncommitted changes. */
  kept: OverviewTask[]
}

/** Workspace first, then a device's projects; a name two of them share falls back to the id. */
function projectsOf(
  source: DeviceSource,
  workspaceName: string,
  known: Map<string, OverviewProject>
): ReadonlyMap<string, OverviewProject> {
  const names = new Map<string, number>()
  for (const p of source.projects) names.set(p.name, (names.get(p.name) ?? 0) + 1)
  const share = (project: OverviewProject) => {
    const first = known.get(project.key)
    if (first) return first
    known.set(project.key, project)
    return project
  }
  const own = new Map<string, OverviewProject>([
    [WORKSPACE_ID, share({ key: WORKSPACE_ID, name: workspaceName, hueOf: null })]
  ])
  for (const p of source.projects)
    own.set(
      p.id,
      share({
        key: (names.get(p.name) ?? 0) > 1 ? `id:${p.id}` : `name:${p.name}`,
        name: p.name,
        hueOf: { id: p.id, color: p.settings.color }
      })
    )
  return own
}

/**
 * Every shown device's work in one list. A worker belongs to one device; a copy another
 * device also knows of counts once, for the first device that has it.
 */
export function collectTasks(sources: readonly DeviceSource[], workspaceName: string): Collected {
  const known = new Map<string, OverviewProject>()
  const seen = new Set<string>()
  const result: Collected = { tasks: [], busy: [], kept: [] }
  for (const source of sources) {
    const { owner, online } = source
    const projects = projectsOf(source, workspaceName, known)
    const fallback = projects.get(WORKSPACE_ID) as OverviewProject
    const working = new Set<string>()
    for (const worker of source.workers) {
      if (seen.has(worker.id)) continue
      seen.add(worker.id)
      const home = source.homes.get(worker.id) ?? WORKSPACE_ID
      const project = projects.get(home) ?? fallback
      const task = { worker, owner, online, project, home }
      if (worker.status === 'removed') {
        if (worker.workspace.kind === 'worktree' && worker.workspace.state === 'kept')
          result.kept.push(task)
        continue
      }
      result.tasks.push(task)
      if (['running', 'waiting', 'queued'].includes(workerState(worker)))
        working.add(worker.routerId)
    }
    for (const router of source.routers)
      if (router.status === 'running' && !working.has(router.id))
        result.busy.push({ router, owner, online })
  }
  return result
}

/**
 * Why a task needs the user. `waiting` is a worker that stopped for the user while its request
 * is not known here, as on a device whose sessions have not arrived.
 */
export type NeedKind = 'approval' | 'question' | 'waiting' | 'decision' | 'blocked' | 'failed'
export type Need = { task: OverviewTask; kind: NeedKind; request: AgentRequest | null }

/** An open request stops the turn right now; a report or a failure waits until it is handled. */
const URGENT: readonly NeedKind[] = ['approval', 'question', 'waiting']

function needOf(task: OverviewTask, request: AgentRequest | undefined): Need | null {
  const state = workerState(task.worker)
  if (state === 'waiting' || (state === 'running' && request)) {
    const kind = !request ? 'waiting' : request.kind === 'question' ? 'question' : 'approval'
    return { task, kind, request: request ?? null }
  }
  if (!isInPlay(task.worker)) return null
  if (state === 'needs_input') return { task, kind: 'decision', request: null }
  if (state === 'blocked' || state === 'failed') return { task, kind: state, request: null }
  return null
}

/**
 * Splits work in play into what needs the user and what is moving. Open requests come first,
 * the one waiting longest in front; reports and failures follow, newest first. Work on a
 * device that is offline goes last in both, since it cannot be answered from here. Running
 * tasks keep their start order, so a live list never jumps around.
 */
export function splitTasks(
  tasks: readonly OverviewTask[],
  requests: ReadonlyMap<string, AgentRequest>
): { needs: Need[]; running: OverviewTask[] } {
  const needs: Need[] = []
  const running: OverviewTask[] = []
  for (const task of tasks) {
    const need = needOf(task, requests.get(task.worker.sessionId))
    if (need) needs.push(need)
    else if (isInPlay(task.worker)) running.push(task)
  }
  const offline = (task: OverviewTask) => Number(!task.online)
  const late = (need: Need) => Number(!URGENT.includes(need.kind))
  needs.sort(
    (a, b) =>
      offline(a.task) - offline(b.task) ||
      late(a) - late(b) ||
      (late(a) ? -1 : 1) * a.task.worker.updatedAt.localeCompare(b.task.worker.updatedAt) ||
      a.task.worker.id.localeCompare(b.task.worker.id)
  )
  const queued = (task: OverviewTask) => Number(task.worker.status === 'queued')
  running.sort(
    (a, b) =>
      offline(a) - offline(b) ||
      queued(a) - queued(b) ||
      a.worker.createdAt.localeCompare(b.worker.createdAt) ||
      a.worker.id.localeCompare(b.worker.id)
  )
  return { needs, running }
}

/**
 * The answers a question offers as buttons: one short, open choice. A longer form, several
 * questions, or a secret opens the worker instead. Null when it must be opened.
 */
export const QUICK_ANSWERS = 3
const QUICK_ANSWER_LENGTH = 24
export function quickAnswers(request: AgentRequest | null): string[] | null {
  if (request?.kind !== 'question' || request.questions.length !== 1) return null
  const [question] = request.questions
  const options = question.options ?? []
  if (question.isSecret || !options.length || options.length > QUICK_ANSWERS) return null
  const labels = options.map((option) => option.label)
  return labels.every((label) => label.length <= QUICK_ANSWER_LENGTH) ? labels : null
}

/** Text as one plain line: Markdown marks and line breaks go, links keep their label. */
export function plainExcerpt(text: string, limit = 220): string {
  const plain = text
    .slice(0, limit * 3)
    .replace(/```[^\n]*/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:#{1,6}|[-*+>]|\d+\.)\s+/gm, '')
    .replace(/[`*]|__|~~/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return plain.length > limit ? `${plain.slice(0, limit - 1).trimEnd()}…` : plain
}
