import type { RouterWorker, WorkerStatus } from './router.js'

/** Which side of the center a project branches to. */
export type MapSide = 1 | -1
export type MapProject = {
  id: string
  name: string
  /** False until the project has a Router conversation; such projects draw small. */
  hasConversation: boolean
  workers: RouterWorker[]
  /** The device hub the project hangs off when the map groups by device (`devices`). */
  device?: string
}
/** A device whose projects hang off one hub between the center and its projects. */
export type MapDevice = { id: string; online: boolean }
export type WorkerMapInput = {
  projects: MapProject[]
  /** Workers with an approval drawn on their node, which makes the node taller. */
  approvals: ReadonlySet<string>
  /** Projects whose finished workers are expanded. */
  openDone: ReadonlySet<string>
  /** Workers whose children are hidden. */
  collapsed: ReadonlySet<string>
  /**
   * Finished-work days the user flipped, keyed by `dayKey`. The newest day of a
   * project starts open and every older day starts folded; a key here flips it.
   */
  flippedDays: ReadonlySet<string>
  /** The local calendar day of an ISO time, as a sortable `YYYY-MM-DD` key. */
  dayOf(iso: string): string
  /** Sides from the previous layout, so live changes never swap a project's side. */
  sides: ReadonlyMap<string, MapSide>
  /**
   * When given, each device gets a hub off the center and its projects (by `device`) hang
   * off that hub, in this order. Sides then belong to devices, keyed `device:<id>`.
   */
  devices?: MapDevice[]
}
type Box = {
  id: string
  x: number
  y: number
  width: number
  height: number
  side: MapSide | 0
  /** The device hub the node hangs under; null without devices. */
  device: string | null
}
export type MapNode =
  | (Box & { kind: 'root' })
  | (Box & { kind: 'device'; deviceId: string; online: boolean })
  | (Box & { kind: 'project'; projectId: string; quiet: boolean })
  | (Box & {
      kind: 'worker'
      projectId: string
      worker: RouterWorker
      /** Direct children, shown or not. */
      childCount: number
      collapsed: boolean
    })
  | (Box & { kind: 'done'; projectId: string; count: number; open: boolean })
  | (Box & { kind: 'day'; projectId: string; day: string; count: number; open: boolean })
  | (Box & { kind: 'kept'; projectId: string; worker: RouterWorker })
export type MapEdge = { id: string; from: string; to: string }
/** The area one device's hub and projects take, with room at the top for its label. */
export type MapTerritory = {
  device: string
  side: MapSide
  x: number
  y: number
  width: number
  height: number
}
export type WorkerMap = {
  nodes: MapNode[]
  edges: MapEdge[]
  sides: Map<string, MapSide>
  /** One per device hub; empty without devices. */
  territories: MapTerritory[]
}
/** A worker reported to its project, or the user's answer reached a waiting worker. */
export type WorkerSignal = {
  kind: 'report' | 'answer'
  workerId: string
  projectId: string
  /** The project's device hub, when the map groups by device. */
  device?: string
}

const ROOT_SIZE = 72
const PROJECT = { width: 224, height: 86 }
const QUIET_PROJECT = { width: 150, height: 42 }
const WORKER_WIDTH = 216
const HEIGHT = { approval: 118, twoLines: 52, oneLine: 34 }
const DONE = { width: 104, height: 30 }
const DAY = { width: 132, height: 30 }
const KEPT = { width: 132, height: 30 }
const GAP_X = 54
const GAP_Y = 12
const GAP_PROJECT = 34
const HUB_SIZE = 44
/** Between two devices on one side: wide enough for both territories' padding. */
const GAP_DEVICE = 76
const TERRITORY_PAD = 20
/** Above a territory's top node, where its device label sits. */
const TERRITORY_LABEL = 44

const running = (w: RouterWorker) =>
  w.status === 'starting' || w.status === 'running' || w.status === 'waiting'
const undecided = (w: RouterWorker) =>
  (w.status === 'reported' || w.status === 'idle') &&
  (w.report?.status === 'blocked' || w.report?.status === 'needs_input')
/** Failed or undecided work: it stays in play until the user resolves it or it runs again. */
export const isResolvable = (w: RouterWorker) => w.status === 'failed' || undecided(w)
/**
 * Failed or undecided work the user marked as handled. The flag outlives the state it was
 * set for only until the worker runs again, so it is read together with `isResolvable`.
 */
