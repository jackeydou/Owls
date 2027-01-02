import type { DayRange } from './history'

/**
 * The ground finished work has built up: each task is a grain, dropped where it belongs in
 * time and left to pile up. Recent days are wide and their grains large; older ones draw
 * together. Pure geometry, so tests can run it without a canvas.
 */

export type DuneTask = {
  id: string
  /** Days ago, with the part of the day (`daysAgo`); `day` is its whole days ago. */
  position: number
  day: number
  /** Groups tasks that may share a grain; the grain takes this project's color. */
  project: string
}
export type Grain = {
  /** A task it stands for; today, the newest. */
  id: string
  project: string
  day: number
  x: number
  /** Height of its center above the ground. */
  y: number
  r: number
}
export type Dune = { grains: Grain[] /** Most tasks one grain stands for. */; per: number }

/** The ground always reaches back at least a month, so a first week does not fill it. */
const MIN_SPAN = 31
export const spanOf = (oldestDay: number): number => Math.max(MIN_SPAN, oldestDay + 1)

/** Grain size by age: today, this week, this month, and everything before. */
const ZONES = [
  { from: 0, to: 1, r: 4.4 },
  { from: 1, to: 7, r: 3.7 },
  { from: 7, to: 30, r: 3 },
  { from: 30, to: Number.POSITIVE_INFINITY, r: 2.3 }
]
/** Past about this many, one grain stands for several tasks of a project on a day. */
const MAX_GRAINS = 4000
/** How far a grain can roll off a steep column. */
const MAX_ROLL = 40
const MIN_SCALE = 0.6

/** Distance from the right edge for a time, as a share of the width. */
const reach = (days: number, span: number) => Math.sqrt(Math.min(Math.max(days, 0), span) / span)
export const xOf = (days: number, width: number, span: number): number =>
  width - width * reach(days, span)
export const daysAt = (x: number, width: number, span: number): number =>
  Math.min(Math.max((width - x) / width, 0), 1) ** 2 * span

/** The stretch under a point: one day in the last week, a week after that, then four weeks. */
export function periodAt(
  x: number,
  width: number,
  span: number
): {
  /** Whole days ago, `newest` first. */
  newest: number
  oldest: number
} {
  const day = Math.min(Math.floor(daysAt(x, width, span)), Math.ceil(span) - 1)
  if (day < 7) return { newest: day, oldest: day }
  const size = day < 364 ? 7 : 28
  const newest = Math.floor(day / size) * size
  return { newest, oldest: Math.min(newest + size, Math.ceil(span)) - 1 }
}
export const periodDays = (
  period: { newest: number; oldest: number },
  today: number
): DayRange => ({ first: today - period.oldest, last: today - period.newest })

/** A stable number per task, so the same tasks always fall the same way. */
function chance(id: string): number {
  let hash = 2166136261
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619)
  return (hash ^ (hash >>> 15)) >>> 0
}

/**
 * One entry per grain, in the order they fall. Past days fall mixed: laid from one end to the
 * other, each grain would roll ahead of the heap and pile up against the far side. Today's
 * fall as they finished, so a new one lands on top and moves nothing.
 */
function grouped(tasks: readonly DuneTask[], per: number): DuneTask[] {
  const sorted = tasks
    .map((task) => ({ task, order: task.day === 0 ? 0 : chance(task.id) }))
    .sort(
      (a, b) =>
        Number(a.task.day === 0) - Number(b.task.day === 0) ||
        b.order - a.order ||
        b.task.position - a.task.position ||
        a.task.id.localeCompare(b.task.id)
    )
    .map(({ task }) => task)
  if (per === 1) return sorted
  const counts = new Map<string, number>()
  // Walks backward, so today's part-filled grain still stands for the newest tasks.
  const kept: DuneTask[] = []
  for (let i = sorted.length - 1; i >= 0; i--) {
    const task = sorted[i]
    const key = `${task.day} ${task.project}`
    const count = counts.get(key) ?? 0
    counts.set(key, count + 1)
    if (count % per === 0) kept.push(task)
  }
  return kept.reverse()
}

function pile(
  tasks: readonly DuneTask[],
  width: number,
  span: number,
  scale: number
): { grains: Grain[]; top: number } {
  const zones = ZONES.map((zone) => {
    const right = xOf(zone.from, width, span)
    const left = xOf(Math.min(zone.to, span), width, span)
    const r = zone.r * scale
    const columns = Math.max(1, Math.floor((right - left) / (r * 2 + 0.9)))
    return { ...zone, right, step: (right - left) / columns, r, heights: new Int32Array(columns) }
  })
  let top = 0
  const grains = tasks.map((task): Grain => {
    const zone = zones.find((z) => task.day < z.to) ?? zones[zones.length - 1]
    const { heights } = zone
    const at = (c: number) => heights[c] ?? Number.POSITIVE_INFINITY
    let column = Math.floor((zone.right - xOf(task.position, width, span)) / zone.step)
    column = Math.min(Math.max(column, 0), heights.length - 1)
    for (let i = 0; i < MAX_ROLL; i++) {
      const newer = at(column - 1)
      const older = at(column + 1)
      if (Math.min(newer, older) >= heights[column] - 1) break
      column += newer < older || (newer === older && chance(task.id) % 2 === 0) ? -1 : 1
    }
    const y = heights[column]++ * (zone.r * 2 + 0.9) + zone.r
    top = Math.max(top, y + zone.r)
    const x = zone.right - (column + 0.5) * zone.step
    return { id: task.id, project: task.project, day: task.day, x, y, r: zone.r }
  })
  return { grains, top }
}

/**
 * Lays every task out in the space given. A heap that would stand too high shrinks its grains
 * first, then lets one grain stand for more tasks. The same tasks always land the same way.
 */
export function layDune(tasks: readonly DuneTask[], width: number, height: number): Dune {
  if (!tasks.length || width <= 0 || height <= 0) return { grains: [], per: 1 }
  const span = spanOf(tasks.reduce((oldest, task) => Math.max(oldest, task.day), 0))
  for (let per = Math.ceil(tasks.length / MAX_GRAINS); ; per = Math.ceil(per * 1.5)) {
    const entries = grouped(tasks, per)
    let scale = 1.3
    let heap = pile(entries, width, span, scale)
    while (heap.top > height && scale > MIN_SCALE) {
      scale = Math.max(MIN_SCALE, scale * 0.9)
      heap = pile(entries, width, span, scale)
    }
    // With one grain per project and day there is nothing left to merge.
    if (heap.top <= height || per >= tasks.length) return { grains: heap.grains, per }
  }
}
