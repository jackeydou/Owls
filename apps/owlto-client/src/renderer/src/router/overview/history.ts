import type { RouterWorker } from '@owlto/sdk/shared/router'
import { workerState } from '@owlto/sdk/shared/worker-state'
import { dayNumber, dayProgress, monthKey } from './days'
import { type OverviewProject, type OverviewTask, plainExcerpt } from './tasks'

/**
 * Finished work: one entry per worker whose latest report is done, on the day it finished.
 * Stopped, failed, and undecided work is not finished. Pure, so tests can run it.
 */
export type HistoryItem = OverviewTask & {
  title: string
  /** The report's opening, as one plain line. */
  summary: string
  at: number
  /** Local completion day (`dayNumber`) and month (`YYYY-MM`). */
  day: number
  month: string
}

type Digest = Pick<HistoryItem, 'title' | 'summary' | 'at' | 'day' | 'month'> & { text: string }
/** Worker records are replaced, never changed, so each is read once however often lists rebuild. */
const digests = new WeakMap<RouterWorker, Digest | null>()

function digest(worker: RouterWorker): Digest | null {
  const known = digests.get(worker)
  if (known !== undefined) return known
  // A device on an older Owlto does not say when work finished; its last change is the closest.
  const at = Date.parse(worker.completedAt ?? worker.updatedAt)
  const finished = worker.status !== 'removed' && workerState(worker) === 'done'
  let result: Digest | null = null
  if (finished && !Number.isNaN(at)) {
    const title = worker.title ?? worker.goal.split('\n')[0]
    const report = worker.report?.summary ?? ''
    const day = dayNumber(at)
    result = {
      title,
      summary: plainExcerpt(report),
      at,
      day,
      month: monthKey(day),
      text: `${title}\n${report}`.toLowerCase()
    }
  }
  digests.set(worker, result)
  return result
}

/** Finished work, newest first. */
export function buildHistory(tasks: readonly OverviewTask[]): HistoryItem[] {
  const items: HistoryItem[] = []
  for (const task of tasks) {
    const found = digest(task.worker)
    if (!found) continue
    const { text: _text, ...rest } = found
    items.push({ ...task, ...rest })
  }
  return items.sort((a, b) => b.at - a.at || a.worker.id.localeCompare(b.worker.id))
}

/** Days from `first` to `last`, both included, as `dayNumber`s. */
export type DayRange = { first: number; last: number }
/** `device` is the owner (null is this Mac); undefined shows every device. */
export type HistoryFilter = {
  query: string
  month: string | null
  project: string | null
  device: string | null | undefined
  range: DayRange | null
}
export const EMPTY_FILTER: HistoryFilter = {
  query: '',
  month: null,
  project: null,
  device: undefined,
  range: null
}
/** The query's words; an entry must contain every one. */
export const searchWords = (query: string): string[] =>
  query.toLowerCase().split(/\s+/).filter(Boolean)

/** `deviceName` lets a query name the device a task ran on. */
export function filterHistory(
  items: readonly HistoryItem[],
  filter: HistoryFilter,
  deviceName: (owner: string | null) => string = () => ''
): HistoryItem[] {
  const words = searchWords(filter.query)
  return items.filter((item) => {
    if (filter.month && item.month !== filter.month) return false
    if (filter.project && item.project.key !== filter.project) return false
    if (filter.device !== undefined && item.owner !== filter.device) return false
    if (filter.range && (item.day < filter.range.first || item.day > filter.range.last))
      return false
    if (!words.length) return true
    const text = `${digest(item.worker)?.text ?? ''}\n${item.project.name}\n${deviceName(item.owner)}`
    const lower = text.toLowerCase()
    return words.every((word) => lower.includes(word))
  })
}

export type ProjectCount = { project: OverviewProject; count: number }
/** How much of the work each project did, most first. */
export function countProjects(items: readonly HistoryItem[]): ProjectCount[] {
  const counts = new Map<string, ProjectCount>()
  for (const { project } of items) {
    const entry = counts.get(project.key)
    if (entry) entry.count++
    else counts.set(project.key, { project, count: 1 })
  }
  return [...counts.values()].sort(
    (a, b) =>
      b.count - a.count ||
      a.project.name.localeCompare(b.project.name) ||
      a.project.key.localeCompare(b.project.key)
  )
}
/** Months with finished work, newest first. */
export function countMonths(items: readonly HistoryItem[]): { month: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const { month } of items) counts.set(month, (counts.get(month) ?? 0) + 1)
  return [...counts]
    .map(([month, count]) => ({ month, count }))
    .sort((a, b) => b.month.localeCompare(a.month))
}

export type PeriodSummary = {
  count: number
  /** Percentages of the period, by project. */
  projects: (ProjectCount & { percent: number })[]
  /** The three finished last. */
  latest: HistoryItem[]
}
/** What a stretch of days holds, from a newest-first list. */
export function summarize(items: readonly HistoryItem[], range: DayRange): PeriodSummary {
  const own = items.filter((item) => item.day >= range.first && item.day <= range.last)
  return {
    count: own.length,
    projects: countProjects(own).map((entry) => ({
      ...entry,
      percent: Math.round((entry.count / own.length) * 100)
    })),
    latest: own.slice(0, 3)
  }
}

/** The history list lays rows out itself, so only the ones in view are in the page. */
export const ROW_HEIGHT = 52
export const DAY_HEIGHT = 34
export type HistoryRow =
  | { kind: 'day'; day: number; count: number; top: number }
  | { kind: 'item'; item: HistoryItem; top: number }

export function historyRows(items: readonly HistoryItem[]): { rows: HistoryRow[]; height: number } {
  const rows: HistoryRow[] = []
  const counts = new Map<number, number>()
  for (const { day } of items) counts.set(day, (counts.get(day) ?? 0) + 1)
  let height = 0
  let last: number | null = null
  for (const item of items) {
    if (item.day !== last) {
      last = item.day
      rows.push({ kind: 'day', day: item.day, count: counts.get(item.day) ?? 0, top: height })
      height += DAY_HEIGHT
    }
    rows.push({ kind: 'item', item, top: height })
    height += ROW_HEIGHT
  }
  return { rows, height }
}
/** The rows that touch the scrolled-to part, and a few beyond it. */
export function visibleRows(
  rows: readonly HistoryRow[],
  scrollTop: number,
  viewport: number,
  overscan = 4 * ROW_HEIGHT
): HistoryRow[] {
  const from = scrollTop - overscan - ROW_HEIGHT
  const to = scrollTop + viewport + overscan
  let low = 0
  let high = rows.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (rows[middle].top < from) low = middle + 1
    else high = middle
  }
  let end = low
  while (end < rows.length && rows[end].top <= to) end++
  return rows.slice(low, end)
}

/** Where a finished task sits in time: whole days ago plus how long before that day's end. */
export const daysAgo = (item: Pick<HistoryItem, 'day' | 'at'>, today: number): number =>
  Math.max(0, today - item.day) + (1 - dayProgress(item.at))