export const isResolved = (w: RouterWorker) => w.resolved === true && isResolvable(w)
/** Work still moving or stuck on someone. Failed and undecided work folds away only once resolved. */
export const isInPlay = (w: RouterWorker) =>
  running(w) || w.status === 'queued' || (isResolvable(w) && !w.resolved)

export type WorkerState =
  | 'queued'
  | 'running'
  | 'waiting'
  | 'done'
  | 'blocked'
  | 'needs_input'
  | 'progress'
  | 'stopped'
  | 'failed'
  | 'resolved'
/** Status colors. Project branches use their own hues, so these always mean state. */
export type WorkerTone = 'run' | 'wait' | 'bad' | 'queue' | 'done'

/**
 * One state per worker: `idle` is `reported` after the Router read it, so both show the
 * report. Work the user resolved shows as resolved everywhere, so it stops asking for them.
 */
export function workerState(worker: RouterWorker): WorkerState {
  if (isResolved(worker)) return 'resolved'
  switch (worker.status) {
    case 'queued':
      return 'queued'
    case 'starting':
    case 'running':
      return 'running'
    case 'waiting':
      return 'waiting'
    case 'failed':
      return 'failed'
    case 'stopped':
    case 'removed':
      return 'stopped'
    case 'reported':
    case 'idle':
      return worker.report?.status ?? 'done'
  }
}
const TONES: Record<WorkerState, WorkerTone> = {
  queued: 'queue',
  running: 'run',
  waiting: 'wait',
  blocked: 'wait',
  needs_input: 'wait',
  failed: 'bad',
  done: 'done',
  progress: 'done',
  stopped: 'done',
  resolved: 'done'
}
export const workerTone = (worker: RouterWorker): WorkerTone => TONES[workerState(worker)]

type Tree = {
  id: string
  kind: 'device' | 'project' | 'worker' | 'done' | 'day' | 'kept'
  width: number
  height: number
  children: Tree[]
  build(box: Box): MapNode
}
const byAge = (a: RouterWorker, b: RouterWorker) =>
  a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
/**
 * A project on the map: its id, scoped by device when the map groups by device, since the
 * Workspace has the same id on every device. `openDone` and `flippedDays` use this key.
 */
export const projectKey = (projectId: string, device?: string | null) =>
  device ? `${device}/${projectId}` : projectId
/** The key of one project's finished-work day in `flippedDays`; `project` is a `projectKey`. */
export const dayKey = (project: string, day: string) => `${project}:${day}`

/** Children by parent, skipping removed workers so their children move up a level. */
function childrenByParent(workers: RouterWorker[]): Map<string | null, RouterWorker[]> {
  const byId = new Map(workers.map((w) => [w.id, w]))
  const live = workers.filter((w) => w.status !== 'removed').sort(byAge)
  const parentOf = (worker: RouterWorker): string | null => {
    const seen = new Set([worker.id])
    let id = worker.parentId
    while (id) {
      const parent = byId.get(id)
      if (!parent || seen.has(id)) return null
      if (parent.status !== 'removed') return id
      seen.add(id)
      id = parent.parentId
    }
    return null
  }
  const children = new Map<string | null, RouterWorker[]>()
  for (const worker of live) {
    const parent = parentOf(worker)
    children.set(parent, [...(children.get(parent) ?? []), worker])
  }
  return children
}

function projectTree(project: MapProject, input: WorkerMapInput): Tree {
  const key = projectKey(project.id, project.device)
  const children = childrenByParent(project.workers)
  const kids = (w: RouterWorker) => children.get(w.id) ?? []
  const subtreeInPlay = (w: RouterWorker): boolean => isInPlay(w) || kids(w).some(subtreeInPlay)
  const workerTree = (worker: RouterWorker): Tree => {
    const all = kids(worker)
    const collapsed = input.collapsed.has(worker.id)
    const shown = collapsed ? [] : all.filter((c) => isInPlay(worker) || subtreeInPlay(c))
    const twoLines = isInPlay(worker) && worker.status !== 'queued'
    return {
      id: worker.id,
      kind: 'worker',
      width: WORKER_WIDTH,
      height: input.approvals.has(worker.id)
        ? HEIGHT.approval
        : twoLines
          ? HEIGHT.twoLines
          : HEIGHT.oneLine,
      children: shown.map(workerTree),
      build: (box) => ({
        ...box,
        kind: 'worker',
        projectId: project.id,
        worker,
        childCount: all.length,
        collapsed
      })
    }
  }
  const roots = children.get(null) ?? []
  const inPlay = roots.filter(subtreeInPlay)
  const done = roots.filter((w) => !subtreeInPlay(w))
  const trees = inPlay.map(workerTree)
  if (done.length) {
    const open = input.openDone.has(key)
    // Finished work piles up fast, so it opens into days, newest first, each newest worker first.
    const days = new Map<string, RouterWorker[]>()
    for (const worker of [...done].reverse()) {
      const day = input.dayOf(worker.createdAt)
      days.set(day, [...(days.get(day) ?? []), worker])
    }
    const dayTrees = [...days.keys()]
      .sort((a, b) => b.localeCompare(a))
      .map((day, index): Tree => {
        const workers = days.get(day) ?? []
        const shown = (index === 0) !== input.flippedDays.has(dayKey(key, day))
        return {
          id: `day:${key}:${day}`,
          kind: 'day',
          ...DAY,
          children: shown ? workers.map(workerTree) : [],
          build: (box) => ({
            ...box,
            kind: 'day',
            projectId: project.id,
            day,
            count: workers.length,
            open: shown
          })
        }
      })
    trees.push({
      id: `done:${key}`,
      kind: 'done',
      ...DONE,
      children: open ? dayTrees : [],
      build: (box) => ({ ...box, kind: 'done', projectId: project.id, count: done.length, open })
    })
  }
  const kept = project.workers
    .filter(
      (w) =>
        w.status === 'removed' && w.workspace.kind === 'worktree' && w.workspace.state === 'kept'
    )
    .sort(byAge)
  for (const worker of kept)
    trees.push({
      id: `kept:${worker.id}`,
      kind: 'kept',
      ...KEPT,
      children: [],
      build: (box) => ({ ...box, kind: 'kept', projectId: project.id, worker })
    })
  const quiet = !project.hasConversation && !project.workers.length
  const size = quiet ? QUIET_PROJECT : PROJECT
  return {
    id: `project:${key}`,
    kind: 'project',
    ...size,
    children: trees,
    build: (box) => ({ ...box, kind: 'project', projectId: project.id, quiet })
  }
}

function bandOf(tree: Tree): number {
  const children = tree.children.reduce((sum, c) => sum + bandOf(c), 0)
  return Math.max(tree.height, children + Math.max(0, tree.children.length - 1) * GAP_Y)
}

/**
 * Lays every project and worker out as a two-sided mind map around the origin.
 * Output depends only on the input, so a map can be compared across renders
 * and tested without a DOM. Node heights are fixed by kind for the same reason.
 */
export function buildWorkerMap(input: WorkerMapInput): WorkerMap {
  const projects = [...input.projects].sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
  )
  const trees = projects.map((p) => projectTree(p, input))
  // Without devices every project is a branch of its own; with them, each device is.
  const branches: { key: string; device: string | null; tree: Tree }[] = input.devices
    ? input.devices.map((device) => ({
        key: `device:${device.id}`,
        device: device.id,
        tree: {
          id: `device:${device.id}`,
          kind: 'device',
          width: HUB_SIZE,
          height: HUB_SIZE,
          children: trees.filter((_, i) => projects[i].device === device.id),
          build: (box) => ({ ...box, kind: 'device', deviceId: device.id, online: device.online })
        }
      }))
    : projects.map((project, i) => ({ key: project.id, device: null, tree: trees[i] }))
  const gap = input.devices ? GAP_DEVICE : GAP_PROJECT
  const sides = new Map<string, MapSide>()
  const load = { 1: 0, [-1]: 0 }
  const claim = (key: string, side: MapSide, tree: Tree) => {
    sides.set(key, side)
    load[side] += bandOf(tree) + gap
  }
  // Known sides count first, so a new branch balances against all of them.
  for (const branch of branches) {
    const known = input.sides.get(branch.key)
    if (known) claim(branch.key, known, branch.tree)
  }
  for (const branch of branches)
    if (!sides.has(branch.key)) claim(branch.key, load[1] <= load[-1] ? 1 : -1, branch.tree)

  const half = ROOT_SIZE / 2
  const nodes: MapNode[] = [
    {
      id: 'root',
      kind: 'root',
      x: -half,
      y: -half,
      width: ROOT_SIZE,
      height: ROOT_SIZE,
      side: 0,
      device: null
    }
  ]
  const edges: MapEdge[] = []
  const territories: MapTerritory[] = []
  const place = (
    tree: Tree,
    x: number,
    top: number,
    side: MapSide,
    parent: string,
    device: string | null
  ) => {
    const band = bandOf(tree)
    nodes.push(
      tree.build({
        id: tree.id,
        x,
        y: top + band / 2 - tree.height / 2,
        width: tree.width,
        height: tree.height,
        side,
        device
      })
    )
    edges.push({ id: tree.id, from: parent, to: tree.id })
    const inner =
      tree.children.reduce((sum, c) => sum + bandOf(c), 0) +
      Math.max(0, tree.children.length - 1) * GAP_Y
    let cursor = top + (band - inner) / 2
    for (const child of tree.children) {
      const childX = side > 0 ? x + tree.width + GAP_X : x - GAP_X - child.width
      place(child, childX, cursor, side, tree.id, device)
      cursor += bandOf(child) + GAP_Y
    }
  }
  for (const side of [1, -1] as const) {
    const onSide = branches.filter((b) => sides.get(b.key) === side)
    const total =
      onSide.reduce((sum, b) => sum + bandOf(b.tree), 0) + Math.max(0, onSide.length - 1) * gap
    let cursor = -total / 2
    for (const { tree, device } of onSide) {
      const x = side > 0 ? half + GAP_X : -half - GAP_X - tree.width
      const first = nodes.length
      place(tree, x, cursor, side, 'root', device)
      if (device) {
        const own = nodes.slice(first)
        const x0 = Math.min(...own.map((n) => n.x)) - TERRITORY_PAD
        const y0 = Math.min(...own.map((n) => n.y)) - TERRITORY_LABEL
        const x1 = Math.max(...own.map((n) => n.x + n.width)) + TERRITORY_PAD
        const y1 = Math.max(...own.map((n) => n.y + n.height)) + TERRITORY_PAD
        territories.push({ device, side, x: x0, y: y0, width: x1 - x0, height: y1 - y0 })
      }
      cursor += bandOf(tree) + gap
    }
  }
  return { nodes, edges, sides, territories }
}

/** Status changes since `previous` that the map announces. Workers it has not seen stay silent. */
export function workerSignals(
  previous: ReadonlyMap<string, WorkerStatus>,
  projects: MapProject[]
): WorkerSignal[] {
  const signals: WorkerSignal[] = []
  for (const project of projects)
    for (const worker of project.workers) {
      const was = previous.get(worker.id)
      if (!was || was === worker.status) continue
      const to = {
        workerId: worker.id,
        projectId: project.id,
        ...(project.device ? { device: project.device } : {})
      }
      // Updates can arrive batched, so a fast worker may skip `running` or `reported` here.
      const finished =
        worker.status === 'reported' || (worker.status === 'idle' && was !== 'reported')
      if (was === 'waiting' && (finished || worker.status === 'running'))
        signals.push({ kind: 'answer', ...to })
      if (finished) signals.push({ kind: 'report', ...to })
    }
  return signals
}

/**
 * The node ids a signal crosses, root side first, or nothing when it has no
 * visible path. A report can fold its worker away in the same update, so it
 * then starts from the project's finished group.
 */
export function signalRoute(map: WorkerMap, signal: WorkerSignal): string[] {
  const parents = new Map(map.edges.map((e) => [e.to, e.from]))
  const shown = new Set(map.nodes.map((n) => n.id))
  const report = signal.kind === 'report'
  const key = projectKey(signal.projectId, signal.device)
  const folded = `done:${key}`
  const start = shown.has(signal.workerId) ? signal.workerId : report ? folded : null
  if (!start || !shown.has(start)) return []
  const stop = report ? `project:${key}` : 'root'
  const route = [start]
  for (let id = parents.get(start); id; id = parents.get(id)) {
    route.unshift(id)
    if (id === stop) break
  }
  return route
}
